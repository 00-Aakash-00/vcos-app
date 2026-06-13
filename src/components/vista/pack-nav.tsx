"use client";

import { monoFont } from "@/lib/brand-styles";

export interface PackNavEntry {
  id: string;
  label: string;
  // null => no tie concept (informational). true => ties (green dot).
  // a number => that many need a look.
  state: true | number | null;
}

function GreenDot() {
  return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00c758]" aria-hidden="true" />;
}

// The pack table of contents: a row per section, anchor-linked to the canvas.
// A section that ties carries a green dot; one that needs a look carries its
// mono count instead.
export function PackNav({ entries }: { entries: PackNavEntry[] }) {
  return (
    <nav className="sticky top-6 flex flex-col gap-0.5">
      <p className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
        The pack
      </p>
      {entries.map((entry) => (
        <a
          key={entry.id}
          href={`#${entry.id}`}
          className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm text-black/65 transition-[color,background-color] hover:bg-black/5 hover:text-black"
        >
          <span>{entry.label}</span>
          {entry.state === true ? (
            <GreenDot />
          ) : typeof entry.state === "number" ? (
            <span className="text-[10px] text-black/45 tabular-nums" style={monoFont}>
              {entry.state} need a look
            </span>
          ) : null}
        </a>
      ))}
    </nav>
  );
}
