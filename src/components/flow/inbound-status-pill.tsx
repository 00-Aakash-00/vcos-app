import { monoFont } from "@/lib/brand-styles";
import type { InboundStatus } from "@/lib/inbound/deals";
import { INBOUND_STATUS_META } from "./inbound-format";

// Ink-only status pill for inbound profiles. Mirrors the mock StatusPill tone
// system (no color fills) but reads the inbound status vocabulary.
const TONE_CLASSES: Record<"neutral" | "strong" | "muted", string> = {
  neutral: "border-black/25 text-black/60",
  strong: "border-black/40 text-black/80",
  muted: "border-black/15 text-black/35 line-through decoration-black/30",
};

export function InboundStatusPill({ status }: { status: InboundStatus }) {
  const meta = INBOUND_STATUS_META[status] ?? INBOUND_STATUS_META.extracted;
  return (
    <span
      className={`inline-flex h-5 items-center whitespace-nowrap rounded-full border px-2 text-[10px] uppercase tracking-[0.15em] ${TONE_CLASSES[meta.tone]}`}
      style={monoFont}
    >
      {meta.label}
    </span>
  );
}
