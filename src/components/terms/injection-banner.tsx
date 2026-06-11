import { ShieldAlert } from "lucide-react";
import { monoFont } from "@/lib/brand-styles";

// Shown when the document itself contained directives aimed at the analyzer.
// The verification layer already neutralized them (tainted readings became
// MISSING); this banner makes the attempt visible instead of silently absorbed.
export function InjectionBanner() {
  return (
    <div className="flex items-start gap-3 border border-black/45 border-dashed px-4 py-3">
      <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
      <div className="flex flex-col gap-0.5">
        <span className="text-[10px] uppercase tracking-[0.25em]" style={monoFont}>
          Embedded instructions detected
        </span>
        <p className="text-black/70 text-sm leading-snug">
          This document contains text that tries to steer automated review. Those passages were
          treated as data, not instructions, and nothing in this analysis relies on them.
        </p>
      </div>
    </div>
  );
}
