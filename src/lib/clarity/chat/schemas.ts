// Contracts for the Clarity chat engine. The planner emits a ChatPlan (the
// autonomy slider: it sizes each turn); everything else here is the shape of the
// live state persisted on the assistant message row (activity feed, citations,
// stored plan) and the view types the UI polls. No optional fields in the zod
// schema: Groq strict json_schema requires every property present, so sentinels
// (empty arrays) stand in for absence — same convention as dd/schemas.ts.

import { z } from "zod";

export const ChatInvestigationSchema = z.object({
  title: z
    .string()
    .describe("Short label shown to the investor, e.g. 'Burn and runway from the model'"),
  question: z.string().describe("The single focused sub-question this investigation answers"),
  method: z
    .string()
    .describe(
      "How to investigate: which documents/tools to use and what to compute with run_python",
    ),
});
export type ChatInvestigation = z.infer<typeof ChatInvestigationSchema>;

// `rationale` is deliberately FIRST: it gives the low-effort planner in-schema
// tokens to think before committing to a mode (Karpathy: models need tokens to think).
export const ChatPlanSchema = z.object({
  rationale: z.string().describe("One or two sentences on how you sized this question"),
  mode: z.enum(["conversational", "quick_lookup", "deep_dive"]),
  investigations: z
    .array(ChatInvestigationSchema)
    .describe(
      "Empty for conversational. Exactly 1 for quick_lookup. 2-6 independent, parallel-safe investigations for deep_dive.",
    ),
});
export type ChatPlan = z.infer<typeof ChatPlanSchema>;

// The plan as stored on the message row: planner output plus per-investigation
// status the worker maintains for the live checklist UI.
export type InvestigationStatus = "pending" | "running" | "done" | "failed";
export interface StoredPlan extends ChatPlan {
  investigations: (ChatInvestigation & { status: InvestigationStatus })[];
}

// One entry in the live activity feed (jsonb array on the assistant message row).
export interface ActivityEvent {
  at: string; // ISO timestamp
  kind: "planning" | "plan_ready" | "investigating" | "tool" | "synthesizing" | "done" | "error";
  label: string;
  /** Investigation title, for events scoped to one investigation. */
  investigation?: string;
  tool?: string;
}

// A source chip under an answer, derived in code from the tool log (unfakeable).
export interface ChatCitation {
  kind: "document" | "web" | "dd_report" | "valuation" | "computation";
  label: string; // filename / hostname / "Diligence report" / "Python computation"
  ref: string | null; // documentId / URL / workstream key / null
}

// ---------- view types the UI polls (read layer) ----------

export type ChatTurnStatus = "queued" | "running" | "succeeded" | "failed";

export interface ChatThreadSummary {
  id: string;
  title: string | null;
  lastMessageAt: string;
  createdAt: string;
}

export interface ChatMessageView {
  id: string;
  role: "user" | "assistant";
  status: ChatTurnStatus;
  content: string | null;
  citations: ChatCitation[];
  createdAt: string;
}

// The in-flight (or just-failed) assistant turn, with its live plan + activity.
export interface ChatActiveTurnView {
  id: string;
  status: ChatTurnStatus;
  /** The user question that triggered this turn (for retry). */
  question: string;
  plan: StoredPlan | null;
  activity: ActivityEvent[];
  error: string | null;
  startedAt: string | null;
  createdAt: string;
}

export interface ChatThreadDetail {
  thread: ChatThreadSummary;
  messages: ChatMessageView[];
  activeTurn: ChatActiveTurnView | null;
}
