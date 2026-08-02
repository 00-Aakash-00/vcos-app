// Single source of truth for data-room document classification. A document's
// `doc_type` is auto-detected from its filename/extension (no LLM call) and can be
// overridden by the user. It drives two things: the LlamaParse parsing instruction
// for rich files (parse a cap table differently from a pitch deck), and the per-type
// comprehension guidance the DD subagents get when they read it. The enum is
// validated here in TypeScript (the DB column is nullable, no CHECK) so adding a type
// never needs a migration.

export const DOC_TYPES = [
  "pitch_deck",
  "cap_table",
  "financials",
  "legal",
  "customers",
  "market_research",
  "product",
  "team",
  "website",
  "other",
] as const;

export type DocType = (typeof DOC_TYPES)[number];

// Types the AI enrichment classifier may assign. "website" is excluded: it is a
// provenance tag set deterministically when a page is crawled from the company's
// own site (so the classifier never mislabels an uploaded file as a website page).
export const CLASSIFIABLE_DOC_TYPES = DOC_TYPES.filter((t) => t !== "website") as Exclude<
  DocType,
  "website"
>[];

// How an uploaded file is parsed.
export type ParseStrategy = "text" | "tabular" | "rich" | "rejected";

// Friendly labels for the UI chip + override dropdown.
export const DOC_TYPE_LABELS: Record<DocType, string> = {
  pitch_deck: "Pitch deck",
  cap_table: "Cap table",
  financials: "Financials",
  legal: "Legal",
  customers: "Customers",
  market_research: "Market research",
  product: "Product / tech",
  team: "Team",
  website: "Company website",
  other: "Other",
};

// Coerce the nullable DB value into a known type (defaults to "other").
export function normalizeDocType(value: string | null | undefined): DocType {
  return value && (DOC_TYPES as readonly string[]).includes(value) ? (value as DocType) : "other";
}

function extOf(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return m ? m[1].toLowerCase() : "";
}

const TEXT_EXTS = new Set(["txt", "md", "markdown", "json", "rtf"]);
const TABULAR_EXTS = new Set(["xlsx", "xlsm", "xls", "csv", "tsv"]);
const RICH_EXTS = new Set([
  "pdf",
  "docx",
  "doc",
  "odt",
  "pptx",
  "ppt",
  "key",
  "keynote",
  "odp",
  "pages",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "tiff",
  "tif",
  "bmp",
  "heic",
]);
// Genuinely unhandleable: archives, binaries, media. Everything else falls through
// to a best-effort LlamaParse rather than a hard reject (generous by default).
const DENY_EXTS = new Set([
  "zip",
  "rar",
  "7z",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "exe",
  "dmg",
  "app",
  "msi",
  "iso",
  "bin",
  "mp4",
  "mov",
  "avi",
  "mkv",
  "webm",
  "mp3",
  "wav",
  "m4a",
  "aac",
  "flac",
]);

