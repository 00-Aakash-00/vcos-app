import { monoFont } from "@/lib/brand-styles";
import { severityMeta } from "@/lib/terms/format";
import type { Severity } from "@/lib/terms/types";

// Ink-only severity pill: Standard / Worth knowing / Negotiate / Red flag, with
// "Consider walking" as the red_flag + walkAway rendering. Solid black ink is
// the strongest state; no color fills (accent discipline).
export function SeverityPill({ severity, walkAway }: { severity: Severity; walkAway: boolean }) {
  if (severity === "ok") return null;
  const meta = severityMeta(severity, walkAway);
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[9px] uppercase tracking-[0.15em] ${meta.className}`}
      style={monoFont}
    >
      {meta.label}
    </span>
  );
}
