import { monoFont } from "@/lib/brand-styles";

// Drawer-only thesis-fit meter. The orange fill is the single orange accent of the
// open-drawer frame (the table renders scores as plain ink numerals).
export function ScoreMeter({ score, verdict }: { score: number; verdict: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          Thesis fit
        </span>
        <span className="text-3xl text-black tabular-nums" style={monoFont}>
          {score}
        </span>
      </div>
      <div className="h-1 w-full bg-black/10">
        <div className="h-full bg-brand-orange" style={{ width: `${score}%` }} />
      </div>
      <span className="font-medium text-brand-purple text-xs">{verdict}</span>
    </div>
  );
}
