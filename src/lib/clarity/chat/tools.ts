// Chat-only tools layered on the DD subagent tool surface. All three are
// closure-scoped to data loaded once per turn (no DB access inside a tool), and
// all keep schemas minimal: gpt-oss mis-generates extra params, which Groq
// rejects (see lib/clarity/tools.ts). Indexes live in the tool DESCRIPTIONS so
// the model knows what exists without a discovery call (the read_document pattern).

import { tool } from "ai";
import { z } from "zod";
import type { StoredReport } from "@/lib/clarity/dd/schemas";
import { DOC_TYPE_LABELS } from "@/lib/clarity/documents/doc-types";
import { buildSubagentTools, type DocEntry } from "@/lib/clarity/tools";
import type { ValuationView } from "@/lib/clarity/valuation/queries";

// ---------- search_documents: the retrieval funnel's "locate" step ----------

const SNIPPET_RADIUS = 120; // chars either side of a markdown hit
const MAX_DOCS = 10;
const MAX_MATCHES_PER_DOC = 5;

interface MarkdownHit {
  offset: number;
  snippet: string;
}
interface SheetHit {
  sheet: string;
  row: number;
  snippet: string;
}

// Split a query into terms: double-quoted phrases stay whole, everything else
// becomes individual words. Case-insensitive literal matching (no regex from the
// model — deterministic and injection-safe).
function queryTerms(query: string): string[] {
  const terms: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null = re.exec(query);
  while (m) {
    const term = (m[1] ?? m[2] ?? "").trim().toLowerCase();
    if (term.length >= 2) terms.push(term);
    m = re.exec(query);
  }
  return [...new Set(terms)];
}

function findInText(text: string, term: string, cap: number): number[] {
  const hay = text.toLowerCase();
  const offsets: number[] = [];
  let i = hay.indexOf(term);
  while (i !== -1 && offsets.length < cap) {
    offsets.push(i);
    i = hay.indexOf(term, i + term.length);
  }
  return offsets;
}