// Decide how to parse a file. Extension wins; content-type is the tie-breaker so a
// renamed/extensionless upload still routes sensibly.
export function detectStrategy(
  filename: string,
  contentType: string | null | undefined,
): ParseStrategy {
  const e = extOf(filename);
  const ct = (contentType ?? "").toLowerCase();

  if (DENY_EXTS.has(e) || /^(video|audio)\//.test(ct) || /\b(zip|x-rar|x-7z|x-tar)\b/.test(ct)) {
    return "rejected";
  }
  if (TABULAR_EXTS.has(e) || /spreadsheet|ms-excel|\bcsv\b/.test(ct)) return "tabular";
  if (TEXT_EXTS.has(e) || (/^text\//.test(ct) && !/csv/.test(ct))) return "text";
  if (RICH_EXTS.has(e)) return "rich";
  // Unknown extension: lean on the content-type, else best-effort rich.
  if (/^text\//.test(ct)) return "text";
  return "rich";
}

// Ordered keyword heuristics (first match wins). Filenames in a real data room are
// highly diagnostic ("Cap Table v3.xlsx", "Financial Model.xlsx", "SAFE - YC.pdf").
const TYPE_PATTERNS: [RegExp, DocType][] = [
  [
    /cap[\s_-]?table|capitali[sz]ation|\bcaptable\b|fully[\s_-]?diluted|\bshare[\s_-]?ledger\b/,
    "cap_table",
  ],
  [
    /\bsafe\b|term[\s_-]?sheet|incorporat|\bbylaws?\b|board[\s_-]?(minutes|consent)|stock[\s_-]?purchase|\bspa\b|\bnda\b|articles[\s_-]?of|certificate[\s_-]?of[\s_-]?inc|convertible[\s_-]?note|\bcharter\b|operating[\s_-]?agreement|shareholders?[\s_-]?agreement|\b83\(b\)\b/,
    "legal",
  ],
  [
    /financ|p&l|p[\s_-]?and[\s_-]?l|income[\s_-]?statement|balance[\s_-]?sheet|cash[\s_-]?flow|\bburn\b|runway|\bbudget\b|forecast|projection|\bmodel\b|\bmrr\b|\barr\b|\brevenue\b|unit[\s_-]?econ|\bkpis?\b|\bmetrics\b|\bp&l\b/,
    "financials",
  ],
  [
    /customers?|\breferences?\b|pipeline|\bsales\b|\bchurn\b|\bcohort\b|retention|\baccounts?\b|\bnrr\b|\bgrr\b/,
    "customers",
  ],
  [
    /\bmarket\b|\bindustry\b|\bresearch\b|\btam\b|\bsam\b|\bsom\b|competit|landscape|\banalyst\b/,
    "market_research",
  ],
  [/\bteam\b|founders?|\bresume\b|\bcv\b|\bbio\b|org[\s_-]?chart|\bhiring\b|\bpeople\b/, "team"],
  [
    /\bproduct\b|architect|technical|tech[\s_-]?spec|roadmap|\bsecurity\b|whitepaper|\bpatent\b|\bapi\b|\bdemo\b/,
    "product",
  ],
  [/\bpitch\b|\bdeck\b|presentation|investor[\s_-]?(update|memo|deck)|\boverview\b/, "pitch_deck"],
];

const PRESENTATION_EXTS = new Set(["pptx", "ppt", "key", "keynote", "odp"]);

// Auto-detect the document's type from its filename (+ extension as a fallback).
export function detectDocType(filename: string, contentType?: string | null): DocType {
  const name = (filename ?? "").toLowerCase();
  for (const [re, type] of TYPE_PATTERNS) {
    if (re.test(name)) return type;
  }
  const e = extOf(name);
  const ct = (contentType ?? "").toLowerCase();
  if (PRESENTATION_EXTS.has(e) || /presentation|powerpoint|keynote/.test(ct)) return "pitch_deck";
  return "other";
}

// Doc type for an EMAIL attachment. Filename heuristics first (a "SAFE.pdf" emailed
// alongside the deck is legal, not a deck), falling back to pitch_deck only when the
// heuristic gives up and inbound tagged this one as the deck. That fallback alone would
// be wrong: isDeckLike counts any PDF as a deck, so it would file every emailed SAFE
// under pitch_deck. Shared by promotion and the Flow drawer so a deck is labelled the
// same in the data room and in Flow.
export function attachmentDocType(
  filename: string | null,
  contentType: string | null,
  kind: string,
): DocType {
  const detected = detectDocType(filename ?? "", contentType);
  if (detected !== "other") return detected;
  return kind === "deck" ? "pitch_deck" : "other";
}

// LlamaParse `parsing_instruction` per type for the RICH path. `undefined` => let
// startParseJob use its built-in deck instruction (so pitch decks keep that wording
// without duplicating it across the inbound + clarity layers).
const GENERAL_INSTRUCTION =
  "This is a due-diligence document. Preserve every section heading, table (as HTML), figure, date, " +
  "and number exactly as written. Convert charts and graphs into Markdown tables of their underlying " +
  "data points with units. Do not summarize, infer, round, or omit content.";

const FINANCIALS_INSTRUCTION =
  "This is a financial document (statements or a model). Preserve every table exactly with its row and " +
  "column labels, periods, and units, output as HTML. Transcribe all figures verbatim (revenue, COGS, " +
  "gross margin, opex, EBITDA, net burn, cash, runway, ARR/MRR, growth rates, headcount). Keep every " +
  "period column and every sheet. Do not summarize, round, or omit any line item.";

const CAP_TABLE_INSTRUCTION =
  "This is a capitalization table. Preserve every row exactly: shareholder or instrument name, security " +
  "class, share count, price per share, ownership %, and fully-diluted %. Keep every column and every " +
  "sheet, output as HTML tables with the exact numbers. Do not summarize, round, or drop any row.";

const LEGAL_INSTRUCTION =
  "This is a legal or contractual document. Preserve all clause and section numbering, defined terms, " +
  "parties, dates, and dollar amounts. Transcribe the text verbatim. Do not paraphrase, summarize, or " +
  "omit clauses. Keep any tables (such as payment or vesting schedules) intact.";

const DOC_TYPE_INSTRUCTIONS: Record<DocType, string | undefined> = {
  pitch_deck: undefined,
  cap_table: CAP_TABLE_INSTRUCTION,
  financials: FINANCIALS_INSTRUCTION,
  legal: LEGAL_INSTRUCTION,
  customers: GENERAL_INSTRUCTION,
  market_research: GENERAL_INSTRUCTION,
  product: GENERAL_INSTRUCTION,
  team: GENERAL_INSTRUCTION,
  // Crawled web pages arrive as text already; they never go through LlamaParse.
  website: undefined,
  other: GENERAL_INSTRUCTION,
};

export function parseInstructionFor(docType: DocType): string | undefined {
  return DOC_TYPE_INSTRUCTIONS[docType];
}

// Per-type comprehension guidance injected into the subagents' read_document result
// and the company briefing, so an analyst knows how to read each document.
export const DOC_TYPE_GUIDANCE: Record<DocType, string> = {
  pitch_deck:
    "Pitch deck. Treat every founder claim as a claim to verify, not a fact. Extract metrics exactly (ARR/MRR, growth, CAC, LTV, TAM/SAM/SOM, raise, valuation) and corroborate the important ones against other documents or the web.",
  cap_table:
    "Capitalization table. Identify every share class, the option pool, and each SAFE/note, plus fully-diluted shares and ownership %. Verify the fully-diluted percentages reconcile to 100%. Copy the exact figures into run_python for any math; never eyeball a percentage.",
  financials:
    "Financial statements or model. Locate revenue, COGS, gross margin, operating expense, net burn, runway, and the cash position, plus the forecast assumptions. Recompute key ratios (burn multiple, growth, margin) with run_python and flag any aggressive or unsupported assumptions.",
  legal:
    "Legal document. Identify the parties, the instrument, valuation cap/discount, pro-rata, board and control terms, liquidation preference, and any unusual clause. Quote the exact clause text for anything material; do not paraphrase legal terms.",
  customers:
    "Customer or revenue data. Assess concentration (top customer as a % of revenue), churn and retention, contract terms, and whether accounts are paying or unpaid pilots. Use run_python for any concentration or cohort math.",
  market_research:
    "Third-party market research. Note the source and its date and independence. Prefer it over founder claims for market sizing, but check it is current and genuinely independent.",
  product:
    "Product or technical document. Assess what is shipped versus roadmap, the architecture and its scalability, IP ownership, and third-party or model dependencies. Separate demonstrated capability from aspiration.",
  team: "Team document. Assess founder-market fit, prior track record, completeness of the founding team, and any key-person risk. Corroborate bios against public sources where it matters.",
  website:
    "A page crawled from the company's OWN website. This is self-published marketing material, the least objective source in diligence: treat every statement as a company claim, not established fact, and corroborate anything material against independent sources before relying on it. Still useful for product positioning, pricing, named customers, team, and the company's own framing.",
  other:
    "General due-diligence document. Read it for any material facts, figures, or risks relevant to your workstream and ground every claim in its exact content.",
};

export function guidanceFor(docType: DocType): string {
  return DOC_TYPE_GUIDANCE[docType];
}
