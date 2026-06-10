"use client";

import { ArrowUp } from "lucide-react";
import { useRef, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { monoFont } from "@/lib/brand-styles";

const MAX_HEIGHT_PX = 160; // ~6 lines

// The drawer footer: an autosizing question field. Stays editable while a turn
// runs (the user can draft); only submission is blocked.
export function ChatComposer({
  disabled,
  busyLabel,
  onSubmit,
}: {
  disabled: boolean;
  busyLabel: string | null;
  /** Resolves true when the question was accepted (false keeps the draft). */
  onSubmit: (question: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const isMobile = useIsMobile();
  const canSend = !disabled && Boolean(text.trim());

  function autosize() {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }

  function submit() {
    const q = text.trim();
    if (!q || disabled) return;
    // Optimistic clear for a snappy feel; a rejected send restores the draft so
    // nothing the user typed is lost.
    setText("");
    const el = fieldRef.current;
    if (el) el.style.height = "auto";
    void onSubmit(q).then((accepted) => {
      if (!accepted) setText((cur) => cur || q);
    });
  }

  return (
    <div className="shrink-0 border-black/25 border-t border-dashed px-5 py-4">
      <div className="relative">
        <textarea
          ref={fieldRef}
          rows={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            autosize();
          }}
          onKeyDown={(e) => {
            // Desktop: Enter sends, Shift+Enter breaks; mobile keeps Enter as newline.
            if (e.key === "Enter" && !e.shiftKey && !isMobile) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask about the data room, the numbers, or the market"
          className="w-full resize-none border border-black/25 border-dashed bg-transparent py-2.5 pr-12 pl-3 text-black text-sm leading-relaxed transition-colors placeholder:text-black/35 focus:border-black/40 focus:outline-none"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!canSend}
          className="absolute right-2 bottom-2.5 inline-flex h-8 w-8 items-center justify-center rounded-md bg-black text-white transition-[transform,background-color,opacity] duration-150 hover:bg-black/85 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUp size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">Send question</span>
        </button>
      </div>
      {busyLabel ? (
        <p className="mt-2 text-[10px] text-black/40 uppercase tracking-[0.2em]" style={monoFont}>
          {busyLabel}
        </p>
      ) : null}
    </div>
  );
}
