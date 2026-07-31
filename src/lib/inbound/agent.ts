import { extractProfile, mergeProfiles } from "./extract";
import { scrapeCompanyWebsite } from "./scrape";
import { webSearchCompany } from "./search";
import { type Cell, type CompanyProfileCells, emptyProfile, type SourceBlock } from "./types";

// Hosts that are never a company's own site (so they don't get scraped as one).
const NON_COMPANY_HOST =
  /(google\.|gmail\.|calendly\.|linkedin\.|twitter\.|x\.com|facebook\.|instagram\.|youtube\.|docsend\.|dropbox\.|notion\.so|zoom\.us|loom\.com|github\.com|medium\.com|substack\.com|t\.co)/i;

function hostOf(url: string): string {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Company URLs found in free text (excludes social/file/scheduling links).
export function findCompanyUrls(text: string): string[] {
  const urls = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const clean = raw.replace(/[.,);]+$/, "");
    const host = hostOf(clean);
    if (!host || NON_COMPANY_HOST.test(host) || seen.has(host)) continue;
    seen.add(host);
    out.push(clean);
  }
  return out;
}

function status(cells: CompanyProfileCells, k: keyof CompanyProfileCells): string {
  return (cells[k] as Cell<unknown>).status;
}

// "Thin" profile => worth one more gather pass.
function isThin(cells: CompanyProfileCells): boolean {
  return (
    status(cells, "company_name") === "missing" ||
    status(cells, "company_description") === "missing" ||
    status(cells, "elevator_pitch") === "missing" ||
    status(cells, "industry") === "missing"
  );
}

export interface AgentResult {
  cells: CompanyProfileCells;
  blocks: SourceBlock[];
  toolLog: string[];
}

// Bounded gather -> extract -> (enrich -> re-extract) loop. Control flow is
// deterministic CODE (Karpathy: keep the model on a leash; the LLM only does the
// grounded extraction). Tools: scrape_website, web_search — used only to fill
// gaps, capped at 2 enrichment rounds. The "they only sent a URL" case is handled
// by scraping the site before the first extraction.
export async function runExtractionAgent(opts: {
  emailBlock: SourceBlock | null;
  deckBlocks: SourceBlock[];
  bodyText: string;
}): Promise<AgentResult> {
  const toolLog: string[] = [];
  const blocks: SourceBlock[] = [];
  if (opts.emailBlock) blocks.push(opts.emailBlock);
  blocks.push(...opts.deckBlocks);

  const scraped = new Set<string>();

  // Website-only path: no deck -> scrape a company URL up front.
  if (opts.deckBlocks.length === 0) {
    const url = findCompanyUrls(opts.bodyText)[0];
    if (url) {
      toolLog.push(`scrape_website(${url})`);
      const r = await scrapeCompanyWebsite(url);
      scraped.add(hostOf(url));
      if (r.blocks.length) blocks.push(...r.blocks);
    }
  }

  let cells = await extractProfile(blocks);

  for (let round = 0; round < 2 && isThin(cells); round++) {
    let added = false;

    // Prefer scraping a known/extracted website we haven't fetched yet.
    const extractedSite =
      status(cells, "website") !== "missing" ? (cells.website.value as string | null) : null;
    const candidate =
      [extractedSite, ...findCompanyUrls(opts.bodyText)].find(
        (u): u is string => !!u && !scraped.has(hostOf(u)),
      ) ?? null;

    if (candidate) {
      toolLog.push(`scrape_website(${candidate})`);
      const r = await scrapeCompanyWebsite(candidate);
      scraped.add(hostOf(candidate));
      if (r.blocks.length) {
        blocks.push(...r.blocks);
        added = true;
      }
    } else if (status(cells, "company_name") !== "missing" && cells.company_name.value) {
      const industry =
        status(cells, "industry") !== "missing" ? (cells.industry.value ?? []).join(" ") : "";
      const q = `${cells.company_name.value} ${industry} startup company`.trim();
      toolLog.push(`web_search(${q})`);
      const results = await webSearchCompany(q, 5);
      const webBlocks: SourceBlock[] = results
        .slice(0, 5)
        .filter((r) => r.title || r.text)
        .map((r) => ({ source: "web", ref: r.url, text: `${r.title}\n${r.text}` }));
      if (webBlocks.length) {
        blocks.push(...webBlocks);
        added = true;
      }
    }

    if (!added) break; // nothing new to learn -> stop (don't spin)
    // Merge field by field: the enriched round wins where it grounded a value,
    // and a field it dropped keeps the value an earlier round already verified.
    const next = await extractProfile(blocks);
    cells = mergeProfiles(cells, next);
  }

  return { cells, blocks, toolLog };
}

export { emptyProfile };
