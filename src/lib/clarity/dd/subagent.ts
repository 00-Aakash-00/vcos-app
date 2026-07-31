// One specialist subagent = a bounded tool-loop that gathers grounded evidence,
// then a separate generateObject call that emits validated, source-cited Findings.
// Two-phase because Groq strict json_schema is incompatible with tools in a single
// request (and it keeps "gather evidence" decoupled from "emit valid JSON").

import { generateObject, generateText, stepCountIs } from "ai";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDeep } from "@/lib/clarity/text";
import { buildSubagentTools, type DocEntry } from "@/lib/clarity/tools";
import { type Findings, FindingsSchema } from "./schemas";
import { subagentSystemPrompt, type Workstream } from "./workstreams";

const MAX_STEPS = 10;
const MAX_RESULT_CHARS = 2_000;

export interface WorkstreamRun {
  findings: Findings;
  /** The full deep analysis (Markdown) — the detailed body shown in the report. */
  analysis: string;
  tokens: number;
  toolLog: { tool: string; input: unknown }[];
}

// Loosely typed so it survives minor AI-SDK shape changes across versions.
type LooseStep = {
  text?: string;
  toolResults?: Array<{ toolName?: string; output?: unknown; result?: unknown }>;
};

// Turn the tool transcript into a compact, source-bearing evidence log for the
// synthesis call (the agent already saw the full content; this just preserves the
// claims + sources within a bounded size).
function digestSteps(steps: readonly unknown[]): string {
  const parts: string[] = [];
  for (const raw of steps) {
    const s = raw as LooseStep;
    if (s.text?.trim()) parts.push(`Note: ${s.text.trim().slice(0, 600)}`);
    for (const tr of s.toolResults ?? []) {
      const out = tr.output ?? tr.result;
      const rendered = typeof out === "string" ? out : JSON.stringify(out ?? null);
      parts.push(`[${tr.toolName}] -> ${rendered.slice(0, MAX_RESULT_CHARS)}`);
    }
  }
  return parts.join("\n\n");
}

