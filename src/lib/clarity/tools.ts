// Vercel AI SDK tools for the due-diligence subagents. Each `tool({ inputSchema,
// execute })` returns JSON-serializable data the model reads on the next turn.
// web_search / get_page_contents / find_competitors / run_python are stateless;
// read_document is scoped to a single investment's parsed documents (built per run).

import { tool } from "ai";
import { z } from "zod";
import { findCompetitors, getPageContents, webSearch } from "@/lib/inbound/search";
import { DOC_TYPE_LABELS, type DocType, guidanceFor } from "./documents/doc-types";
import type { TabularSheet, TabularStructured } from "./documents/tabular";
import { runPython } from "./e2b";

export const webSearchTool = tool({
  description:
    "Search the web for company, market, founder, or news signal. Returns ranked results " +
    "with title, url, and snippet. Bias with category (company / people / financial report / " +
    "research paper / news); set recencyDays for fresh news. Always cite the url of anything you use.",
  // Schema kept minimal: gpt-oss mis-generates extra params (e.g. top_n), which
  // Groq rejects. Just query + an optional category.
  inputSchema: z.object({
    query: z.string().describe("Focused search query"),
    category: z
      .enum(["company", "news", "financial report", "people", "research paper", "general"])
      .optional()
      .describe("Bias the search toward this kind of source"),
  }),
  execute: async ({ query, category }) => {
    const results = await webSearch(query, { category, depth: "deep", numResults: 6 });
    return results.slice(0, 6);
  },
});

export const getPageContentsTool = tool({
  description:
    "Fetch clean full-page text + query-relevant highlights for specific URLs (handles PDFs and " +
    "JS-rendered pages). Use after web_search to ground a claim in the actual source.",
  inputSchema: z.object({
    urls: z.array(z.string()).min(1).max(10).describe("The page URLs to read"),
    query: z.string().optional().describe("The claim / topic to focus highlights + summary on"),
  }),
  execute: async ({ urls, query }) => getPageContents(urls, query),
});

export const findCompetitorsTool = tool({
  description:
    "Given a company's homepage URL, return semantically similar companies (the competitive landscape).",
  inputSchema: z.object({
    companyUrl: z.string().describe("The company's homepage URL"),
  }),
  execute: async ({ companyUrl }) => findCompetitors(companyUrl, 8),
});

export const runPythonTool = tool({
  description:
    "Execute self-contained Python in a sandbox for quantitative analysis (valuation math, ratios, " +
    "cohort/retention tables, sensitivity). numpy, pandas, scipy, numpy_financial are available. " +
    "print() your result, ideally one json.dumps(...) line. Returns stdout, stderr, results, and any error. " +
    "Do all arithmetic here, never in your head.",
  inputSchema: z.object({
    code: z.string().describe("Self-contained Python; print() the result (ideally one JSON line)"),
  }),
  execute: async ({ code }) => runPython(code, { ensureNumpyFinancial: true }),
});

export interface DocEntry {
  filename: string | null;
  kind: string;
  docType: DocType;
  /** The AI-written one-line summary (read_document header + the picker index). */
  summary: string | null;
  markdown: string;
  /** Exact per-sheet cells for spreadsheet/CSV documents (read_table); null otherwise. */
  structured: TabularStructured | null;
  /** Original external URL when this doc was added by URL (link); cite this. Null otherwise. */
  url: string | null;
}

// Dense / high-precision document types get a larger read window so a full cap table
// or financial model is not clipped mid-table; prose gets a leaner window.
function readCapFor(docType: DocType): number {
  return docType === "cap_table" || docType === "financials" || docType === "legal"
    ? 60_000
    : 40_000;
}

