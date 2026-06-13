import { EvidenceReveal } from "@/components/ui/evidence-reveal";
import { monoFont } from "@/lib/brand-styles";
import type { PackView } from "@/lib/quarter/queries";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type LpAccount = PackView["perLp"][number];

interface Line {
  label: string;
  value: number;
}

// One LP's capital account, the figures read straight off the computed table.
// The Ending balance row carries the green tie dot; its evidence reveal states
// the figure matches the computed table.
export function CapitalAccountStatement({ lp }: { lp: LpAccount }) {
  const lines: Line[] = [
    { label: "Contributions", value: lp.contributions },
    { label: "Distributions", value: lp.distributions },
    { label: "Management fees", value: lp.feesCum },
    { label: "Carried interest", value: lp.carryAllocated },
  ];

  return (
    <div className="border border-dashed border-black/25">
      <div className="border-b border-dashed border-black/15 px-5 py-2.5">
        <span className="text-sm font-medium text-black">{lp.name}</span>
      </div>

      <dl className="divide-y divide-dashed divide-black/10">
        {lines.map((line) => (
          <div key={line.label} className="flex items-center justify-between px-5 py-2">
            <dt className="text-sm text-black/65">{line.label}</dt>
            <dd className="text-sm text-black tabular-nums" style={monoFont}>
              {fmtUsd(line.value)}
            </dd>
          </div>
        ))}

        <div className="border-t border-dashed border-black/20 px-5 py-2.5">
          <div className="flex items-center justify-between">
            <dt className="flex items-center gap-2 text-sm font-medium text-black">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00c758]" aria-hidden="true" />
              Ending balance
            </dt>
            <dd className="text-sm font-medium text-black tabular-nums" style={monoFont}>
              {fmtUsd(lp.ending)}
            </dd>
          </div>
          <div className="mt-1">
            <EvidenceReveal quote="matches the computed table" label="Ties" />
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-2">
          <dt className="text-sm text-black/65">Unfunded</dt>
          <dd className="text-sm text-black/65 tabular-nums" style={monoFont}>
            {fmtUsd(lp.unfundedCommitment)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