export async function runWorkstream(opts: {
  workstream: Workstream;
  companyContext: string;
  docs: Map<string, DocEntry>;
}): Promise<WorkstreamRun> {
  const { workstream, companyContext, docs } = opts;
  const system = subagentSystemPrompt(workstream.focus);

  // Phase 1 — gather grounded evidence with the tool loop. This step is MECHANICAL
  // (deciding which searches/reads to run), so it uses LOW reasoning effort: at
  // medium/high, gpt-oss mis-generates tool calls and Groq 400s them, which only
  // adds slow retries with no analytical benefit. The deep reasoning happens in the
  // analysis pass below (high effort). withGroqRetry covers stray glitches; if it
  // still can't complete, we DEGRADE to documents + context rather than fail.
  let toolLog: { tool: string; input: unknown }[] = [];
  let digest = "";
  let analystNotes = "";
  let gatherTokens = 0;
  try {
    const gathered = await withGroqRetry(() =>
      generateText({
        model: ddModel,
        system,
        prompt: `INVESTMENT UNDER DILIGENCE\n${companyContext}\n\nYour workstream: ${workstream.label}. Investigate it thoroughly per your method. Read the documents, search and read sources, and compute any numbers with run_python. When you have enough to conclude, stop and give a brief summary.`,
        tools: buildSubagentTools(docs),
        stopWhen: stepCountIs(MAX_STEPS),
        temperature: 0.2,
        maxOutputTokens: 16_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    toolLog = gathered.steps.flatMap((s) =>
      s.toolCalls.map((c) => ({ tool: c.toolName, input: c.input })),
    );
    analystNotes = gathered.text;
    digest = digestSteps(gathered.steps) || gathered.text;
    gatherTokens = gathered.usage?.totalTokens ?? 0;
  } catch (e) {
    console.error(
      `[dd] ${workstream.label} gather failed after retries; degrading to docs+context:`,
      e instanceof Error ? e.message : e,
    );
    const docText = [...docs.values()]
      .map((d) => `### ${d.filename ?? "document"} (${d.kind})\n${d.markdown.slice(0, 8_000)}`)
      .join("\n\n");
    digest = docText || "(no documents available, and web research could not complete)";
    analystNotes =
      "Web research could not be completed for this workstream; base findings on the uploaded documents and company context, and record what is missing as open items.";
  }

  // Phase 2 — ANALYZE deeply at MAXIMUM reasoning (generateDeepText, high effort,
  // retried). Free text, so the tool/schema failure modes can't bite. This is the
  // detailed, well-formatted body that the report renders.
  try {
    return await analyzeAndStructure({
      workstream,
      system,
      companyContext,
      digest,
      analystNotes,
      gatherTokens,
      toolLog,
    });
  } catch (e) {
    // Preserve the evidence trail for the post-mortem: the step row can still
    // store which tools ran before the failure.
    const err = e instanceof Error ? e : new Error(String(e));
    (err as Error & { toolLog?: typeof toolLog }).toolLog = toolLog;
    throw err;
  }
}

async function analyzeAndStructure(opts: {
  workstream: Workstream;
  system: string;
  companyContext: string;
  digest: string;
  analystNotes: string;
  gatherTokens: number;
  toolLog: { tool: string; input: unknown }[];
}): Promise<WorkstreamRun> {
  const { workstream, system, companyContext, digest, analystNotes, gatherTokens, toolLog } = opts;
  const analysis = await generateDeepText({
    system,
    prompt: `${companyContext}\n\nEVIDENCE GATHERED (with sources):\n${digest}\n\nYOUR FIELD NOTES:\n${analystNotes}\n\nWrite a thorough, rigorous, in-depth ${workstream.label} due-diligence analysis for the investment committee. Requirements:
- You are WRITING this analysis, not reviewing one. There is no pre-existing "${workstream.label}" document to review: the evidence above is everything that was retrieved for you (this pass has no tools), and the ids in the briefing are internal document handles. Never say a document was not provided or supplied as the reason you could not analyze.
- Be exhaustive and specific: work through the evidence point by point with concrete numbers, dates, and named entities.
- Ground every material claim in its source inline, e.g. "(source: techcrunch.com)" or "(source: the deck)".
- Use the actual URL/domain or uploaded-document filename as the source. Never cite internal tool names, result ids, or opaque refs as sources.
- Treat search-result snippets and uninspectable sources as weak context only. Do not state market-size, TAM/SAM/SOM, growth-rate, revenue, customer, or financing claims unless they appear in a named source with quoted support.
- Quantify wherever the data allows and show the math for any ratio or estimate.
- Surface every weakness and red flag, not only the strengths.
- Call out each material fact that only the company can supply (financials, cohort tables, cap table) as an explicit open item.
- Format as clean Markdown: use \\#\\# subsection headings, bullet lists, and **bold** for key figures and conclusions; use a Markdown table where it aids clarity.
- Do not fabricate; if something is unknown, say so plainly. Do not use em dashes.`,
    maxOutputTokens: 32_000,
  });
  // Fall back to the analyst's own field notes (real prose) when the deep pass comes
  // back empty, NEVER the raw evidence digest: the digest is the internal tool
  // transcript ("[read_document] -> {...}") and must never surface in the report.
  const analysisText =
    analysis.text?.trim() ||
    analystNotes.trim() ||
    "A detailed analysis could not be generated for this workstream. See the key findings below.";

  // Phase 3 — STRUCTURE the analysis into validated findings. Pure JSON formatting
  // of already-reasoned text (no analytical value), so LOW effort keeps gpt-oss from
  // leaking a commentary tool call into the schema. If it still can't emit valid
  // JSON, fall back to a minimal structure so the workstream never hard-fails (the
  // deep analysis is kept regardless).
  let findings: Findings;
  let structTokens = 0;
  try {
    const r = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: FindingsSchema,
        schemaName: "workstream_findings",
        prompt: `Convert this ${workstream.label} due-diligence analysis into the structured findings object. Preserve the analyst's conclusions and sources exactly: every claim must carry the source named in the analysis plus the quote or data point that supports it, and every company-only gap must go into openItems. Do not add new facts. If a material claim lacks an inspectable source and evidence passage, omit it from claims and capture the gap in openItems or redFlags.\n\nANALYSIS:\n${analysisText}`,
        maxOutputTokens: 16_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    findings = r.object;
    structTokens = r.usage?.totalTokens ?? 0;
  } catch (e) {
    console.error(
      `[dd] ${workstream.label} structuring failed; using analysis fallback:`,
      e instanceof Error ? e.message : e,
    );
    findings = {
      summary: analysisText.split("\n\n")[0]?.slice(0, 600) ?? analysisText.slice(0, 600),
      assessment: "unknown",
      claims: [],
      redFlags: [],
      openItems: [],
    };
  }

  return {
    findings: cleanDeep(findings),
    analysis: cleanDeep(analysisText),
    tokens: gatherTokens + analysis.tokens + structTokens,
    toolLog,
  };
}
