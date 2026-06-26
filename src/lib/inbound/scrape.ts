// Website research for the inbound-pitch pipeline. Given a company's URL (often
// pulled from a deck or the sender's email domain), we fetch the homepage plus a
// few high-signal subpages (about / team / product / pricing) and return one
// clean text block per page for the LLM stage. Exa /contents does this in a single
// call via its `subpages` crawl; Tavily /extract is the fallback (one URL at a
// time, so we discover candidate pages first). Server-only, raw fetch, no SDKs.
//
// API contracts (verified live, 2026):
//   Exa    POST https://api.exa.ai/contents — auth header `x-api-key`,
//          `subpages` + `subpageTarget` to crawl about/team/etc.
//          docs: https://exa.ai/docs/reference/get-contents
//   Tavily POST https://api.tavily.com/extract — auth `Authorization: Bearer …`
//          docs: https://docs.tavily.com/documentation/api-reference/endpoint/extract

const EXA_CONTENTS_URL = "https://api.exa.ai/contents";
const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";

// Network timeout per upstream call. Crawling subpages can be slow, so generous.
const REQUEST_TIMEOUT_MS = 40_000;

// Token-bounding caps (context engineering): keep any single page reasonable and
// the whole research payload well under the model's budget.
const MAX_CHARS_PER_PAGE = 12_000;
const MAX_TOTAL_CHARS = 40_000;

// Aim for main + about/team/product/pricing (+ maybe a blog), so ~5-6 pages.
const SUBPAGE_TARGETS = ["about", "team", "product", "pricing", "blog"];
const SUBPAGE_COUNT = 5;

export interface SourceBlock {
  source: "website";
  /** The page URL this text was extracted from. */
  ref: string;
  text: string;
}

