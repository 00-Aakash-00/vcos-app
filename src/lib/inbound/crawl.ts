// Robust whole-site ingestion for due diligence. Given a company's URL, discover
// the diligence-critical pages and extract them as clean text. The discovery is a
// deterministic WATERFALL (Karpathy: control flow is code, the model never drives
// the crawl): the owner-curated llms.txt wins, then llms-full.txt (for structure
// only), then sitemaps, then a shallow prioritized BFS. Extraction reuses the
// Exa-primary / Tavily-fallback contract from search.ts/scrape.ts. Every DIRECT
// fetch of the target's own files goes through safeFetch (SSRF-safe, byte/time
// capped, per-hop revalidated); Exa/Tavily crawl server-side so they do not.
//
// Pages come back as per-page records (NOT one budget-collapsed blob): each is
// stored as its own citeable clarity_documents link-row, so it flows through the
// existing enrich -> wiki -> DD-context pipeline tagged as self-published website
// content. This module is pure discovery+extraction; storage lives in
// src/lib/clarity/dd/ingest-site.ts.
//
// API contracts (same as search.ts/scrape.ts, verified live 2026):
//   Exa    POST https://api.exa.ai/contents  — auth `x-api-key`
//   Tavily POST https://api.tavily.com/extract — auth `Authorization: Bearer …`

import { gunzipSync } from "node:zlib";
import { normalizeUrl, tidyPageText } from "./scrape";
import { safeFetch } from "./ssrf";

const EXA_CONTENTS_URL = "https://api.exa.ai/contents";
const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";

// Budgets (hard deterministic stops). We ingest a small set of high-signal pages,
// not a full mirror: the company's own marketing is the least objective source, so
// more pages is more spin, not more signal.
const MAX_PAGES = 14; // pages extracted + stored (diligence anchors come first)
const MAX_FRONTIER = 1500; // candidate URLs admitted before scoring
const MAX_DEPTH = 2; // BFS link-following depth
const MAX_SITEMAPS = 25; // sitemap files fetched (incl. index children)
const MAX_HTML_FETCHES = 8; // HTML pages fetched for BFS link discovery
const PER_SEGMENT_CAP = 3; // max stored URLs sharing a first path segment (anti-flood)
const SITEMAP_DECOMPRESS_CAP = 30 * 1024 * 1024; // gunzip output ceiling (gzip-bomb guard)
const MAX_CHARS_PER_PAGE = 12_000; // per-page text cap (matches scrape.ts)
const EXA_BATCH = 50; // urls per Exa /contents call
const TAVILY_BATCH = 20; // urls per Tavily /extract call
const EXTRACT_TIMEOUT_MS = 40_000;
// Global wall-clock ceiling for the discovery phase, so a deep sitemap tree or a
// slow host can never run a single crawl away (bounds cron load). Each in-flight
// safeFetch still has its own timeout, so worst case is this + one fetch timeout.
const MAX_DISCOVERY_MS = 60_000;

// Diligence-anchor priority (first match wins). Higher = ingested first.
const ANCHOR_PATTERNS: [RegExp, number][] = [
  [/^\/?$/, 100], // homepage
  [/pricing|\/plans/, 90],
  [/product|features|platform|\/solutions?/, 80],
  [/customers?|case-?stud|testimonial/, 75],
  [/security|\/trust|compliance/, 70],
  [/about|\/company|mission|\/story/, 65],
  [/\/team|leadership|founders?|\/people/, 65],
  [/careers?|\/jobs|hiring/, 50],
  [/\/docs?|documentation|developers?/, 45],
  [/\/blog|\/news|\/press/, 40],
];
// BFS seed probes (we hit these directly even if no link points at them).
const ANCHOR_SEEDS = [
  "about",
  "team",
  "product",
  "pricing",
  "customers",
  "security",
  "careers",
  "blog",
];

