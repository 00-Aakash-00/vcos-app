import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import type { Deal } from "@/lib/mock/deals";

// Deal subject line: "Cohereon · DF-2041" with the ID in mono/tabular per brand.
function subject(deal: Deal) {
  return (
    <span>
      {deal.company} ·{" "}
      <span style={monoFont} className="tabular-nums">
        {deal.id}
      </span>
    </span>
  );
}

export function notifyMovedToDiligence(deal: Deal) {
  toast("Moved to diligence", { description: subject(deal) });
}

export function notifyPassed(deal: Deal, onUndo: () => void) {
  toast("Deal passed", {
    description: subject(deal),
    action: { label: "Undo", onClick: onUndo },
  });
}

export function notifyIntroRequested(deal: Deal) {
  const via = deal.source.kind === "warm_intro" ? deal.source.via : null;
  toast(via ? `Intro requested via ${via}` : "Intro requested", {
    description: subject(deal),
  });
}
