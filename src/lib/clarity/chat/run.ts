// The chat-turn worker (Karpathy: keep the model on a leash; control flow is
// code). A turn is a short-lived, RESTARTABLE job persisted on its assistant
// message row: plan -> parallel investigations -> synthesis, with the live
// activity feed written as it runs. Restart-from-scratch beats resumability
// here: a turn is minutes, its sub-results have no standalone value, and a
// stateless worker is the simpler, more robust recovery story (unlike DD runs,
// whose per-workstream steps resume independently).

import type { SupabaseClient } from "@supabase/supabase-js";
import pLimit from "p-limit";
import { cleanDeep } from "@/lib/clarity/text";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { type ChatTurnContext, loadChatTurnContext } from "./context";
import { type InvestigationResult, runInvestigation } from "./investigate";
import { planTurn } from "./planner";
import type {
  ActivityEvent,
  ChatCitation,
  ChatPlan,
  InvestigationStatus,
  StoredPlan,
} from "./schemas";
import { synthesizeAnswer } from "./synthesize";

// Parallel investigations per turn. DD uses 5 for 10 workstreams on the same
// Groq key; 4 keeps headroom for a chat turn overlapping a live DD run.
const CONCURRENCY = 4;

// updated_at is a live heartbeat (every activity write bumps it via the
// set_updated_at trigger): a 'running' turn whose heartbeat is older than this
// is orphaned and gets restarted by the cron sweep.
const STUCK_AFTER_MS = 5 * 60 * 1000;

