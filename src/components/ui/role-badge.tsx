import { monoFont } from "@/lib/brand-styles";
import type { FundRole } from "@/lib/funds/types";
import { ROLE_LABELS } from "@/lib/funds/types";

// Small mono status pill (fully rounded per brand). Used in the switcher,
// member lists, and the "your funds" list.
export function RoleBadge({ role }: { role: FundRole }) {
  return (
    <span
      className="inline-flex items-center rounded-full border border-black/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-black/55"
      style={monoFont}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}
