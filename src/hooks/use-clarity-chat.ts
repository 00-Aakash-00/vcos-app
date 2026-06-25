"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  getChatThreadAction,
  getChatTurnAction,
  listChatThreadsAction,
  retryChatTurn,
  sendChatMessage,
} from "@/lib/clarity/chat/actions";
import type { ChatThreadDetail, ChatThreadSummary } from "@/lib/clarity/chat/schemas";

// All client state for the Ask Clarity drawer. Lives in the always-mounted
// <AskClarity> (not inside the vaul portal), so closing the drawer mid-turn
// loses nothing: the turn runs server-side and polling here just keeps watching.
// Polling is two-granularity to stay light: the full thread loads once on
// open/switch, then a 2.5s poll fetches ONLY the in-flight turn's live state
// (the completed message rides along on the final poll).

export interface OptimisticMessage {
  content: string;
  failed: boolean;
}

export function useClarityChat(companyProfileId: string) {
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatThreadDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [optimistic, setOptimistic] = useState<OptimisticMessage | null>(null);
  const [sending, setSending] = useState(false);

  const activeTurn = detail?.activeTurn ?? null;
  const turnActive = activeTurn?.status === "queued" || activeTurn?.status === "running";

  const loadThreads = useCallback(async (): Promise<ChatThreadSummary[]> => {
    const list = await listChatThreadsAction(companyProfileId);
    setThreads(list);
    setThreadsLoaded(true);
    return list;
  }, [companyProfileId]);

  const openThread = useCallback(async (threadId: string) => {
    setCurrentThreadId(threadId);
    setOptimistic(null);
    setLoadingThread(true);
    try {
      const d = await getChatThreadAction(threadId);
      setDetail(d);
    } finally {
      setLoadingThread(false);
    }
  }, []);

  const startDraft = useCallback(() => {
    setCurrentThreadId(null);
    setDetail(null);
    setOptimistic(null);
  }, []);

  // Returns true when the question was accepted (the composer keeps the text on
  // failure so nothing the user typed is ever lost).
  const ask = useCallback(
    async (question: string): Promise<boolean> => {
      const q = question.trim();
      if (!q || sending || turnActive) return false;
      setSending(true);
      setOptimistic({ content: q, failed: false });
      try {
        const res = await sendChatMessage(companyProfileId, currentThreadId, q);
        if (!res.ok) {
          setOptimistic(null);
          toast.error(res.error);
          return false;
        }
        const isNewThread = currentThreadId !== res.data.threadId;
        setCurrentThreadId(res.data.threadId);
        // The persisted user message + queued turn replace the optimistic entry
        // (both setState calls land in one React batch: no double render).
        const d = await getChatThreadAction(res.data.threadId);
        setDetail(d);
        setOptimistic(null);
        if (isNewThread) void loadThreads();
        return true;
      } catch {
        setOptimistic(null);
        toast.error("Could not send the question. Try again.");
        return false;
      } finally {
        setSending(false);
      }
    },
    [companyProfileId, currentThreadId, sending, turnActive, loadThreads],
  );

  const retry = useCallback(async () => {
    const threadId = currentThreadId ?? detail?.thread.id;
    if (!threadId || sending || turnActive) return;
    setSending(true);
    try {
      const res = await retryChatTurn(threadId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setCurrentThreadId(res.data.threadId);
      const d = await getChatThreadAction(res.data.threadId);
      setDetail(d);
      void loadThreads();
    } catch {
      toast.error("Could not retry the reply. Try again.");
    } finally {
      setSending(false);
    }
  }, [currentThreadId, detail, sending, turnActive, loadThreads]);

  // Light poll while a turn is in flight: just the turn's plan/activity, and the
  // finished message when it lands. Keyed on the turn ID (not the object) so the
  // 2.5s updates don't tear the interval down and rebuild it every poll.
  const activeTurnId = turnActive ? activeTurn?.id : undefined;
  useEffect(() => {
    if (!activeTurnId) return;
    const turnId = activeTurnId;
    const t = setInterval(async () => {
      const res = await getChatTurnAction(turnId).catch(() => null);
      if (!res) return;
      setDetail((d) => {
        if (!d || d.activeTurn?.id !== turnId) return d;
        if (res.message) {
          return {
            ...d,
            messages: [...d.messages, res.message],
            activeTurn: null,
          };
        }
        return { ...d, activeTurn: res.turn };
      });
    }, 2500);
    return () => clearInterval(t);
  }, [activeTurnId]);

  return {
    threads,
    threadsLoaded,
    currentThreadId,
    detail,
    loadingThread,
    optimistic,
    sending,
    turnActive,
    loadThreads,
    openThread,
    startDraft,
    ask,
    retry,
  };
}
