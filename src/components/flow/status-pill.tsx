import { monoFont } from "@/lib/brand-styles";
import { type DealStatus, STATUS_META } from "@/lib/mock/deals";

// Ink-only status pills (no color fills). Keeps accent discipline: the single
// orange/purple/green live elsewhere, never in repeating table cells.
const TONE_CLASSES: Record<"neutral" | "strong" | "muted", string> = {
  neutral: "border-black/25 text-black/60",
  strong: "border-black/40 text-black/80",
  muted: "border-black/15 text-black/35 line-through decoration-black/30",
};

export function StatusPill({ status }: { status: DealStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex h-5 items-center whitespace-nowrap rounded-full border px-2 text-[10px] uppercase tracking-[0.15em] ${TONE_CLASSES[meta.tone]}`}
      style={monoFont}
    >
      {meta.label}
    </span>
  );
}
