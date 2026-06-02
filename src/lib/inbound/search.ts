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
const TAVILY_SEARCH_URL = "https://api.tavily.com/search";

// Network timeout per upstream call. Generous because Exa `auto` can crawl.
const REQUEST_TIMEOUT_MS = 25_000;

// Per-result snippet cap so search context stays lean for the LLM stage.
const MAX_SNIPPET_CHARS = 1_500;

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

// Collapse runs of whitespace and trim to a sane snippet length. Search snippets
// are already short, so this mostly normalizes newlines from page text.
function tidySnippet(raw: string | null | undefined): string {
  if (!raw) return "";
  const clean = raw.replace(/\s+/g, " ").trim();
  return clean.length > MAX_SNIPPET_CHARS ? clean.slice(0, MAX_SNIPPET_CHARS) : clean;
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
