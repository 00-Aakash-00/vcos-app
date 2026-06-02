"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";

// Near-black code block with a mono label and a copy button. Horizontal scroll
// (no wrap-breaking) keeps snippets readable. Dark surface => white/25 dashed
// border, per the brand. No shadow.
export function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast("Copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select and copy manually.");
    }
  }

  return (
    <div className="border border-white/25 border-dashed bg-[#0a0a0a]">
      <div className="flex items-center justify-between gap-3 border-white/15 border-b border-dashed px-3 py-2">
        <span className="text-[10px] uppercase tracking-[0.25em] text-white/50" style={monoFont}>
          {label}
        </span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/25 bg-transparent px-2.5 text-xs font-medium text-white transition-[transform,background-color] hover:bg-white/10 active:scale-[0.97]"
        >
          {copied ? (
            <Check size={13} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        className="overflow-x-auto px-3 py-3 text-xs leading-relaxed text-white/85"
        style={monoFont}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
