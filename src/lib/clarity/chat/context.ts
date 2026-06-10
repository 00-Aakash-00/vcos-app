// Per-turn working memory for the chat engine (Karpathy: context engineering —
// load the right things, in a cache-friendly order). Everything a turn needs is
// loaded ONCE here, as the service role, and shared by the planner, every
// investigator, and the synthesis pass. promptHead() keeps the shared prefix
// byte-identical so Groq's automatic prefix caching pays for the parallel
// investigator fan-out (the planner/synthesis calls have their own system
// prompts, so each caches independently across turns instead).

import { loadCompanyContext, type RunProfile } from "@/lib/clarity/dd/context";
import type { StoredReport } from "@/lib/clarity/dd/schemas";
import type { DocEntry } from "@/lib/clarity/tools";
import type { ValuationView } from "@/lib/clarity/valuation/queries";
import { createServiceClient } from "@/lib/supabase/service";
import type { DdAnalysisEntry } from "./tools";

// History compaction budget (~8K tokens at chars/4). Recent turns carry the live
// referents; older turns shrink to their heads. Deterministic — no LLM call.
const HISTORY_BUDGET_CHARS = 32_000;
const RECENT_MESSAGES_FULL = 6;
const RECENT_ASSISTANT_CAP = 6_000;
const OLD_ASSISTANT_CAP = 500;

export interface ChatTurnContext {
  threadId: string;
  companyProfileId: string;
  assistantMessageId: string;
  /** The user message that triggered this turn. */
  question: string;
  profile: RunProfile;
  docs: Map<string, DocEntry>;
  companyContext: string;
  ddReport: StoredReport | null;
  ddAnalyses: Map<string, DdAnalysisEntry>;
  ddFinishedAt: string | null;
  valuations: ValuationView[];
  /** Compact one-screen digests for the prompts (full data via the tools). */
  ddDigest: string;
  valuationDigest: string;
  /** Compacted prior conversation (excludes the triggering question). */
  history: string;
}

interface HistoryMessage {
  role: string;
  content: string | null;
  status: string;
}

// Compact the prior conversation into a bounded transcript. Newest messages stay
// verbatim (capped), older assistant answers shrink to their opening, and the
// oldest entries drop behind an explicit marker so the model never silently
// believes it saw the whole conversation.
export function compactHistory(messages: HistoryMessage[]): string {
  const usable = messages.filter(
    (m) => (m.content ?? "").trim() && (m.role === "user" || m.status === "succeeded"),
  );
  if (usable.length === 0) return "";

  const entries: string[] = [];
  let used = 0;
  let omitted = false;
  for (let i = usable.length - 1; i >= 0; i--) {
    const m = usable[i];
    const recent = usable.length - 1 - i < RECENT_MESSAGES_FULL;
    const cap =
      m.role === "user"
        ? Number.POSITIVE_INFINITY
        : recent
          ? RECENT_ASSISTANT_CAP
          : OLD_ASSISTANT_CAP;
    let text = (m.content ?? "").trim();
    if (text.length > cap) {
      text = `${text.slice(0, cap)}\n[earlier part of this answer truncated]`;
    }
    const entry = `${m.role === "user" ? "INVESTOR" : "ASSISTANT"}: ${text}`;
    if (used + entry.length > HISTORY_BUDGET_CHARS) {
      omitted = true;
      break;
    }
    entries.unshift(entry);
    used += entry.length;
  }
  if (omitted) entries.unshift("[older messages omitted]");
  return entries.join("\n\n");
}

function buildDdDigest(report: StoredReport | null, finishedAt: string | null): string {
  if (!report) return "Latest diligence report: none (no completed run yet).";
  const sections = report.sections.map((s) => s.heading).join(", ") || "(none)";
  return [
    `Latest diligence report (completed ${finishedAt ? finishedAt.slice(0, 10) : "date unknown"}):`,
    `  Recommendation: ${report.recommendation}`,
    `  Thesis: ${report.thesis.slice(0, 400)}`,
    `  Sections: ${sections}`,
    `  Risks flagged: ${report.risks.length}; facts still needed from the company: ${report.missingInputs.length}`,
    "  Full report and per-workstream analyses available via the read_dd_report tool.",
  ].join("\n");
}

