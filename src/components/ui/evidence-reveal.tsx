"use client";

import { type ReactNode, useState } from "react";
import { monoFont } from "@/lib/brand-styles";

interface EvidenceRevealProps {
  /** The verbatim quote to reveal. `text` is an alias for the same string. */
  quote?: string;
  text?: string;
  /** Optional label on the affordance and the blockquote eyebrow. */
  label?: string;
  /** Optional custom trigger. When omitted, a mono "Evidence" affordance is used. */
  children?: ReactNode;
}

// The verbatim-quote reveal, extracted from terms/clause-card so any surface can
// reuse it. A small mono "Evidence" affordance whose dashed blockquote expands
// via a grid-rows height animation (no overlay, so it never collides with
// neighbors; reduced-motion safe). The trigger is a real <button> that toggles
// on click/tap AND keyboard (Enter/Space), with aria-expanded for screen
// readers; hovering reveals it too as a pointer bonus. Pass `children` to wrap
// a custom inline trigger instead of the default affordance.
export function EvidenceReveal({ quote, text, label, children }: EvidenceRevealProps) {
  const body = (quote ?? text ?? "").trim();
  const [open, setOpen] = useState(false);
  if (!body) return null;
  const eyebrow = label ?? "Evidence";

  return (
    <div className="group/evidence flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex w-fit items-center text-[9px] uppercase tracking-[0.25em] text-black/40 outline-none transition-colors hover:text-black/70 focus-visible:text-black/70"
        title={`Evidence: ${body}`}
      >
        {children ?? eyebrow}
      </button>
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out group-hover/evidence:grid-rows-[1fr] motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden">
          <blockquote className="mt-0.5 border-l-2 border-dashed border-black/25 pl-2.5">
            {/* The eyebrow labels the quote only when a custom trigger replaced the
                default affordance. With the default trigger the eyebrow IS the
                trigger, so repeating it here rendered "EVIDENCE" twice, stacked. */}
            {children ? (
              <span
                className="block text-[9px] uppercase tracking-[0.25em] text-black/40"
                style={monoFont}
              >
                {eyebrow}
              </span>
            ) : null}
            <p className="text-xs leading-snug text-black/55">“{body}”</p>
          </blockquote>
        </div>
      </div>
    </div>
  );
}
