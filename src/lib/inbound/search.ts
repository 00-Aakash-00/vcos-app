// Web search for the inbound-pitch research pipeline. When a founder pitches a
// company, we run a couple of web searches (company name, founders, market) to
// gather third-party signal beyond the deck itself. Exa is the primary engine
// (neural search + page text in one call); Tavily is the fallback when Exa errors
// or returns nothing. Server-only, raw fetch, no SDKs.
//
// API contracts (verified live, 2026):
//   Exa    POST https://api.exa.ai/search   — auth header `x-api-key`
//          docs: https://exa.ai/docs/reference/search
//   Tavily POST https://api.tavily.com/search — auth header `Authorization: Bearer …`
//          docs: https://docs.tavily.com/documentation/api-reference/endpoint/search

const EXA_SEARCH_URL = "https://api.exa.ai/search";
const EXA_CONTENTS_URL = "https://api.exa.ai/contents";
const EXA_FINDSIMILAR_URL = "https://api.exa.ai/findSimilar";
const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";

// Network timeout per upstream call. Generous because Exa `auto` can crawl.
const REQUEST_TIMEOUT_MS = 25_000;

// Per-result snippet cap so search context stays lean for the LLM stage.
const MAX_SNIPPET_CHARS = 1_500;
// Full-content cap for /contents and /extract (grounding text needs more than a snippet).
const MAX_CONTENT_CHARS = 8_000;

export interface WebSearchResult {
  title: string;
  url: string;
  /** Snippet / summary text for the result. May be "" when the engine returns none. */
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

// Collapse runs of whitespace and trim to a sane length. Search snippets are
// already short, so this mostly normalizes newlines from page text. `max` lets
// the /contents + /extract callers keep more text for grounding.
function tidySnippet(raw: string | null | undefined, max: number = MAX_SNIPPET_CHARS): string {
  if (!raw) return "";
  const clean = raw.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max) : clean;
}

// Exa response shape (only the fields we read).
interface ExaSearchResult {
  title?: string | null;
  url?: string | null;
  text?: string | null;
  summary?: string | null;
}
interface ExaSearchResponse {
  results?: ExaSearchResult[];
}

// Exa /search with inline contents. `type: "auto"` lets Exa pick neural vs.
// keyword; we ask for compact text so each result carries a usable snippet.
async function searchExa(query: string, numResults: number): Promise<WebSearchResult[]> {
  const res = await fetch(EXA_SEARCH_URL, {
    method: "POST",
    headers: {
      "x-api-key": exaApiKey(),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      query,
      type: "auto",
      numResults,
      contents: {
        text: { maxCharacters: MAX_SNIPPET_CHARS, verbosity: "compact" },
      },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Exa search failed: ${res.status} ${await res.text().catch(() => "")}`);
  }

  const json = (await res.json()) as ExaSearchResponse;
  const results = json.results ?? [];
  return results
    .filter((r): r is ExaSearchResult & { url: string } => Boolean(r.url))
    .map((r) => ({
      title: (r.title ?? "").trim(),
      url: r.url,
      text: tidySnippet(r.text ?? r.summary),
    }));
}

// Tavily response shape (only the fields we read).
interface TavilySearchResult {
  title?: string | null;
  url?: string | null;
  content?: string | null;
}
interface TavilySearchResponse {
  results?: TavilySearchResult[];
}

// Tavily /search fallback. `content` is Tavily's relevance snippet, which maps
// cleanly to our `text` field.
async function searchTavily(query: string, numResults: number): Promise<WebSearchResult[]> {
  const res = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tavilyApiKey()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      query,
      // Tavily caps max_results at 20.
      max_results: Math.min(numResults, 20),
      search_depth: "basic",
      topic: "general",
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Tavily search failed: ${res.status} ${await res.text().catch(() => "")}`);
  }

  const json = (await res.json()) as TavilySearchResponse;
  const results = json.results ?? [];
  return results
    .filter((r): r is TavilySearchResult & { url: string } => Boolean(r.url))
    .map((r) => ({
      title: (r.title ?? "").trim(),
      url: r.url,
      text: tidySnippet(r.content),
    }));
}

// Run a web search for company research. Tries Exa first, falls back to Tavily on
// error or empty result. Never throws: returns [] if both engines fail.
export async function webSearchCompany(query: string, numResults = 6): Promise<WebSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const want = Math.max(1, Math.min(numResults, 25));

  try {
    const exa = await searchExa(trimmed, want);
    if (exa.length > 0) return exa;
  } catch (e) {
    console.error("[inbound/search] Exa search failed, falling back to Tavily:", e);
  }

  try {
    return await searchTavily(trimmed, want);
  } catch (e) {
    console.error("[inbound/search] Tavily search failed:", e);
    return [];
  }
}

