"use client";

import { History, MessageSquareText, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { Popover } from "@/components/ui/popover";
import { useClarityChat } from "@/hooks/use-clarity-chat";
import { useIsMobile } from "@/hooks/use-mobile";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";
import { ChatComposer } from "./chat-composer";
import { ChatThread } from "./chat-thread";
import { buildSuggestions, timeAgo } from "./format";

const ICON_BTN =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-black/50 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]";

// The Ask Clarity entry point: a header button plus the chat drawer. Desktop is
// a NON-MODAL right panel so the user can keep browsing tabs while chatting;
// mobile is a standard bottom sheet. State (threads, polling) lives here, not
// inside the portal, so closing the drawer mid-turn loses nothing.
export function AskClarity({
  deal,
  docCount,
  hasReport,
}: {
  deal: InboundDeal;
  docCount: number;
  hasReport: boolean;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const chat = useClarityChat(deal.id);

  // First open: load threads and resume the most recent conversation.
  useEffect(() => {
    if (!open || chat.threadsLoaded) return;
    void chat.loadThreads().then((threads) => {
      if (threads[0]) void chat.openThread(threads[0].id);
    });
  }, [open, chat.threadsLoaded, chat.loadThreads, chat.openThread]);

  // Desktop is non-modal: the page must stay clickable behind the drawer. Vaul
  // restores body pointer-events itself only when ITS state setter runs, which a
  // controlled `open` prop bypasses, so the Radix layer's `pointer-events: none`
  // sticks. Mirror vaul's own workaround here (vaul Root onChange does exactly
  // this requestAnimationFrame restore for modal={false}).
  useEffect(() => {
    if (!open || isMobile) return;
    const raf = requestAnimationFrame(() => {
      document.body.style.pointerEvents = "auto";
    });
    return () => cancelAnimationFrame(raf);
  }, [open, isMobile]);

  const suggestions = buildSuggestions({ stage: deal.stage, docCount, hasReport });
  const composerDisabled = chat.sending || chat.turnActive;

  const contentClass = isMobile
    ? "fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] flex-col border-t border-dashed border-black/25 bg-background outline-none"
    : "fixed top-0 right-0 bottom-0 z-50 flex w-[680px] max-w-[94vw] flex-col border-l border-dashed border-black/25 bg-background outline-none";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative inline-flex h-9 items-center gap-2 rounded-md border border-black/25 bg-transparent px-3.5 font-medium text-black text-sm transition-[transform,background-color] duration-150 hover:bg-black/5 active:scale-[0.98]"
      >
        <MessageSquareText size={16} strokeWidth={1.5} aria-hidden="true" />
        Ask Clarity
        {chat.turnActive && !open ? (
          <span
            className="-top-0.5 -right-0.5 absolute h-1.5 w-1.5 animate-pulse rounded-full bg-brand-green"
            aria-hidden="true"
          />
        ) : null}
      </button>

      <Drawer.Root
        direction={isMobile ? "bottom" : "right"}
        modal={isMobile}
        open={open}
        onOpenChange={setOpen}
      >
        <Drawer.Portal>
          {isMobile ? <Drawer.Overlay className="fixed inset-0 z-40 bg-black/40" /> : null}
          <Drawer.Content className={contentClass}>
            {isMobile ? (
              <Drawer.Handle className="mx-auto mt-3 mb-1 h-1 w-10 shrink-0 rounded-full bg-black/15" />
            ) : null}

            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-black/25 border-b border-dashed px-5 py-4">
              <div className="min-w-0">
                <p
                  className="text-[10px] text-black/45 uppercase tracking-[0.25em]"
                  style={monoFont}
                >
                  Ask Clarity
                </p>
                <Drawer.Title className="mt-0.5 truncate font-medium text-base text-black tracking-tight">
                  {chat.detail?.thread.title ?? "New thread"}
                </Drawer.Title>
                <Drawer.Description className="sr-only">
                  Ask questions about this investment's diligence and get cited answers.
                </Drawer.Description>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {chat.threads.length > 0 ? (
                  <Popover
                    align="end"
                    panelClassName="w-72 border border-dashed border-black/25 bg-background"
                    renderTrigger={({ toggle }) => (
                      <button
                        type="button"
                        onClick={toggle}
                        className={ICON_BTN}
                        aria-label="Switch thread"
                      >
                        <History size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    )}
                  >
                    {({ close }) => (
                      <div className="max-h-80 overflow-y-auto">
                        {chat.threads.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              close();
                              if (t.id !== chat.currentThreadId) void chat.openThread(t.id);
                            }}
                            className="flex w-full flex-col gap-0.5 border-black/15 border-b border-dashed px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-black/5"
                          >
                            <span className="flex items-center gap-2">
                              {t.id === chat.currentThreadId ? (
                                <span className="h-1 w-1 shrink-0 bg-black" aria-hidden="true" />
                              ) : null}
                              <span
                                className={`truncate text-sm ${t.title ? "text-black" : "text-black/45 italic"}`}
                              >
                                {t.title ?? "Untitled"}
                              </span>
                            </span>
                            <span
                              className="text-[10px] text-black/40 uppercase tracking-[0.15em] tabular-nums"
                              style={monoFont}
                            >
                              {timeAgo(t.lastMessageAt)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </Popover>
                ) : null}
                <button
                  type="button"
                  onClick={chat.startDraft}
                  className={ICON_BTN}
                  aria-label="New thread"
                >
                  <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <Drawer.Close aria-label="Close Ask Clarity" className={ICON_BTN}>
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </Drawer.Close>
              </div>
            </div>

            {/* Body (keyed so the entrance replays on thread switch) */}
            <div
              key={chat.currentThreadId ?? "draft"}
              className="clarity-fade-in flex min-h-0 flex-1 flex-col"
            >
              <ChatThread
                detail={chat.detail}
                loading={chat.loadingThread}
                optimistic={chat.optimistic}
                turnActive={chat.turnActive}
                company={deal.company}
                suggestions={suggestions}
                onAsk={(q) => void chat.ask(q)}
                onRetry={() => void chat.retry()}
              />
              <ChatComposer
                disabled={composerDisabled}
                busyLabel={
                  chat.turnActive
                    ? "Clarity is working. Complex questions can take a few minutes."
                    : null
                }
                onSubmit={(q) => chat.ask(q)}
              />
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );
}