type Svc = SupabaseClient<Database>;

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// Deterministic thread title: the first question's head, word-boundary trimmed.
// No LLM call: instant, and the thread is never left untitled.
export function titleFromQuestion(question: string): string {
  const flat = question
    .replace(/[#*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= 80) return flat;
  const cut = flat.slice(0, 80);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 40 ? lastSpace : 80)}...`;
}

// Source chips derived in code from what the tools ACTUALLY did (unfakeable,
// complementing the model's inline "(source: ...)" mentions).
export function citationsFromToolLogs(
  results: InvestigationResult[],
  ctx: ChatTurnContext,
): ChatCitation[] {
  const seen = new Set<string>();
  const citations: ChatCitation[] = [];
  const add = (c: ChatCitation) => {
    const key = `${c.kind}:${c.ref ?? c.label}`;
    if (!seen.has(key)) {
      seen.add(key);
      citations.push(c);
    }
  };

  let pythonRuns = 0;
  for (const r of results) {
    for (const { tool, input } of r.toolLog) {
      const arg = (input ?? {}) as Record<string, unknown>;
      if (tool === "read_document" || tool === "read_table") {
        const id = typeof arg.documentId === "string" ? arg.documentId : null;
        const doc = id ? ctx.docs.get(id) : undefined;
        if (doc) add({ kind: "document", label: doc.filename ?? "untitled", ref: id });
      } else if (tool === "get_page_contents") {
        for (const u of Array.isArray(arg.urls) ? arg.urls : []) {
          try {
            const url = new URL(String(u));
            add({ kind: "web", label: url.hostname, ref: url.toString() });
          } catch {
            // skip malformed URLs
          }
        }
      } else if (tool === "read_dd_report") {
        add({
          kind: "dd_report",
          label: "Diligence report",
          ref: typeof arg.workstream === "string" ? arg.workstream : null,
        });
      } else if (tool === "read_valuations") {
        add({ kind: "valuation", label: "Saved valuations", ref: null });
      } else if (tool === "run_python") {
        pythonRuns++;
      }
    }
  }
  if (pythonRuns > 0) {
    add({
      kind: "computation",
      label: `Python computation (${pythonRuns} run${pythonRuns === 1 ? "" : "s"})`,
      ref: null,
    });
  }
  return citations;
}

// Process one assistant turn end to end. Idempotent: safe for the cron to
// re-invoke; a live worker is detected via the heartbeat and left alone.
export async function processChatTurn(assistantMessageId: string): Promise<void> {
  const svc = createServiceClient();
  const staleBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  // Atomic claim (restart-from-scratch semantics: live state is reset). One
  // conditional UPDATE flips a queued turn, or an orphaned running one whose
  // heartbeat went stale, to running. Zero rows back means the turn is already
  // finished or another worker holds a live heartbeat: either way, not ours.
  // This closes the after()-vs-cron race a read-then-claim would leave open.
  const { data: claimed, error: claimError } = await svc
    .from("clarity_chat_messages")
    .update({
      status: "running",
      started_at: new Date().toISOString(),
      finished_at: null,
      error: null,
      content: null,
      plan: null,
      activity: [] as unknown as Json,
    })
    .eq("id", assistantMessageId)
    .eq("role", "assistant")
    .or(`status.eq.queued,and(status.eq.running,updated_at.lt."${staleBefore}")`)
    .select("id");
  // A failed claim must be loud: it is otherwise indistinguishable from the
  // normal "another worker holds this turn" no-row case, and the cron retries.
  if (claimError) {
    console.error("[chat] turn claim failed:", assistantMessageId, claimError.message);
    return;
  }
  if (!claimed?.length) return;

  const activity: ActivityEvent[] = [];
  let storedPlan: StoredPlan | null = null;

  // Activity/plan writes are best-effort and serialized through a promise chain
  // (a dropped event degrades the live feed, never the turn). Memory is the
  // source of truth; every write persists the full arrays.
  let chain: Promise<unknown> = Promise.resolve();
  const persistLive = () => {
    const snapshot = {
      activity: activity.slice() as unknown as Json,
      ...(storedPlan ? { plan: storedPlan as unknown as Json } : {}),
    };
    chain = chain
      .then(async () => {
        // Supabase reports failures as { error }, not a rejection: surface it.
        const { error } = await svc
          .from("clarity_chat_messages")
          .update(snapshot)
          .eq("id", assistantMessageId);
        if (error) console.error("[chat] live update failed:", error.message);
      })
      .catch((e) => console.error("[chat] live update failed:", errMsg(e)));
  };
  const pushActivity = (e: Omit<ActivityEvent, "at">) => {
    activity.push({ ...e, at: new Date().toISOString() });
    persistLive();
  };
  const setInvestigationStatus = (title: string, status: InvestigationStatus) => {
    if (!storedPlan) return;
    const inv = storedPlan.investigations.find((i) => i.title === title);
    if (inv) inv.status = status;
    persistLive();
  };
  // Let queued live writes settle first so a stale activity snapshot can never
  // land after (and clobber) the failure write. chain swallows its own errors.
  const fail = async (error: string) => {
    await chain;
    await failTurn(svc, assistantMessageId, activity, error);
  };

  try {
    pushActivity({ kind: "planning", label: "Sizing the question" });

    const ctx = await loadChatTurnContext(assistantMessageId);
    if (!ctx) {
      await fail("Investment or thread not found.");
      return;
    }

    const plan: ChatPlan = await planTurn(ctx);
    storedPlan = {
      ...plan,
      investigations: plan.investigations.map((i) => ({ ...i, status: "pending" as const })),
    };
    pushActivity({
      kind: "plan_ready",
      label:
        plan.mode === "conversational"
          ? "No research needed"
          : plan.mode === "quick_lookup"
            ? "Direct lookup"
            : `${plan.investigations.length} parallel investigations`,
    });

    // Investigations (none for conversational turns).
    let results: InvestigationResult[] = [];
    if (plan.investigations.length > 0) {
      const deep = plan.mode === "deep_dive";
      const limit = pLimit(CONCURRENCY);
      results = await Promise.all(
        plan.investigations.map((investigation) =>
          limit(async () => {
            setInvestigationStatus(investigation.title, "running");
            pushActivity({
              kind: "investigating",
              label: investigation.title,
              investigation: investigation.title,
            });
            const r = await runInvestigation({
              investigation,
              ctx,
              deep,
              onEvent: pushActivity,
            });
            setInvestigationStatus(investigation.title, r.failed ? "failed" : "done");
            return r;
          }),
        ),
      );
      // Every investigation degrading at once means there is nothing grounded
      // to synthesize from; fail honestly rather than answer from thin air.
      if (results.every((r) => r.failed)) {
        await fail("Research could not be completed. Try again in a moment.");
        return;
      }
    }

    pushActivity({ kind: "synthesizing", label: "Writing the answer" });
    const { markdown, tokens } = await synthesizeAnswer({ ctx, plan, results });
    if (!markdown) {
      await fail("The model returned no answer after retries. Try again.");
      return;
    }

    const citations = citationsFromToolLogs(results, ctx);
    const toolLog = results.flatMap((r) =>
      r.toolLog.map((t) => ({ investigation: r.title, ...t })),
    );
    const totalTokens = results.reduce((sum, r) => sum + r.tokens, 0) + tokens;

    pushActivity({ kind: "done", label: "Answer ready" });
    await chain; // let live writes settle so the final write wins

    // The one mandatory write: succeeded implies content was written with it.
    await writeWithRetry(svc, assistantMessageId, {
      status: "succeeded",
      content: markdown,
      plan: cleanDeep(storedPlan) as unknown as Json,
      activity: activity as unknown as Json,
      citations: citations as unknown as Json,
      tool_log: toolLog as unknown as Json,
      tokens: totalTokens,
      error: null,
      finished_at: new Date().toISOString(),
    });

    // Thread bookkeeping: ordering bump + first-question title (kept if set).
    await svc
      .from("clarity_chat_threads")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", ctx.threadId);
    await svc
      .from("clarity_chat_threads")
      .update({ title: titleFromQuestion(ctx.question) })
      .eq("id", ctx.threadId)
      .is("title", null);
  } catch (e) {
    console.error("[chat] turn failed:", assistantMessageId, e);
    await fail(errMsg(e)).catch((e2) => console.error("[chat] fail-write failed:", errMsg(e2)));
  }
}

async function failTurn(
  svc: Svc,
  messageId: string,
  activity: ActivityEvent[],
  error: string,
): Promise<void> {
  activity.push({ at: new Date().toISOString(), kind: "error", label: error });
  await svc
    .from("clarity_chat_messages")
    .update({
      status: "failed",
      error,
      activity: activity as unknown as Json,
      finished_at: new Date().toISOString(),
    })
    .eq("id", messageId)
    .then(undefined, (e: unknown) => console.error("[chat] fail-write failed:", errMsg(e)));
}

// The final answer write must land; retry it before surrendering to the sweep.
async function writeWithRetry(
  svc: Svc,
  messageId: string,
  patch: Database["public"]["Tables"]["clarity_chat_messages"]["Update"],
): Promise<void> {
  let lastError: unknown;
  for (let i = 0; i < 3; i++) {
    const { error } = await svc.from("clarity_chat_messages").update(patch).eq("id", messageId);
    if (!error) return;
    lastError = error;
    await new Promise((r) => setTimeout(r, 500 * 2 ** i));
  }
  throw new Error(`Final answer write failed: ${errMsg(lastError)}`);
}

// Cron safety-net: pick up queued turns + turns whose worker died (stale
// heartbeat), and process them. Mirrors processPendingRuns.
export async function processPendingChatTurns(maxTurns = 3): Promise<{ processed: string[] }> {
  const svc = createServiceClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  const { data: queued } = await svc
    .from("clarity_chat_messages")
    .select("id")
    .eq("role", "assistant")
    .eq("status", "queued")
    .limit(maxTurns);
  const { data: stuck } = await svc
    .from("clarity_chat_messages")
    .select("id")
    .eq("role", "assistant")
    .eq("status", "running")
    .lt("updated_at", stuckBefore)
    .limit(maxTurns);

  const ids = [...new Set([...(queued ?? []), ...(stuck ?? [])].map((m) => m.id))].slice(
    0,
    maxTurns,
  );
  for (const id of ids) {
    await processChatTurn(id).catch((e) => console.error("[cron/chat] turn failed", id, e));
  }
  return { processed: ids };
}