export type DiscoverySource = "llms" | "llms-full" | "sitemap" | "bfs" | "homepage";
export interface DiscoveryResult {
  urls: string[];
  source: DiscoverySource;
}
export interface CrawledPage {
  url: string;
  title: string | null;
  text: string;
}

function exaApiKey(): string {
  const key = process.env.EXA_API_KEY;
  if (!key) throw new Error("EXA_API_KEY is not configured.");
  return key;
}
function tavilyApiKey(): string {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("TAVILY_API_KEY is not configured.");
  return key;
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

function toOrigin(u: string): string | null {
  try {
    const url = new URL(u);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

// Second-level domains used by multi-part ccTLDs (co.uk, com.au, ...). When the
// last label is one of these under a 2-letter ccTLD, the registrable apex is the
// last THREE labels, so example.co.uk is not mistaken for the whole of .co.uk.
const CCTLD_SLD = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "gob"]);

// Registrable apex so blog./docs./www. variants count as the same site, while
// distinct sites under a shared suffix do not. Heuristic (no public-suffix dep):
// take the last two labels, or three when the suffix is an SLD.ccTLD pair.
function apexOf(host: string): string {
  const labels = host.toLowerCase().split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const take = tld.length === 2 && CCTLD_SLD.has(sld) ? 3 : 2;
  return labels.slice(-take).join(".");
}
function sameSite(candidate: string, origin: string): boolean {
  try {
    return apexOf(new URL(candidate).host) === apexOf(new URL(origin).host);
  } catch {
    return false;
  }
}

const TRACKING_PARAM = /^(utm_|gclid$|fbclid$|mc_|ref$|ref_|sessionid$|sid$|source$|campaign$)/i;
const FACET_PARAM = /^(page|p|filter|sort|order|view|date|month|year|tag|category|q)$/i;

// Canonicalize a URL for dedup: drop fragment, default ports, tracking + facet/
// pagination params; lowercase host; sort remaining params; trim trailing slash.
export function canonicalize(raw: string, base?: string): string | null {
  let url: URL;
  try {
    url = base ? new URL(raw, base) : new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if (
    (url.protocol === "http:" && url.port === "80") ||
    (url.protocol === "https:" && url.port === "443")
  ) {
    url.port = "";
  }
  const keep: [string, string][] = [];
  for (const [k, v] of url.searchParams) {
    if (TRACKING_PARAM.test(k) || FACET_PARAM.test(k)) continue;
    keep.push([k, v]);
  }
  keep.sort((a, b) => a[0].localeCompare(b[0]));
  url.search = "";
  for (const [k, v] of keep) url.searchParams.append(k, v);
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  return url.toString();
}

const NON_HTML_EXT =
  /\.(pdf|docx?|pptx?|xlsx?|csv|tsv|zip|gz|tar|rar|7z|png|jpe?g|gif|webp|svg|ico|mp4|mov|webm|mp3|wav|woff2?|ttf|eot|css|js|json|xml|rss|atom)$/i;
// PDFs and other non-HTML are gated out of text extraction (a user can still add a
// hosted file by URL, which routes through LlamaParse). v1 scope.
function isNonHtml(u: string): boolean {
  try {
    return NON_HTML_EXT.test(new URL(u).pathname);
  } catch {
    return true;
  }
}

function scoreUrl(u: string): number {
  let path: string;
  try {
    path = new URL(u).pathname.toLowerCase();
  } catch {
    return 0;
  }
  for (const [re, s] of ANCHOR_PATTERNS) if (re.test(path)) return s;
  const depth = path.split("/").filter(Boolean).length;
  return Math.max(10, 35 - depth * 5);
}

function firstSegment(u: string): string {
  try {
    return new URL(u).pathname.split("/").filter(Boolean)[0] ?? "";
  } catch {
    return "";
  }
}

function safeCodePoint(n: number, original: string): string {
  return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original;
}
function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => safeCodePoint(Number.parseInt(h, 16), m))
    .replace(/&#(\d+);/g, (m, d) => safeCodePoint(Number.parseInt(d, 10), m))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

// ---------------------------------------------------------------------------
// Tier 0: robots.txt (best effort, NEVER blocking)
// ---------------------------------------------------------------------------

interface Robots {
  sitemaps: string[];
  disallows: string[];
}

async function fetchRobots(origin: string): Promise<Robots> {
  const empty: Robots = { sitemaps: [], disallows: [] };
  try {
    const res = await safeFetch(`${origin}/robots.txt`, { maxBytes: 512 * 1024, timeoutMs: 8_000 });
    if (res.status < 200 || res.status >= 300) return empty;
    const text = res.body.toString("utf8");
    const sitemaps: string[] = [];
    const disallows: string[] = [];
    let inGroup = false; // collecting rules for "*" or our own agent
    for (const rawLine of text.split("\n")) {
      const line = rawLine.split("#")[0].trim();
      if (!line) continue;
      const sm = /^sitemap:\s*(.+)$/i.exec(line);
      if (sm) {
        const c = canonicalize(sm[1].trim());
        if (c) sitemaps.push(c);
        continue;
      }
      const ua = /^user-agent:\s*(.+)$/i.exec(line);
      if (ua) {
        const v = ua[1].trim().toLowerCase();
        inGroup = v === "*" || v.includes("vcos");
        continue;
      }
      const dis = /^disallow:\s*(.*)$/i.exec(line);
      if (dis && inGroup) {
        const p = dis[1].trim();
        if (p) disallows.push(p);
      }
    }
    return { sitemaps: [...new Set(sitemaps)], disallows };
  } catch {
    return empty;
  }
}

// Honor explicit path-prefix disallows. A bare "Disallow: /" is too blunt to honor
// for owner-consented diligence of a company's own site, so it is ignored (we never
// zero the run on robots); specific prefixes are respected.
function allowed(u: string, disallows: string[]): boolean {
  let path: string;
  try {
    path = new URL(u).pathname || "/";
  } catch {
    return false;
  }
  for (const d of disallows) {
    if (d === "/" || d === "") continue;
    if (d.includes("*") || d.endsWith("$")) {
      // Translate a robots wildcard/anchor rule (`*` = any run, trailing `$` = end).
      const anchored = d.endsWith("$");
      const body = anchored ? d.slice(0, -1) : d;
      // Escape regex metacharacters (including `*`), then turn the escaped `\*`
      // back into `.*` so a robots wildcard matches any run of characters.
      const pattern = body.replace(/[.+?*^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
      if (new RegExp(`^${pattern}${anchored ? "$" : ""}`).test(path)) return false;
    } else if (path.startsWith(d)) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Direct text fetch (SSRF-safe) + markdown/link helpers
// ---------------------------------------------------------------------------

async function fetchText(url: string, maxBytes: number): Promise<string | null> {
  try {
    const res = await safeFetch(url, { maxBytes, timeoutMs: 10_000 });
    if (res.status < 200 || res.status >= 300) return null;
    return res.body.toString("utf8");
  } catch {
    return null;
  }
}

// A real markdown / link-list file (llms.txt), not an HTML soft-404 shell. Accepts
// a bare "one URL per line" list too (a common, valid llms.txt interpretation).
function looksLikeMarkdown(text: string): boolean {
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<!doctype html") || head.includes("<html")) return false;
  return (
    /(^|\n)#\s/.test(text) || /\]\(\s*https?:/i.test(text) || /(^|\n)\s*https?:\/\//i.test(text)
  );
}

function extractMarkdownLinks(md: string, base: string): string[] {
  const out: string[] = [];
  for (const m of md.matchAll(/\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g)) {
    const c = canonicalize(decodeEntities(m[1]), base);
    if (c) out.push(c);
  }
  for (const m of md.matchAll(/\bhttps?:\/\/[^\s)<>"'\]]+/gi)) {
    const c = canonicalize(decodeEntities(m[0]));
    if (c) out.push(c);
  }
  return out;
}

function extractHrefs(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)["']/gi)) {
    const c = canonicalize(decodeEntities(m[1]), base);
    if (c) out.push(c);
  }
  return out;
}

function dedupeInDomain(urls: string[], origin: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    if (!sameSite(u, origin) || isNonHtml(u) || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tier 2: sitemaps (index recursion + gzip-bomb guard)
// ---------------------------------------------------------------------------

function maybeGunzip(url: string, body: Buffer): string | null {
  try {
    const gzipped =
      /\.gz($|\?)/i.test(url) || (body.length > 2 && body[0] === 0x1f && body[1] === 0x8b);
    if (gzipped) {
      return gunzipSync(body, { maxOutputLength: SITEMAP_DECOMPRESS_CAP }).toString("utf8");
    }
    return body.toString("utf8");
  } catch {
    // gunzip throws when the decompressed size exceeds the cap (gzip bomb) -> skip.
    return null;
  }
}

function parseSitemapXml(xml: string): { locs: string[]; sitemaps: string[] } {
  const locs: string[] = [];
  const sitemaps: string[] = [];
  const isIndex = /<(?:[a-z0-9]+:)?sitemapindex[\s>]/i.test(xml);
  // Namespace-prefix tolerant; unwraps CDATA and decodes entities in the <loc>.
  for (const m of xml.matchAll(/<(?:[a-z0-9]+:)?loc>([\s\S]*?)<\/(?:[a-z0-9]+:)?loc>/gi)) {
    let raw = m[1].trim();
    const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(raw);
    if (cdata) raw = cdata[1].trim();
    const c = canonicalize(decodeEntities(raw));
    if (!c) continue;
    if (isIndex) sitemaps.push(c);
    else locs.push(c);
  }
  return { locs, sitemaps };
}

async function discoverSitemaps(
  origin: string,
  seeds: string[],
  deadline: number,
): Promise<string[]> {
  const queue = [
    ...new Set([
      ...seeds,
      `${origin}/sitemap.xml`,
      `${origin}/sitemap_index.xml`,
      `${origin}/sitemap-index.xml`,
      `${origin}/sitemap.xml.gz`,
    ]),
  ];
  const seenFiles = new Set<string>();
  const locs = new Set<string>();
  let fetched = 0;
  while (
    queue.length &&
    fetched < MAX_SITEMAPS &&
    locs.size < MAX_FRONTIER &&
    Date.now() < deadline
  ) {
    const file = queue.shift();
    if (!file || seenFiles.has(file)) continue;
    seenFiles.add(file);
    let res: Awaited<ReturnType<typeof safeFetch>>;
    try {
      res = await safeFetch(file, { maxBytes: 8 * 1024 * 1024, timeoutMs: 12_000 });
    } catch {
      continue;
    }
    fetched++;
    if (res.status < 200 || res.status >= 300) continue;
    const xml = maybeGunzip(res.url, res.body);
    if (!xml) continue;
    const { locs: pageLocs, sitemaps } = parseSitemapXml(xml);
    for (const s of sitemaps) {
      if (!seenFiles.has(s) && seenFiles.size + queue.length < MAX_SITEMAPS * 2) queue.push(s);
    }
    for (const l of pageLocs) {
      if (sameSite(l, origin) && !isNonHtml(l)) locs.add(l);
    }
  }
  return [...locs];
}

// ---------------------------------------------------------------------------
// Tier 3: shallow prioritized BFS
// ---------------------------------------------------------------------------

async function discoverByCrawl(
  origin: string,
  disallows: string[],
  deadline: number,
): Promise<string[]> {
  const start = canonicalize(origin);
  if (!start) return [];
  const seen = new Set<string>([start]);
  const found = new Set<string>([start]);
  for (const a of ANCHOR_SEEDS) {
    const c = canonicalize(`${origin}/${a}`);
    if (c) found.add(c);
  }
  let frontier = [start];
  let htmlFetches = 0;
  for (
    let depth = 0;
    depth < MAX_DEPTH && frontier.length && htmlFetches < MAX_HTML_FETCHES;
    depth++
  ) {
    const next: string[] = [];
    for (const u of frontier) {
      if (htmlFetches >= MAX_HTML_FETCHES || Date.now() >= deadline) break;
      if (isNonHtml(u) || !allowed(u, disallows)) continue;
      const html = await fetchText(u, 4 * 1024 * 1024);
      htmlFetches++;
      if (!html) continue;
      for (const href of extractHrefs(html, u)) {
        if (
          !sameSite(href, origin) ||
          isNonHtml(href) ||
          seen.has(href) ||
          !allowed(href, disallows)
        ) {
          continue;
        }
        seen.add(href);
        if (found.size < MAX_FRONTIER) {
          found.add(href);
          next.push(href);
        }
      }
    }
    frontier = next;
  }
  return [...found];
}

// ---------------------------------------------------------------------------
// Discovery waterfall + finalization
// ---------------------------------------------------------------------------

// Score, anti-flood cap, and trim a candidate set to the diligence-critical pages.
function finalize(
  candidates: string[],
  source: DiscoverySource,
  origin: string,
  disallows: string[],
): DiscoveryResult {
  const home = canonicalize(origin);
  const pool = dedupeInDomain(home ? [home, ...candidates] : candidates, origin).filter((u) =>
    allowed(u, disallows),
  );
  const scored = pool
    .map((url) => ({ url, score: scoreUrl(url) }))
    .sort((a, b) => b.score - a.score);

  const perSegment = new Map<string, number>();
  const picked: string[] = [];
  for (const { url } of scored) {
    if (picked.length >= MAX_PAGES) break;
    const seg = firstSegment(url);
    const n = perSegment.get(seg) ?? 0;
    if (seg && n >= PER_SEGMENT_CAP) continue; // root ("") is the homepage; never capped
    perSegment.set(seg, n + 1);
    picked.push(url);
  }
  if (home && !picked.includes(home)) picked.unshift(home);
  return { urls: picked.slice(0, MAX_PAGES), source };
}

// The deterministic waterfall: llms.txt -> llms-full.txt (structure only) ->
// sitemaps -> shallow BFS -> homepage-only. The first tier that yields usable
// in-domain URLs wins. Never throws.
export async function discoverSite(rawUrl: string): Promise<DiscoveryResult | null> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return null;
  const origin = toOrigin(normalized);
  if (!origin) return null;

  const deadline = Date.now() + MAX_DISCOVERY_MS;
  const robots = await fetchRobots(origin);

  // Tier 1: llms.txt — owner-curated index of the pages that matter.
  const llmsTxt = await fetchText(`${origin}/llms.txt`, 2 * 1024 * 1024);
  if (llmsTxt && looksLikeMarkdown(llmsTxt)) {
    const links = dedupeInDomain(extractMarkdownLinks(llmsTxt, `${origin}/llms.txt`), origin);
    if (links.length) return finalize(links, "llms", origin, robots.disallows);
  }

  // Tier 1b: llms-full.txt — a whole-site dump. Discovery only: we mine it for the
  // real per-page URLs, never store the monolith (unciteable at page granularity).
  const llmsFull = await fetchText(`${origin}/llms-full.txt`, 8 * 1024 * 1024);
  if (llmsFull && looksLikeMarkdown(llmsFull)) {
    const links = dedupeInDomain(extractMarkdownLinks(llmsFull, `${origin}/llms-full.txt`), origin);
    if (links.length) return finalize(links, "llms-full", origin, robots.disallows);
  }

  // Tier 2: sitemaps (robots Sitemap: directives + conventional locations).
  const sitemapUrls = await discoverSitemaps(origin, robots.sitemaps, deadline);
  if (sitemapUrls.length) return finalize(sitemapUrls, "sitemap", origin, robots.disallows);

  // Tier 3: shallow prioritized BFS from the homepage + anchor probes.
  const crawled = await discoverByCrawl(origin, robots.disallows, deadline);
  if (crawled.length > 1) return finalize(crawled, "bfs", origin, robots.disallows);

  // Last resort: the homepage alone.
  return finalize([], "homepage", origin, robots.disallows);
}

// ---------------------------------------------------------------------------
// Extraction (Exa primary, Tavily fallback) — never throws destructively
// ---------------------------------------------------------------------------

interface ExaContentsPage {
  url?: string | null;
  title?: string | null;
  text?: string | null;
}

async function extractExa(urls: string[]): Promise<CrawledPage[]> {
  const pages: CrawledPage[] = [];
  for (const batch of chunk(urls, EXA_BATCH)) {
    const res = await fetch(EXA_CONTENTS_URL, {
      method: "POST",
      headers: { "x-api-key": exaApiKey(), "content-type": "application/json" },
      body: JSON.stringify({
        urls: batch,
        text: { maxCharacters: MAX_CHARS_PER_PAGE },
        livecrawl: "fallback", // cached when fresh, live-crawl otherwise (quality + cost)
      }),
      signal: AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Exa contents failed: ${res.status} ${await res.text().catch(() => "")}`);
    }
    const json = (await res.json()) as { results?: ExaContentsPage[] };
    for (const r of json.results ?? []) {
      if (!r.url) continue;
      const text = tidyPageText(r.text);
      if (!text) continue;
      pages.push({
        url: r.url,
        title: (r.title ?? "").trim() || null,
        text: text.slice(0, MAX_CHARS_PER_PAGE),
      });
    }
  }
  return pages;
}

interface TavilyExtractPage {
  url?: string | null;
  raw_content?: string | null;
}

async function extractTavily(urls: string[]): Promise<CrawledPage[]> {
  const pages: CrawledPage[] = [];
  for (const batch of chunk(urls, TAVILY_BATCH)) {
    const res = await fetch(TAVILY_EXTRACT_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${tavilyApiKey()}`, "content-type": "application/json" },
      body: JSON.stringify({ urls: batch, extract_depth: "advanced", format: "markdown" }),
      signal: AbortSignal.timeout(EXTRACT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Tavily extract failed: ${res.status} ${await res.text().catch(() => "")}`);
    }
    const json = (await res.json()) as { results?: TavilyExtractPage[] };
    for (const r of json.results ?? []) {
      if (!r.url) continue;
      const text = tidyPageText(r.raw_content);
      if (!text) continue;
      pages.push({ url: r.url, title: null, text: text.slice(0, MAX_CHARS_PER_PAGE) });
    }
  }
  return pages;
}

// Discover then extract a company's site. Returns per-page records (each becomes a
// citeable clarity_documents row) and which discovery tier was used. Never throws:
// returns an empty page set if discovery yields nothing or both engines fail.
export async function crawlSite(
  rawUrl: string,
): Promise<{ pages: CrawledPage[]; source: DiscoverySource | null }> {
  const disc = await discoverSite(rawUrl);
  if (!disc || disc.urls.length === 0) return { pages: [], source: null };

  let pages: CrawledPage[] = [];
  try {
    pages = await extractExa(disc.urls);
  } catch (e) {
    console.error("[crawl] Exa extract failed, falling back to Tavily:", e);
  }
  if (pages.length === 0) {
    try {
      pages = await extractTavily(disc.urls);
    } catch (e) {
      console.error("[crawl] Tavily extract failed:", e);
    }
  }

  // Dedup by canonical URL and by a content signature (defends near-identical pages).
  const seenUrl = new Set<string>();
  const seenText = new Set<string>();
  const out: CrawledPage[] = [];
  for (const p of pages) {
    const cu = canonicalize(p.url) ?? p.url;
    const sig = p.text.slice(0, 200);
    if (seenUrl.has(cu) || seenText.has(sig)) continue;
    seenUrl.add(cu);
    seenText.add(sig);
    out.push({ ...p, url: cu });
  }
  return { pages: out.slice(0, MAX_PAGES), source: disc.source };
}