export interface ScrapeResult {
  blocks: SourceBlock[];
  companyName: string | null;
  resolvedUrl: string | null;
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

// Coerce arbitrary user input into a valid http(s) URL. A bare domain like
// "ramp.com" (or "www.ramp.com/about") becomes "https://ramp.com/about".
// Returns null when the input can't be turned into an http(s) URL.
export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

// Strip common nav/boilerplate noise from extracted page text. Exa/Tavily already
// return mostly-clean body text; this trims cookie banners, skip-links, and the
// long whitespace runs that survive markdown conversion.
export function tidyPageText(raw: string | null | undefined): string {
  if (!raw) return "";
  return (
    raw
      .replace(/\r/g, "")
      // Drop obvious cookie / consent / skip-link lines.
      .replace(/^.*\b(accept all cookies|cookie preferences|skip to (main )?content)\b.*$/gim, "")
      // Collapse 3+ blank lines to a single blank line.
      .replace(/\n{3,}/g, "\n\n")
      // Collapse runs of spaces/tabs.
      .replace(/[ \t]{2,}/g, " ")
      .trim()
  );
}

// Derive a short company name from a page title or og:site_name-style string,
// falling back to the registrable hostname when the title is just a tagline.
// Titles follow the "<page> | <Brand>" or "<Brand> - <tagline>" conventions, so
// the brand is the shortest segment and almost always sits at one of the ends.
// e.g. "Ramp - Corporate Cards" / "Spend Management … | Ramp" / "ramp.com" -> "Ramp".
function deriveCompanyName(title: string | null | undefined, hostname?: string): string | null {
  const hostBrand = hostname ? hostnameToBrand(hostname) : null;

  const segments = (title ?? "")
    .split(/\s+[-|–—:·]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 1) {
    // Prefer whichever end-segment matches the hostname brand (most reliable),
    // otherwise take the shortest end segment — the brand, not the tagline.
    const first = segments[0];
    const last = segments[segments.length - 1];
    if (hostBrand) {
      if (last.toLowerCase().includes(hostBrand.toLowerCase())) return last;
      if (first.toLowerCase().includes(hostBrand.toLowerCase())) return first;
    }
    const shortest = first.length <= last.length ? first : last;
    if (shortest.length <= 40) return shortest;
  } else if (segments.length === 1 && segments[0].length <= 40) {
    return segments[0];
  }

  return hostBrand;
}

// "www.ramp.com" -> "Ramp". Capitalizes the registrable label.
function hostnameToBrand(hostname: string): string | null {
  const label = hostname.replace(/^www\./, "").split(".")[0];
  if (!label) return null;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Enforce the total-char budget by truncating the longest blocks first, so we
// drop bulk from verbose pages before sacrificing short, high-signal ones.
function enforceTotalBudget(blocks: SourceBlock[]): SourceBlock[] {
  let total = blocks.reduce((sum, b) => sum + b.text.length, 0);
  if (total <= MAX_TOTAL_CHARS) return blocks;

  // Indices sorted longest-first; shave each down until we're under budget.
  const order = blocks
    .map((_, i) => i)
    .sort((a, b) => blocks[b].text.length - blocks[a].text.length);
  for (const i of order) {
    if (total <= MAX_TOTAL_CHARS) break;
    const overflow = total - MAX_TOTAL_CHARS;
    const block = blocks[i];
    // Don't shave a block below a useful floor; move on to the next longest.
    const target = Math.max(block.text.length - overflow, 500);
    if (target < block.text.length) {
      total -= block.text.length - target;
      block.text = block.text.slice(0, target);
    }
  }
  return blocks;
}

// Turn a raw page (url + text) into a capped SourceBlock, or null if empty.
function toBlock(
  url: string | null | undefined,
  text: string | null | undefined,
): SourceBlock | null {
  if (!url) return null;
  const tidy = tidyPageText(text);
  if (!tidy) return null;
  return {
    source: "website",
    ref: url,
    text: tidy.length > MAX_CHARS_PER_PAGE ? tidy.slice(0, MAX_CHARS_PER_PAGE) : tidy,
  };
}

// ---------------------------------------------------------------------------
// Exa /contents (primary)
// ---------------------------------------------------------------------------

interface ExaContentsPage {
  title?: string | null;
  url?: string | null;
  text?: string | null;
}
interface ExaContentsResult extends ExaContentsPage {
  subpages?: ExaContentsPage[] | null;
}
interface ExaContentsResponse {
  results?: ExaContentsResult[];
}

// Fetch homepage + crawled subpages in one Exa call. `livecrawl: "fallback"`
// keeps it fast (cached when fresh, live-crawls otherwise).
async function scrapeExa(url: string): Promise<ScrapeResult | null> {
  const res = await fetch(EXA_CONTENTS_URL, {
    method: "POST",
    headers: {
      "x-api-key": exaApiKey(),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      urls: [url],
      text: { maxCharacters: MAX_CHARS_PER_PAGE },
      livecrawl: "fallback",
      subpages: SUBPAGE_COUNT,
      subpageTarget: SUBPAGE_TARGETS,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Exa contents failed: ${res.status} ${await res.text().catch(() => "")}`);
  }

  const json = (await res.json()) as ExaContentsResponse;
  const main = json.results?.[0];
  if (!main) return null;

  const blocks: SourceBlock[] = [];
  const seen = new Set<string>();
  const pages: ExaContentsPage[] = [main, ...(main.subpages ?? [])];
  for (const page of pages) {
    const block = toBlock(page.url, page.text);
    if (block && !seen.has(block.ref)) {
      seen.add(block.ref);
      blocks.push(block);
    }
  }
  if (blocks.length === 0) return null;

  const resolvedUrl = main.url ?? url;
  let hostname: string | undefined;
  try {
    hostname = new URL(resolvedUrl).hostname;
  } catch {
    /* leave hostname undefined */
  }

  return {
    blocks: enforceTotalBudget(blocks),
    companyName: deriveCompanyName(main.title, hostname),
    resolvedUrl,
  };
}

// ---------------------------------------------------------------------------
// Tavily fallback: /search (site:) to discover pages, then /extract for text
// ---------------------------------------------------------------------------

interface TavilySearchHit {
  title?: string | null;
  url?: string | null;
}
interface TavilySearchResponse {
  results?: TavilySearchHit[];
}
interface TavilyExtractResult {
  url?: string | null;
  raw_content?: string | null;
}
interface TavilyExtractResponse {
  results?: TavilyExtractResult[];
}

// Discover candidate pages on the domain via a site-scoped Tavily search, so we
// have about/team/etc. URLs to extract (Tavily has no native subpage crawl).
async function discoverTavilyPages(homepage: string, hostname: string): Promise<string[]> {
  const urls = [homepage];
  const seen = new Set([homepage]);
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tavilyApiKey()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        query: `${hostname} about team product pricing`,
        max_results: 8,
        search_depth: "basic",
        include_domains: [hostname],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) {
      const json = (await res.json()) as TavilySearchResponse;
      for (const hit of json.results ?? []) {
        if (hit.url && !seen.has(hit.url) && urls.length < 6) {
          seen.add(hit.url);
          urls.push(hit.url);
        }
      }
    }
  } catch (e) {
    console.error("[inbound/scrape] Tavily page discovery failed:", e);
  }
  return urls;
}

// Tavily /extract accepts up to 20 URLs at once; we send our discovered set and
// build one block per successfully-extracted page.
async function scrapeTavily(url: string): Promise<ScrapeResult | null> {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return null;
  }

  const candidates = await discoverTavilyPages(url, hostname);

  const res = await fetch(TAVILY_EXTRACT_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tavilyApiKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      urls: candidates,
      extract_depth: "basic",
      format: "text",
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Tavily extract failed: ${res.status} ${await res.text().catch(() => "")}`);
  }

  const json = (await res.json()) as TavilyExtractResponse;
  const blocks: SourceBlock[] = [];
  const seen = new Set<string>();
  for (const r of json.results ?? []) {
    const block = toBlock(r.url, r.raw_content);
    if (block && !seen.has(block.ref)) {
      seen.add(block.ref);
      blocks.push(block);
    }
  }
  if (blocks.length === 0) return null;

  return {
    blocks: enforceTotalBudget(blocks),
    // Tavily /extract doesn't return titles, so derive from the hostname.
    companyName: hostnameToBrand(hostname),
    // Prefer the homepage extraction's resolved URL if present.
    resolvedUrl: blocks.find((b) => b.ref === url)?.ref ?? blocks[0]?.ref ?? url,
  };
}

const EMPTY: ScrapeResult = { blocks: [], companyName: null, resolvedUrl: null };

// Research a company's website: homepage + about/team/product/pricing subpages.
// Tries Exa /contents (single-call subpage crawl), falls back to Tavily
// discover+extract. Never throws: returns an empty result if both engines fail.
export async function scrapeCompanyWebsite(url: string): Promise<ScrapeResult> {
  const normalized = normalizeUrl(url);
  if (!normalized) return EMPTY;

  try {
    const exa = await scrapeExa(normalized);
    if (exa) return exa;
  } catch (e) {
    console.error("[inbound/scrape] Exa contents failed, falling back to Tavily:", e);
  }

  try {
    const tavily = await scrapeTavily(normalized);
    if (tavily) return tavily;
  } catch (e) {
    console.error("[inbound/scrape] Tavily extract failed:", e);
  }

  return EMPTY;
}