function snippetAt(text: string, offset: number, termLen: number): string {
  const start = Math.max(0, offset - SNIPPET_RADIUS);
  const end = Math.min(text.length, offset + termLen + SNIPPET_RADIUS);
  const raw = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "..." : ""}${raw}${end < text.length ? "..." : ""}`;
}

// Search one document; returns hits + how many distinct terms matched (for ranking).
function searchDoc(
  d: DocEntry,
  terms: string[],
): { markdownHits: MarkdownHit[]; sheetHits: SheetHit[]; distinctTerms: number; total: number } {
  const markdownHits: MarkdownHit[] = [];
  const sheetHits: SheetHit[] = [];
  let distinctTerms = 0;
  let total = 0;

  for (const term of terms) {
    let matched = false;
    const offsets = findInText(d.markdown, term, MAX_MATCHES_PER_DOC);
    if (offsets.length) {
      matched = true;
      total += offsets.length;
      for (const off of offsets) {
        if (markdownHits.length < MAX_MATCHES_PER_DOC) {
          markdownHits.push({ offset: off, snippet: snippetAt(d.markdown, off, term.length) });
        }
      }
    }
    for (const sheet of d.structured?.sheets ?? []) {
      for (let r = 0; r < sheet.rows.length; r++) {
        const rowText = sheet.rows[r].join(" | ");
        if (rowText.toLowerCase().includes(term)) {
          matched = true;
          total++;
          if (sheetHits.length < MAX_MATCHES_PER_DOC) {
            sheetHits.push({
              sheet: sheet.name,
              row: r,
              snippet: rowText.replace(/\s+/g, " ").slice(0, 280),
            });
          }
        }
      }
    }
    if (matched) distinctTerms++;
  }
  return { markdownHits, sheetHits, distinctTerms, total };
}

// Keyword search across every parsed document (markdown + exact sheet cells).
// Pure in-memory code over the turn's doc snapshot: the model cannot "find" a
// passage that does not exist, and each hit's offset feeds straight into
// read_document(documentId, offset) for the verify step.
export function makeSearchDocumentsTool(docs: Map<string, DocEntry>) {
  return tool({
    description:
      "Search across ALL of this investment's documents (parsed text AND spreadsheet cells) for " +
      "keywords. Returns each matching document with snippets: text hits carry a character `offset` " +
      "to pass to read_document, sheet hits name the sheet to pass to read_table. Use this FIRST to " +
      "locate where a fact lives, then read the actual passage to verify it.",
    inputSchema: z.object({
      query: z
        .string()
        .describe(
          'Search terms; wrap a phrase in double quotes for exact match, e.g. ARR "net revenue retention"',
        ),
    }),
    execute: async ({ query }) => {
      if (docs.size === 0) {
        return { query, results: [], notice: "No documents uploaded yet." };
      }
      const terms = queryTerms(query);
      if (terms.length === 0) {
        return { query, results: [], notice: "No usable search terms in the query." };
      }
      const scored = [...docs.entries()]
        .map(([id, d]) => ({ id, d, ...searchDoc(d, terms) }))
        .filter((r) => r.total > 0)
        .sort((a, b) => b.distinctTerms - a.distinctTerms || b.total - a.total)
        .slice(0, MAX_DOCS);
      if (scored.length === 0) {
        return {
          query,
          results: [],
          notice:
            "No matches in any document. The fact may be absent from the data room; say so rather than guessing, or try different terms.",
        };
      }
      return {
        query,
        results: scored.map((r) => ({
          documentId: r.id,
          filename: r.d.filename ?? "untitled",
          type: DOC_TYPE_LABELS[r.d.docType],
          totalMatches: r.total,
          textMatches: r.markdownHits,
          sheetMatches: r.sheetHits,
        })),
        hint: "Follow a text match with read_document(documentId, offset) to read around it; follow a sheet match with read_table(documentId, sheet).",
      };
    },
  });
}

// ---------- read_dd_report: the firm's prior diligence work ----------

const ANALYSIS_CAP = 60_000;

export interface DdAnalysisEntry {
  label: string;
  analysis: string;
}

export function makeReadDdReportTool(
  report: StoredReport | null,
  analyses: Map<string, DdAnalysisEntry>,
  finishedAt: string | null,
) {
  const index = report
    ? `Completed ${finishedAt ? finishedAt.slice(0, 10) : "(date unknown)"}, recommendation: ${
        report.recommendation
      }. Workstream analyses available: ${
        [...analyses.entries()].map(([key, a]) => `${key} (${a.label})`).join(", ") || "(none)"
      }.`
    : "(no due-diligence run has completed for this investment yet)";
  return tool({
    description:
      "Read the firm's latest completed due-diligence report for this investment. Call with no " +
      "arguments for the structured IC memo (recommendation, thesis, sections, risks, missing inputs); " +
      "pass a `workstream` key for that workstream's full analysis. " +
      `Status: ${index}`,
    inputSchema: z.object({
      workstream: z
        .string()
        .nullable()
        .optional()
        .describe(
          "A workstream key from this tool's description, to read its full analysis; omit for the structured report",
        ),
    }),
    execute: async ({ workstream }) => {
      if (!report) {
        return {
          notice:
            "No completed diligence run for this investment yet. Suggest running diligence from the Diligence tab.",
        };
      }
      const key = workstream?.trim().toLowerCase();
      if (key) {
        const a = analyses.get(key);
        if (!a) {
          return {
            error: `No workstream "${workstream}".`,
            available: [...analyses.keys()],
          };
        }
        const truncated = a.analysis.length > ANALYSIS_CAP;
        return {
          workstream: a.label,
          analysis: a.analysis.slice(0, ANALYSIS_CAP),
          ...(truncated ? { truncated: true } : {}),
        };
      }
      // verification is DD-internal review state, not a source for chat answers.
      const { verification: _verification, ...memo } = report;
      return { report: memo };
    },
  });
}

// ---------- read_valuations: saved valuation runs ----------

export function makeReadValuationsTool(valuations: ValuationView[]) {
  const index =
    valuations
      .map((v) => `${v.method}${v.stage ? ` (${v.stage})` : ""} saved ${v.createdAt.slice(0, 10)}`)
      .join("; ") || "(none saved)";
  return tool({
    description:
      "Read the valuations saved for this investment: each run's method, inputs, and outputs. " +
      `Saved: ${index}`,
    inputSchema: z.object({}),
    execute: async () => {
      if (valuations.length === 0) {
        return { notice: "No valuations saved yet. Suggest running one from the Valuation tab." };
      }
      return {
        valuations: valuations.map((v) => ({
          method: v.method,
          stage: v.stage,
          inputs: v.inputs,
          outputs: v.outputs,
          createdAt: v.createdAt,
        })),
      };
    },
  });
}

// The full tool surface for a chat investigator: the DD subagent tools (scoped to
// this investment's docs) plus the chat-only sources.
export function buildChatTools(deps: {
  docs: Map<string, DocEntry>;
  ddReport: StoredReport | null;
  ddAnalyses: Map<string, DdAnalysisEntry>;
  ddFinishedAt: string | null;
  valuations: ValuationView[];
}) {
  return {
    ...buildSubagentTools(deps.docs),
    search_documents: makeSearchDocumentsTool(deps.docs),
    read_dd_report: makeReadDdReportTool(deps.ddReport, deps.ddAnalyses, deps.ddFinishedAt),
    read_valuations: makeReadValuationsTool(deps.valuations),
  };
}
