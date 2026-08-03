"use server";

import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import type { ActionResult } from "@/lib/clarity/dd/actions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getChatThread, getChatTurn, listChatThreads } from "./queries";
import { processChatTurn, titleFromQuestion } from "./run";
import type {
  ChatActiveTurnView,
  ChatMessageView,
  ChatThreadDetail,
  ChatThreadSummary,
} from "./schemas";

const MAX_QUESTION_CHARS = 8_000;

// Send one question: create the thread if needed, persist the user message,
// enqueue the assistant turn, and kick the worker. Authorization is enforced
// here because the chat tables have no client write policy (service-role writes
// only): the caller must own the personal investment or be a fund member+.
// Mirrors startDdRun (dd/actions.ts) exactly.
export async function sendChatMessage(
  companyProfileId: string,
  threadId: string | null,
  content: string,
): Promise<ActionResult<{ threadId: string; turnId: string }>> {
  const question = content.trim();
  if (!question) return { ok: false, error: "Ask a question first." };
  if (question.length > MAX_QUESTION_CHARS) {
    return { ok: false, error: "That question is too long. Split it up." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  // RLS-scoped read confirms the investment is visible to the caller.
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id")
    .eq("id", companyProfileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Investment not found." };

  let allowed = profile.user_id === user.id;
  if (!allowed && profile.fund_id) {
    const { data: m } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    allowed = m?.role === "member" || m?.role === "admin";
  }
  if (!allowed) return { ok: false, error: "You do not have permission to chat here." };

  const svc = createServiceClient();

  // Resolve (or create) the thread; a provided id must belong to this investment.
  let resolvedThreadId = threadId;
  if (resolvedThreadId) {
    const { data: thread } = await svc
      .from("clarity_chat_threads")
      .select("id")
      .eq("id", resolvedThreadId)
      .eq("company_profile_id", companyProfileId)
      .maybeSingle();
    if (!thread) return { ok: false, error: "Thread not found." };
  } else {
    const { data: thread, error } = await svc
      .from("clarity_chat_threads")
      .insert({
        company_profile_id: companyProfileId,
        title: titleFromQuestion(question),
        created_by: user.id,
      })
      .select("id")
      .maybeSingle();
    if (error || !thread) {
      return { ok: false, error: error?.message ?? "Could not start the thread." };
    }
    resolvedThreadId = thread.id;
  }

  // Friendly pre-check; the partial unique index is the race-proof guarantee.
  const { data: active } = await svc
    .from("clarity_chat_messages")
    .select("id")
    .eq("thread_id", resolvedThreadId)
    .eq("role", "assistant")
    .in("status", ["queued", "running"])
    .maybeSingle();
  if (active) return { ok: false, error: "A reply is already in progress in this thread." };

  const { data: userMsg, error: userErr } = await svc
    .from("clarity_chat_messages")
    .insert({ thread_id: resolvedThreadId, role: "user", status: "succeeded", content: question })
    .select("id")
    .maybeSingle();
  if (userErr || !userMsg) {
    return { ok: false, error: userErr?.message ?? "Could not send the question." };
  }

  const { data: turn, error: turnErr } = await svc
    .from("clarity_chat_messages")
    .insert({ thread_id: resolvedThreadId, role: "assistant", status: "queued" })
    .select("id")
    .maybeSingle();
  if (turnErr || !turn) {
    // A concurrent send won the unique index race: withdraw this user message so
    // the losing question is not silently answered by the other turn.
    const { error: delErr } = await svc.from("clarity_chat_messages").delete().eq("id", userMsg.id);
    if (delErr) {
      console.error("[chat] failed to withdraw the losing user message:", delErr.message);
    }
    const friendly =
      turnErr?.code === "23505"
        ? "A reply is already in progress in this thread."
        : (turnErr?.message ?? "Could not start the reply.");
    return { ok: false, error: friendly };
  }

  await svc
    .from("clarity_chat_threads")
    .update({ last_message_at: new Date().toISOString() })
    .eq("id", resolvedThreadId);

  // Kick immediately; the cron sweep is the safety net (the startDdRun pattern).
  after(() => processChatTurn(turn.id).catch((e) => console.error("[chat] turn failed:", e)));
  return { ok: true, data: { threadId: resolvedThreadId, turnId: turn.id } };
}

// Retry the trailing failed assistant turn without appending a second user
// message. The worker is restart-from-scratch, so resetting the same row to
// queued is the smallest durable state transition.
export async function retryChatTurn(
  threadId: string,
): Promise<ActionResult<{ threadId: string; turnId: string }>> {
  if (!threadId) return { ok: false, error: "Thread not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { data: thread } = await supabase
    .from("clarity_chat_threads")
    .select("id, company_profile_id")
    .eq("id", threadId)
    .maybeSingle();
  if (!thread) return { ok: false, error: "Thread not found." };

  // Match sendChatMessage's authorization: owners, or fund member/admin.
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id")
    .eq("id", thread.company_profile_id)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Investment not found." };

  let allowed = profile.user_id === user.id;
  if (!allowed && profile.fund_id) {
    const { data: m } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    allowed = m?.role === "member" || m?.role === "admin";
  }
  if (!allowed) return { ok: false, error: "You do not have permission to chat here." };

  const svc = createServiceClient();
  const { data: latest } = await svc
    .from("clarity_chat_messages")
    .select("id, role, status")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latest?.role !== "assistant" || latest.status !== "failed") {
    return { ok: false, error: "There is no failed reply to retry." };
  }

  const { data: turn, error } = await svc
    .from("clarity_chat_messages")
    .update({
      status: "queued",
      content: null,
      plan: null,
      activity: [] as unknown as Json,
      citations: [] as unknown as Json,
      tool_log: [] as unknown as Json,
      tokens: null,
      error: null,
      started_at: null,
      finished_at: null,
    })
    .eq("id", latest.id)
    .eq("role", "assistant")
    .eq("status", "failed")
    .select("id")
    .maybeSingle();
  if (error || !turn) {
    const friendly =
      error?.code === "23505"
        ? "A reply is already in progress in this thread."
        : (error?.message ?? "Could not retry the reply.");
    return { ok: false, error: friendly };
  }

  await svc
    .from("clarity_chat_threads")
    .update({ last_message_at: new Date().toISOString() })
    .eq("id", threadId);

  after(() => processChatTurn(turn.id).catch((e) => console.error("[chat] retry failed:", e)));
  return { ok: true, data: { threadId, turnId: turn.id } };
}

// Polling/read endpoints for the drawer (RLS-scoped through the SSR client).
// They read real conversation content, so an unverified caller sees nothing.
export async function listChatThreadsAction(
  companyProfileId: string,
): Promise<ChatThreadSummary[]> {
  if (await requireVerified()) return [];
  return listChatThreads(companyProfileId);
}

export async function getChatThreadAction(threadId: string): Promise<ChatThreadDetail | null> {
  if (await requireVerified()) return null;
  return getChatThread(threadId);
}

export async function getChatTurnAction(
  turnId: string,
): Promise<{ turn: ChatActiveTurnView; message: ChatMessageView | null } | null> {
  if (await requireVerified()) return null;
  return getChatTurn(turnId);
}
