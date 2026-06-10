"use client";

import { ArrowDown, MessageSquareText, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { OptimisticMessage } from "@/hooks/use-clarity-chat";
import { monoFont } from "@/lib/brand-styles";
import type { ChatThreadDetail } from "@/lib/clarity/chat/schemas";
import { ChatMessage, OptimisticUserMessage } from "./chat-message";
import { TurnActivity } from "./turn-activity";

const PIN_THRESHOLD_PX = 80;

function EmptyState({
  company,
  suggestions,
  onAsk,
}: {
  company: string | null;
  suggestions: string[];
  onAsk: (q: string) => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-5 py-12 text-center">
      <MessageSquareText
        size={28}
        strokeWidth={1.5}
        aria-hidden="true"
        className="mx-auto text-black/30"
      />
      <p className="mt-3 font-medium text-black/70 text-sm">
        Ask anything about {company ?? "this investment"}.
      </p>
      <p className="mx-auto mt-1 max-w-md text-black/50 text-sm">
        Clarity reads the data room, checks the web, and shows its work. Complex questions take a
        few minutes.
      </p>
      <p
        className="mt-6 mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]"
        style={monoFont}
      >
        Suggested questions
      </p>
      <div className="mx-auto flex w-full max-w-md flex-col items-stretch gap-2">
        {suggestions.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onAsk(q)}
            className="rounded-md border border-black/25 border-dashed px-3.5 py-2.5 text-left text-black/70 text-sm transition-[transform,background-color,color] duration-150 hover:bg-black/5 hover:text-black active:scale-[0.99]"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="px-5 py-8">
      <p className="text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
        Loading thread
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <div className="h-3 w-2/3 bg-black/5" />
        <div className="h-3 w-full bg-black/5" />
        <div className="h-3 w-5/6 bg-black/5" />
      </div>
    </div>
  );
}

// The scrollable conversation: messages, the live turn activity, error + retry,
// and the empty/draft state with suggested questions.
export function ChatThread({
  detail,
  loading,
  optimistic,
  turnActive,
  company,
  suggestions,
  onAsk,
  onRetry,
}: {
  detail: ChatThreadDetail | null;
  loading: boolean;
  optimistic: OptimisticMessage | null;
  turnActive: boolean;
  company: string | null;
  suggestions: string[];
  onAsk: (q: string) => void;
  onRetry: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [pinned, setPinned] = useState(true);

  const messageCount = detail?.messages.length ?? 0;
  const activityCount = detail?.activeTurn?.activity.length ?? 0;
  const failedTurn = detail?.activeTurn?.status === "failed" ? detail.activeTurn : null;

  // Keep the latest content in view unless the user scrolled up to read.
  // Instant scroll: reduced-motion safe, and it never fights the poll cadence.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the counts/optimistic entry are deliberate re-scroll triggers (content growth), not values read inside
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) el.scrollTo({ top: el.scrollHeight });
  }, [messageCount, activityCount, optimistic]);

  const empty = !loading && !detail && !optimistic;

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const isPinned = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_THRESHOLD_PX;
          pinnedRef.current = isPinned;
          setPinned(isPinned);
        }}
        className="h-full overflow-y-auto px-5"
      >
        {empty ? <EmptyState company={company} suggestions={suggestions} onAsk={onAsk} /> : null}
        {loading ? <LoadingState /> : null}

        {!loading && detail
          ? detail.messages.map((m) => <ChatMessage key={m.id} message={m} />)
          : null}
        {optimistic ? (
          <OptimisticUserMessage content={optimistic.content} failed={optimistic.failed} />
        ) : null}

        <div aria-live="polite">
          {turnActive && detail?.activeTurn ? <TurnActivity turn={detail.activeTurn} /> : null}
        </div>

        {failedTurn ? (
          <div className="my-4 flex items-center gap-3 border border-black/25 border-dashed px-4 py-3">
            <TriangleAlert
              size={15}
              strokeWidth={1.5}
              className="shrink-0 text-black/45"
              aria-hidden="true"
            />
            <p className="flex-1 text-black/60 text-sm">
              {failedTurn.error ?? "The answer failed. Try again."}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-black/15 px-4 font-medium text-black text-sm transition-[transform,background-color] duration-150 hover:bg-black/5 active:scale-[0.98]"
            >
              Retry
            </button>
          </div>
        ) : null}
      </div>

      {turnActive && !pinned ? (
        <button
          type="button"
          onClick={() => {
            pinnedRef.current = true;
            setPinned(true);
            const el = scrollRef.current;
            if (el) el.scrollTo({ top: el.scrollHeight });
          }}
          className="-translate-x-1/2 absolute bottom-3 left-1/2 inline-flex h-7 items-center gap-1 rounded-full border border-black/15 bg-background px-3 text-[10px] text-black/55 uppercase tracking-[0.15em] transition-colors hover:text-black"
          style={monoFont}
        >
          <ArrowDown size={12} strokeWidth={1.5} aria-hidden="true" />
          Latest
        </button>
      ) : null}
    </div>
  );
}
