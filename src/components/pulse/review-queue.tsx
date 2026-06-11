"use client";

import { HelpCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { monoFont } from "@/lib/brand-styles";
import type { UpdateView } from "@/lib/pulse/queries";
import {
  REVIEW_SHORTCUT_EVENT,
  ReviewCard,
  type ReviewShortcutAction,
  type ReviewShortcutDetail,
} from "./review-card";

const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: "J / K", does: "Move between updates" },
  { keys: "Enter", does: "Confirm the first figure" },
  { keys: "E", does: "Edit the first figure" },
  { keys: "S", does: "Skip the first figure" },
  { keys: "A", does: "Confirm the whole update" },
];

// The review queue: one card per update, keyboard-first. Shared between the
// /pulse overview and the company workspace (which passes `compact`).
// `companies` is part of the shared contract; the unassigned selects that
// consume it live in the strip above the queue.
export function ReviewQueue({
  updates,
  compact = false,
}: {
  updates: UpdateView[];
  companies: { id: string; name: string }[];
  compact?: boolean;
}) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Keep focus valid as confirmed cards leave the queue.
  useEffect(() => {
    setFocusedIndex((i) => Math.min(i, Math.max(0, updates.length - 1)));
  }, [updates.length]);

  useEffect(() => {
    if (updates.length === 0) return;

    function dispatch(action: ReviewShortcutAction) {
      const target = updates[focusedIndex];
      if (!target) return;
      document.dispatchEvent(
        new CustomEvent<ReviewShortcutDetail>(REVIEW_SHORTCUT_EVENT, {
          detail: { updateId: target.id, action },
        }),
      );
    }

    function move(delta: number) {
      const next = Math.max(0, Math.min(updates.length - 1, focusedIndex + delta));
      setFocusedIndex(next);
      itemRefs.current[next]?.scrollIntoView({ block: "nearest" });
    }

    function onKey(e: KeyboardEvent) {
      if (helpOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        el?.isContentEditable
      ) {
        return;
      }
      // Enter on a focused button/link should stay a click, not a shortcut.
      if (e.key === "Enter" && el?.closest("button, a, [role='button']")) return;

      const key = e.key === "Enter" ? "enter" : e.key.toLowerCase();
      switch (key) {
        case "j":
          e.preventDefault();
          move(1);
          break;
        case "k":
          e.preventDefault();
          move(-1);
          break;
        case "enter":
          e.preventDefault();
          dispatch("confirm");
          break;
        case "e":
          e.preventDefault();
          dispatch("edit");
          break;
        case "s":
          e.preventDefault();
          dispatch("skip");
          break;
        case "a":
          e.preventDefault();
          dispatch("bulk");
          break;
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [updates, focusedIndex, helpOpen]);

  if (updates.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1.5 border border-dashed border-black/25 px-6 py-10 text-center">
        <p className="text-sm font-medium text-black">The ledger is current.</p>
        <p className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Nothing waiting on your confirmation
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-end">
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          title="Keyboard shortcuts"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-black/40 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.98]"
        >
          <HelpCircle size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">Keyboard shortcuts</span>
        </button>
      </div>

      <div className={`flex flex-col ${compact ? "gap-3" : "gap-4"}`}>
        {updates.map((update, i) => (
          <div
            key={update.id}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            className={i === focusedIndex ? "ring-1 ring-black/30" : ""}
          >
            <ReviewCard update={update} />
          </div>
        ))}
      </div>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Keyboard shortcuts"
        eyebrow="VCOS / Pulse"
      >
        <table className="w-full text-xs" style={monoFont}>
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.keys} className="border-b border-dashed border-black/15 last:border-b-0">
                <td className="w-24 py-2 pr-4 uppercase tracking-[0.15em] text-black">{s.keys}</td>
                <td className="py-2 text-black/60">{s.does}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-[10px] uppercase tracking-[0.2em] text-black/40" style={monoFont}>
          Shortcuts pause while you type in a field
        </p>
      </Modal>
    </div>
  );
}
