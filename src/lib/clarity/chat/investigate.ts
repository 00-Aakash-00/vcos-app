// One chat investigation = a bounded tool-loop that gathers grounded evidence
// (low reasoning effort: gpt-oss mis-generates tool calls at high effort), plus,
// for deep dives, a separate high-effort analysis pass. No structured-output
// phase: the synthesis step consumes markdown, so Findings JSON buys nothing in
// chat. Mirrors dd/subagent.ts's proven mechanics, tuned for chat.

import { generateText, stepCountIs } from "ai";
import { ddModel, generateDeepText, groqOptions, isRetryableGroqError } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import type { DocEntry } from "@/lib/clarity/tools";
import type { ChatTurnContext } from "./context";
import { promptHead } from "./context";
import { INVESTIGATOR_SYSTEM, investigationTask } from "./prompts";
import type { ActivityEvent, ChatInvestigation } from "./schemas";
import { buildChatTools } from "./tools";

// Generous vs DD's 10 steps / 2K-char digests: a chat turn runs at most 6
// investigations (vs 10 workstreams), and chat answers quote specific passages,
// so richer evidence is affordable. Quality over cost.
const MAX_STEPS_DEEP = 14;
const MAX_STEPS_QUICK = 12;
const MAX_RESULT_CHARS = 4_000;
// One temperature per retry attempt. A glitched tool call at near-deterministic
// temperature tends to replay identically on retry (observed: 8 identical retry
// cycles); escalating temperature gives each attempt genuinely fresh sampling.
const ATTEMPT_TEMPS = [0.2, 0.45, 0.7, 0.9];
// Keep any single analysis from swamping the synthesis prompt (131K window).
const ANALYSIS_TAIL_CAP = 60_000;

export interface InvestigationResult {
  title: string;
  /** Compacted tool transcript: the source-bearing evidence log for synthesis. */
  digest: string;
  /** The investigator's own closing notes (real prose). */
  fieldNotes: string;
  /** deep_dive only: the grounded markdown analysis ("" for quick_lookup). */
  analysis: string;
  toolLog: { tool: string; input: unknown }[];
  tokens: number;
  failed: boolean;
}

// Loosely typed so it survives minor AI-SDK shape changes across versions
// (same defensive pattern as dd/subagent.ts).
type LooseStep = {
  text?: string;
  toolCalls?: Array<{ toolName?: string; input?: unknown }>;
  toolResults?: Array<{ toolName?: string; output?: unknown; result?: unknown }>;
};

// Turn the tool transcript into a compact, source-bearing evidence log for the
// synthesis call. Local copy of dd/subagent.ts digestSteps with a chat-sized cap
// (the DD one is module-private; a different cap there would change DD behavior).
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

// A human-readable label for the live activity feed ("Reading Financial
// Model.xlsx", "Computing with Python"). Best-effort; falls back to the tool name.
export function activityLabel(
  toolName: string,
  input: unknown,
  docs: Map<string, DocEntry>,
): string {
  const arg = (input ?? {}) as Record<string, unknown>;
  const docName = (id: unknown): string =>
    (typeof id === "string" && docs.get(id)?.filename) || "a document";
  switch (toolName) {
    case "search_documents":
      return `Searching the data room for "${String(arg.query ?? "").slice(0, 60)}"`;
    case "read_document":
      return `Reading ${docName(arg.documentId)}`;
    case "read_table":
      return `Reading the cells of ${docName(arg.documentId)}${arg.sheet ? `, sheet "${arg.sheet}"` : ""}`;
    case "run_python":
      return "Computing with Python";
    case "web_search":
      return `Searching the web for "${String(arg.query ?? "").slice(0, 60)}"`;
    case "get_page_contents": {
      const urls = Array.isArray(arg.urls) ? arg.urls : [];
      try {
        return urls.length ? `Reading ${new URL(String(urls[0])).hostname}` : "Reading web pages";
      } catch {
        return "Reading web pages";
      }
    }
    case "find_competitors":
      return "Mapping the competitive landscape";
    case "read_dd_report":
      return arg.workstream
        ? `Reading the diligence report (${arg.workstream})`
        : "Reading the diligence report";
    case "read_valuations":
      return "Reading saved valuations";
    default:
      return toolName;
  }
}

