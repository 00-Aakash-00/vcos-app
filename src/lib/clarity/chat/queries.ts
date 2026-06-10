// Read layer for the chat UI (SSR client => RLS scoped via chat_thread_in_scope).
// Two granularities so the 2.5s poll stays light: getChatThread loads a full
// thread once (open/switch), getChatTurn polls just the in-flight turn's live
// state and hands back the finished message when it completes.

import { createClient } from "@/lib/supabase/server";
import type {
  ActivityEvent,
  ChatActiveTurnView,
  ChatCitation,
  ChatMessageView,
  ChatThreadDetail,
  ChatThreadSummary,
  ChatTurnStatus,
  StoredPlan,
} from "./schemas";

type Row = {
  id: string;
  role: string;
  status: string;
  content: string | null;
  plan: unknown;
  activity: unknown;
  citations: unknown;
  error: string | null;
  started_at: string | null;
  created_at: string;
};

function toMessageView(r: Row): ChatMessageView {
  return {
    id: r.id,
    role: r.role as ChatMessageView["role"],
    status: r.status as ChatTurnStatus,
    content: r.content,
    citations: Array.isArray(r.citations) ? (r.citations as ChatCitation[]) : [],
    createdAt: r.created_at,
  };
}

function toTurnView(r: Row, question: string): ChatActiveTurnView {
  return {
    id: r.id,
    status: r.status as ChatTurnStatus,
    question,
    plan: (r.plan as StoredPlan | null) ?? null,
    activity: Array.isArray(r.activity) ? (r.activity as ActivityEvent[]) : [],
    error: r.error,
    startedAt: r.started_at,
    createdAt: r.created_at,
  };
}

const MESSAGE_COLUMNS =
  "id, role, status, content, plan, activity, citations, error, started_at, created_at";

export async function listChatThreads(companyProfileId: string): Promise<ChatThreadSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("clarity_chat_threads")
    .select("id, title, last_message_at, created_at")
    .eq("company_profile_id", companyProfileId)
    .order("last_message_at", { ascending: false });
  return (data ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    lastMessageAt: t.last_message_at,
    createdAt: t.created_at,
  }));
}

export async function getChatThread(threadId: string): Promise<ChatThreadDetail | null> {
  const supabase = await createClient();
  const { data: thread } = await supabase
    .from("clarity_chat_threads")
    .select("id, title, last_message_at, created_at")
    .eq("id", threadId)
    .maybeSingle();
  if (!thread) return null;

  const { data: rows } = await supabase
    .from("clarity_chat_messages")
    .select(MESSAGE_COLUMNS)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  const all = (rows ?? []) as Row[];

  // The "active" turn is the trailing assistant row that is in flight, or failed
  // (the failed state renders an error + retry instead of a message).
  const last = all[all.length - 1];
  const activeRow = last && last.role === "assistant" && last.status !== "succeeded" ? last : null;
  const question = activeRow
    ? ([...all].reverse().find((m) => m.role === "user")?.content ?? "")
    : "";

  return {
    thread: {
      id: thread.id,
      title: thread.title,
      lastMessageAt: thread.last_message_at,
      createdAt: thread.created_at,
    },
    messages: all
      .filter((m) => m.id !== activeRow?.id)
      .filter((m) => m.role === "user" || m.status === "succeeded")
      .map(toMessageView),
    activeTurn: activeRow ? toTurnView(activeRow, question) : null,
  };
}

// Light poll for one in-flight turn. When it has succeeded, the completed
// message view rides along so the UI can append it without a full refetch.
export async function getChatTurn(
  turnId: string,
): Promise<{ turn: ChatActiveTurnView; message: ChatMessageView | null } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("clarity_chat_messages")
    .select(`${MESSAGE_COLUMNS}, thread_id`)
    .eq("id", turnId)
    .maybeSingle();
  if (data?.role !== "assistant") return null;
  const row = data as Row & { thread_id: string };

  const { data: userRow } = await supabase
    .from("clarity_chat_messages")
    .select("content")
    .eq("thread_id", row.thread_id)
    .eq("role", "user")
    .lt("created_at", row.created_at)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    turn: toTurnView(row, userRow?.content ?? ""),
    message: row.status === "succeeded" ? toMessageView(row) : null,
  };
}