function buildValuationDigest(rows: ValuationView[]): string {
  if (rows.length === 0) return "Saved valuations: none.";
  const lines = rows.slice(0, 8).map((v) => {
    const headline = Object.entries(v.outputs)
      .slice(0, 3)
      .map(([k, val]) => `${k}: ${typeof val === "object" ? "..." : String(val).slice(0, 40)}`)
      .join(", ");
    return `  - ${v.method}${v.stage ? ` (${v.stage})` : ""}, ${v.createdAt.slice(0, 10)}: ${
      headline || "(see read_valuations)"
    }`;
  });
  return `Saved valuations (full inputs/outputs via the read_valuations tool):\n${lines.join("\n")}`;
}

export async function loadChatTurnContext(
  assistantMessageId: string,
): Promise<ChatTurnContext | null> {
  const svc = createServiceClient();

  const { data: msg } = await svc
    .from("clarity_chat_messages")
    .select("id, thread_id, role, created_at")
    .eq("id", assistantMessageId)
    .maybeSingle();
  if (msg?.role !== "assistant") return null;

  const { data: thread } = await svc
    .from("clarity_chat_threads")
    .select("id, company_profile_id")
    .eq("id", msg.thread_id)
    .maybeSingle();
  if (!thread) return null;

  // The conversation, oldest first; the triggering question is the latest user
  // message BEFORE this assistant row.
  const { data: messages } = await svc
    .from("clarity_chat_messages")
    .select("id, role, status, content, created_at")
    .eq("thread_id", thread.id)
    .lt("created_at", msg.created_at)
    .order("created_at", { ascending: true });
  const prior = messages ?? [];
  const lastUser = [...prior].reverse().find((m) => m.role === "user");
  const question = (lastUser?.content ?? "").trim();
  if (!question) return null;
  const history = compactHistory(prior.filter((m) => m.id !== lastUser?.id));

  // Stale wiki beats no wiki for chat (it rebuilds on every upload), and the doc
  // index honestly notes documents still mid-parse.
  const core = await loadCompanyContext(thread.company_profile_id, null, {
    staleWiki: true,
    noteParsing: true,
  });
  if (!core) return null;

  // The firm's prior work: latest succeeded DD run + per-workstream analyses.
  const { data: run } = await svc
    .from("dd_runs")
    .select("id, report, finished_at")
    .eq("company_profile_id", thread.company_profile_id)
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const ddReport = (run?.report as unknown as StoredReport | null) ?? null;
  const ddFinishedAt = run?.finished_at ?? null;
  const ddAnalyses = new Map<string, DdAnalysisEntry>();
  if (run?.id) {
    const { data: steps } = await svc
      .from("dd_run_steps")
      .select("workstream, title, analysis")
      .eq("run_id", run.id)
      .eq("status", "succeeded");
    for (const s of steps ?? []) {
      if (s.analysis?.trim()) {
        ddAnalyses.set(s.workstream.toLowerCase(), {
          label: s.title ?? s.workstream,
          analysis: s.analysis,
        });
      }
    }
  }

  const { data: valRows } = await svc
    .from("valuations")
    .select("id, method, stage, inputs, outputs, created_at")
    .eq("company_profile_id", thread.company_profile_id)
    .order("created_at", { ascending: false })
    .limit(20);
  const valuations: ValuationView[] = (valRows ?? []).map((v) => ({
    id: v.id,
    method: v.method,
    stage: v.stage,
    inputs: (v.inputs ?? {}) as Record<string, unknown>,
    outputs: (v.outputs ?? {}) as Record<string, unknown>,
    createdAt: v.created_at,
  }));

  return {
    threadId: thread.id,
    companyProfileId: thread.company_profile_id,
    assistantMessageId,
    question,
    profile: core.profile,
    docs: core.docs,
    companyContext: core.companyContext,
    ddReport,
    ddAnalyses,
    ddFinishedAt,
    valuations,
    ddDigest: buildDdDigest(ddReport, ddFinishedAt),
    valuationDigest: buildValuationDigest(valuations),
    history,
  };
}

// The shared, cache-aligned prompt head every model call in a turn starts from.
export function promptHead(ctx: ChatTurnContext): string {
  return [
    `INVESTMENT UNDER DILIGENCE\n${ctx.companyContext}`,
    ctx.ddDigest,
    ctx.valuationDigest,
    ctx.history
      ? `CONVERSATION SO FAR\n${ctx.history}`
      : "CONVERSATION SO FAR\n(this is the first question in the thread)",
  ].join("\n\n");
}