export async function runInvestigation(opts: {
  investigation: ChatInvestigation;
  ctx: ChatTurnContext;
  /** deep_dive turns get the extra high-effort analysis pass. */
  deep: boolean;
  onEvent: (e: Omit<ActivityEvent, "at">) => void;
}): Promise<InvestigationResult> {
  const { investigation, ctx, deep, onEvent } = opts;
  const head = promptHead(ctx);

  // Phase 1 — gather grounded evidence with the tool loop (low effort, the
  // reliable path). Retries run our own loop with ESCALATING temperature, not
  // withGroqRetry: replaying an identical near-deterministic request re-samples
  // the same glitched tool call, while fresh sampling clears it. Degrades to
  // documents + context rather than failing.
  let toolLog: { tool: string; input: unknown }[] = [];
  let digest = "";
  let fieldNotes = "";
  let tokens = 0;
  let failed = false;
  let lastErr: unknown;
  for (let attempt = 0; attempt < ATTEMPT_TEMPS.length; attempt++) {
    try {
      const gathered = await generateText({
        model: ddModel,
        system: INVESTIGATOR_SYSTEM,
        prompt: `${head}\n\nTHE INVESTOR'S QUESTION (for context): ${ctx.question}\n\n${investigationTask(investigation)}`,
        tools: buildChatTools({
          docs: ctx.docs,
          ddReport: ctx.ddReport,
          ddAnalyses: ctx.ddAnalyses,
          ddFinishedAt: ctx.ddFinishedAt,
          valuations: ctx.valuations,
        }),
        stopWhen: stepCountIs(deep ? MAX_STEPS_DEEP : MAX_STEPS_QUICK),
        temperature: ATTEMPT_TEMPS[attempt],
        maxOutputTokens: 16_000,
        maxRetries: 0, // this loop is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
        onStepFinish: (step) => {
          for (const call of (step as LooseStep).toolCalls ?? []) {
            if (!call.toolName) continue;
            onEvent({
              kind: "tool",
              label: activityLabel(call.toolName, call.input, ctx.docs),
              investigation: investigation.title,
              tool: call.toolName,
            });
          }
        },
      });
      toolLog = gathered.steps.flatMap((s) =>
        s.toolCalls.map((c) => ({ tool: c.toolName, input: c.input })),
      );
      // Sanitize at the source: in quick_lookup turns these notes flow straight
      // into the synthesis prompt, and raw tool-loop text can carry harmony
      // tokens / leaked tool-call JSON that would steer or surface downstream.
      fieldNotes = sanitizeModelText(cleanDashes(gathered.text));
      digest = digestSteps(gathered.steps) || fieldNotes;
      tokens = gathered.usage?.totalTokens ?? 0;
      lastErr = undefined;
      break;
    } catch (e) {
      lastErr = e;
      if (attempt < ATTEMPT_TEMPS.length - 1 && isRetryableGroqError(e)) {
        await new Promise((r) => setTimeout(r, Math.min(700 * 2 ** attempt, 8_000)));
        continue;
      }
      break;
    }
  }
  if (lastErr !== undefined) {
    console.error(
      `[chat] investigation "${investigation.title}" gather failed after retries; degrading to docs:`,
      lastErr instanceof Error ? lastErr.message : lastErr,
    );
    failed = true;
    const docText = [...ctx.docs.values()]
      .map((d) => `### ${d.filename ?? "document"} (${d.kind})\n${d.markdown.slice(0, 8_000)}`)
      .join("\n\n");
    digest =
      docText ||
      "(no documents available, and the research tools could not complete for this sub-question)";
    // No fieldNotes on the degrade path: instruction-shaped filler here has been
    // observed echoed verbatim into the final answer.
    fieldNotes = "";
  }

  // Phase 2 — deep_dive only: analyze at HIGH reasoning effort (free text, so
  // the tool-call failure modes can't bite). quick_lookup skips it: with one
  // investigation, synthesis reads the digest directly at equal quality.
  let analysis = "";
  if (deep) {
    const r = await generateDeepText({
      system: INVESTIGATOR_SYSTEM,
      prompt: `${head}\n\n${investigationTask(investigation)}\n\nEVIDENCE GATHERED (with sources):\n${digest}\n\nYOUR FIELD NOTES:\n${fieldNotes}\n\nWrite a thorough, grounded analysis answering the sub-question. Work through the evidence point by point with concrete numbers, dates, and named entities; show the working for every computed figure; ground every material claim in its source inline, e.g. "(source: the deck)"; call out plainly anything the data room does not establish. Format as clean Markdown. Do not fabricate. Do not use em dashes.`,
      maxOutputTokens: 16_000,
    });
    analysis = r.text.slice(0, ANALYSIS_TAIL_CAP);
    tokens += r.tokens;
  }

  return { title: investigation.title, digest, fieldNotes, analysis, toolLog, tokens, failed };
}