// Read a single parsed data-room / research document by id, restricted to the
// investment's own documents (the closure map only holds in-scope docs).
export function makeReadDocumentTool(docs: Map<string, DocEntry>) {
  const index =
    [...docs.entries()]
      .map(
        ([id, d]) =>
          `- ${id} - ${d.filename ?? "untitled"} (${DOC_TYPE_LABELS[d.docType]})${
            d.url ? ` [link: ${d.url}]` : ""
          }${d.summary ? `: ${d.summary}` : ""}`,
      )
      .join("\n") || "(no documents uploaded)";
  return tool({
    description:
      "Read the parsed text of one of this investment's documents by id. Long documents are " +
      "returned in windows; pass `offset` to read the next part. An entry marked [link: URL] is a " +
      "web page, not an uploaded file: its text is a captured snapshot, so cite the URL (not a " +
      "filename) and use get_page_contents to re-fetch the live page when freshness matters; a page " +
      "from the company's own site is self-published, so treat it as a claim to corroborate. " +
      "Available documents:\n" +
      index,
    inputSchema: z.object({
      documentId: z.string().describe("One of the document ids listed in this tool's description"),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "Start reading from this character position (default 0). Use the returned nextOffset to continue a long document.",
        ),
    }),
    execute: async ({ documentId, offset }) => {
      const d = docs.get(documentId);
      if (!d) {
        return {
          error: `No document with id ${documentId}. Available ids: ${
            [...docs.keys()].join(", ") || "none"
          }`,
        };
      }
      const start = Math.max(0, Math.min(offset ?? 0, d.markdown.length));
      const cap = readCapFor(d.docType);
      const text = d.markdown.slice(start, start + cap);
      const end = start + text.length;
      const truncated = end < d.markdown.length;
      return {
        filename: d.filename,
        type: DOC_TYPE_LABELS[d.docType],
        // The source URL for a link, so the agent cites it (the memo renders it clickable).
        ...(d.url ? { url: d.url } : {}),
        // The AI gist, so the agent can orient before reading the full window.
        ...(d.summary ? { summary: d.summary } : {}),
        // How to read this specific kind of document (the analyst's "skill").
        guidance: guidanceFor(d.docType),
        text,
        totalChars: d.markdown.length,
        truncated,
        ...(truncated ? { nextOffset: end } : {}),
      };
    },
  });
}

// Shape a parsed sheet for a tool response, capping the rows returned to keep the
// subagent's context lean (the full sheet is available by naming it).
function shapeSheet(s: TabularSheet, cap: number) {
  return {
    name: s.name,
    ...(s.hidden ? { hidden: true } : {}),
    totalRows: s.n_rows,
    cols: s.n_cols,
    rows: s.rows.slice(0, cap),
    ...(s.rows.length > cap ? { rowsShown: cap, moreRows: true } : {}),
  };
}

// Read the EXACT cells of an uploaded spreadsheet (cap table, financial model, CSV).
// This is the precise complement to read_document for tabular data: numbers, percents,
// and dates are preserved literally so the agent can compute on them with run_python,
// instead of re-parsing a flattened prose table.
export function makeReadTableTool(docs: Map<string, DocEntry>) {
  const tabular = [...docs.entries()].filter(([, d]) => (d.structured?.sheets.length ?? 0) > 0);
  const index =
    tabular
      .map(
        ([id, d]) =>
          `- ${id} - ${d.filename ?? "untitled"} (${DOC_TYPE_LABELS[d.docType]}): sheets ${(
            d.structured as TabularStructured
          ).sheets
            .map((s) => `"${s.name}"${s.hidden ? " (hidden)" : ""}`)
            .join(", ")}`,
      )
      .join("\n") || "(no spreadsheets uploaded)";
  return tool({
    description:
      "Read the exact cell values of an uploaded SPREADSHEET (cap table, financial model, CSV) by id. " +
      "Returns each sheet as rows of cells with numbers, percentages, and dates preserved exactly. Use " +
      "this instead of read_document for spreadsheets, then do all math with run_python. Spreadsheets:\n" +
      index,
    inputSchema: z.object({
      documentId: z
        .string()
        .describe("One of the spreadsheet ids listed in this tool's description"),
      sheet: z
        .string()
        .optional()
        .describe("Optional: a single sheet name to read in full; omit to read every sheet"),
    }),
    execute: async ({ documentId, sheet }) => {
      const d = docs.get(documentId);
      if (!d) {
        return {
          error: `No document with id ${documentId}. Spreadsheet ids: ${
            tabular.map(([id]) => id).join(", ") || "none"
          }`,
        };
      }
      if (!d.structured?.sheets.length) {
        return {
          notice:
            "This document is not a parsed spreadsheet. Use read_document to read it as text.",
        };
      }
      const sheets = d.structured.sheets;
      const base = {
        filename: d.filename,
        type: DOC_TYPE_LABELS[d.docType],
        guidance: guidanceFor(d.docType),
      };
      if (sheet) {
        const one = sheets.find((s) => s.name.toLowerCase() === sheet.trim().toLowerCase());
        if (!one) {
          return {
            error: `No sheet named "${sheet}". Available: ${sheets.map((s) => s.name).join(", ")}`,
          };
        }
        return { ...base, sheets: [shapeSheet(one, 500)] };
      }
      return {
        ...base,
        sheets: sheets.map((s) => shapeSheet(s, 150)),
        hint: "Name a sheet to read it in full. Compute every number with run_python using these exact values; never eyeball a percentage or total.",
      };
    },
  });
}

// The full tool surface for a research subagent, scoped to one investment's docs.
export function buildSubagentTools(docs: Map<string, DocEntry>) {
  return {
    web_search: webSearchTool,
    get_page_contents: getPageContentsTool,
    find_competitors: findCompetitorsTool,
    run_python: runPythonTool,
    read_document: makeReadDocumentTool(docs),
    read_table: makeReadTableTool(docs),
  };
}