// ----------------------------------------------------------------------------
// Due-diligence research primitives (Clarity). Richer than webSearchCompany:
// category-aware search, full page-content extraction, and competitor discovery.
// Same Exa-primary / Tavily-fallback resilience; never throw destructively.
// ----------------------------------------------------------------------------

export type SearchCategory =
  | "company"
  | "news"
  | "financial report"
  | "people"
  | "research paper"
  | "general";

export interface WebSearchOptions {
  /** Bias the search; routes to Exa `category` (and Tavily topic for news/finance). */
  category?: SearchCategory;
  /** Only results from the last N days (routes the request to Tavily news). */
  recencyDays?: number;
  numResults?: number;
  /** fast = Tavily basic / Exa fast; deep = Exa neural + inline contents. */
  depth?: "fast" | "deep";
}

export interface PageContent {
  url: string;
  title: string;
  text: string;
  highlights?: string[];
  summary?: string;
  publishedDate?: string;
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

interface ExaRichResult extends ExaSearchResult {
  highlights?: string[] | null;
  publishedDate?: string | null;
}
interface ExaRichResponse {
  results?: ExaRichResult[];
}

// Exa neural/category search with inline contents (one round trip).
async function searchExaRich(
  query: string,
  numResults: number,
  opts: WebSearchOptions,
): Promise<WebSearchResult[]> {
  const body: Record<string, unknown> = {
    query,
    type: opts.depth === "fast" ? "fast" : "neural",
    numResults,
    contents: {
      text: { maxCharacters: MAX_SNIPPET_CHARS, verbosity: "compact" },
      highlights: { query, numSentences: 2 },
    },
  };
  if (opts.category && opts.category !== "general") body.category = opts.category;
  if (opts.recencyDays) body.startPublishedDate = isoDaysAgo(opts.recencyDays);

  const res = await fetch(EXA_SEARCH_URL, {
    method: "POST",
    headers: { "x-api-key": exaApiKey(), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Exa search failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as ExaRichResponse;
  return (json.results ?? [])
    .filter((r): r is ExaRichResult & { url: string } => Boolean(r.url))
    .map((r) => ({
      title: (r.title ?? "").trim(),
      url: r.url,
      text: tidySnippet(r.text ?? (r.highlights ?? []).join(" ") ?? r.summary),
    }));
}

// Tavily news/finance/general search (fast, fresh).
async function searchTavilyRich(
  query: string,
  numResults: number,
  opts: WebSearchOptions,
): Promise<WebSearchResult[]> {
  const topic = opts.recencyDays
    ? "news"
    : opts.category === "financial report"
      ? "finance"
      : "general";
  const body: Record<string, unknown> = {
    query,
    max_results: Math.min(numResults, 20),
    search_depth: opts.depth === "deep" ? "advanced" : "basic",
    topic,
  };
  if (opts.recencyDays) body.days = opts.recencyDays;

  const res = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${tavilyApiKey()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Tavily search failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as TavilySearchResponse;
  return (json.results ?? [])
    .filter((r): r is TavilySearchResult & { url: string } => Boolean(r.url))
    .map((r) => ({ title: (r.title ?? "").trim(), url: r.url, text: tidySnippet(r.content) }));
}

// Category-aware web search for DD. News/recency routes to Tavily first (fresh,
// cheap); everything else to Exa (neural + category). Falls back to the other
// engine; never throws.
export async function webSearch(
  query: string,
  opts: WebSearchOptions = {},
): Promise<WebSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const want = Math.max(1, Math.min(opts.numResults ?? 6, 25));
  const newsy = typeof opts.recencyDays === "number" && opts.recencyDays > 0;

  const exa = () => searchExaRich(trimmed, want, opts);
  const tav = () => searchTavilyRich(trimmed, want, opts);
  const [primary, fallback] = newsy ? [tav, exa] : [exa, tav];

  try {
    const r = await primary();
    if (r.length > 0) return r;
  } catch (e) {
    console.error("[clarity/search] primary engine failed, falling back:", e);
  }
  try {
    return await fallback();
  } catch (e) {
    console.error("[clarity/search] fallback engine failed:", e);
    return [];
  }
}

interface ExaContentsResult {
  url?: string | null;
  title?: string | null;
  text?: string | null;
  summary?: string | null;
  highlights?: string[] | null;
  publishedDate?: string | null;
}
interface ExaContentsResponse {
  results?: ExaContentsResult[];
}

async function exaContents(urls: string[], query?: string): Promise<PageContent[]> {
  const body: Record<string, unknown> = {
    urls,
    text: { maxCharacters: MAX_CONTENT_CHARS },
    summary: query ? { query } : true,
    livecrawlTimeout: 12_000,
  };
  if (query) body.highlights = { query, maxCharacters: 1_200 };

  const res = await fetch(EXA_CONTENTS_URL, {
    method: "POST",
    headers: { "x-api-key": exaApiKey(), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Exa contents failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as ExaContentsResponse;
  return (json.results ?? [])
    .filter((r): r is ExaContentsResult & { url: string } => Boolean(r.url))
    .map((r) => ({
      url: r.url,
      title: (r.title ?? "").trim(),
      text: tidySnippet(r.text, MAX_CONTENT_CHARS),
      highlights: r.highlights ?? undefined,
      summary: r.summary ?? undefined,
      publishedDate: r.publishedDate ?? undefined,
    }));
}

interface TavilyExtractResult {
  url?: string | null;
  raw_content?: string | null;
  title?: string | null;
}
interface TavilyExtractResponse {
  results?: TavilyExtractResult[];
}

async function tavilyExtract(urls: string[]): Promise<PageContent[]> {
  const res = await fetch(TAVILY_EXTRACT_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${tavilyApiKey()}`, "content-type": "application/json" },
    body: JSON.stringify({ urls, extract_depth: "advanced", format: "markdown" }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Tavily extract failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as TavilyExtractResponse;
  return (json.results ?? [])
    .filter((r): r is TavilyExtractResult & { url: string } => Boolean(r.url))
    .map((r) => ({
      url: r.url,
      title: (r.title ?? "").trim(),
      text: tidySnippet(r.raw_content, MAX_CONTENT_CHARS),
    }));
}

// Pull clean, LLM-ready full-page content for specific URLs (handles PDFs / JS
// pages). Exa /contents primary, Tavily /extract fallback. Never throws.
export async function getPageContents(urls: string[], query?: string): Promise<PageContent[]> {
  const clean = Array.from(new Set(urls.filter((u) => Boolean(u?.trim())))).slice(0, 20);
  if (clean.length === 0) return [];
  try {
    const r = await exaContents(clean, query);
    if (r.length > 0) return r;
  } catch (e) {
    console.error("[clarity/search] Exa contents failed, falling back to Tavily extract:", e);
  }
  try {
    return await tavilyExtract(clean);
  } catch (e) {
    console.error("[clarity/search] Tavily extract failed:", e);
    return [];
  }
}

interface ExaFindSimilarResponse {
  results?: ExaRichResult[];
}

// Semantic competitors of a company homepage (Exa findSimilar — no Tavily analog).
export async function findCompetitors(
  companyUrl: string,
  numResults = 8,
): Promise<WebSearchResult[]> {
  const url = companyUrl.trim();
  if (!url) return [];
  try {
    const res = await fetch(EXA_FINDSIMILAR_URL, {
      method: "POST",
      headers: { "x-api-key": exaApiKey(), "content-type": "application/json" },
      body: JSON.stringify({
        url,
        excludeSourceDomain: true,
        numResults: Math.max(1, Math.min(numResults, 25)),
        contents: { summary: { query: "what this company builds and its market" } },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Exa findSimilar failed: ${res.status} ${await res.text().catch(() => "")}`);
    }
    const json = (await res.json()) as ExaFindSimilarResponse;
    return (json.results ?? [])
      .filter((r): r is ExaRichResult & { url: string } => Boolean(r.url))
      .map((r) => ({
        title: (r.title ?? "").trim(),
        url: r.url,
        text: tidySnippet(r.summary ?? r.text),
      }));
  } catch (e) {
    console.error("[clarity/search] findCompetitors failed:", e);
    return [];
  }
}
