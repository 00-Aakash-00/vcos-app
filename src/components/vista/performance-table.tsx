import { monoFont } from "@/lib/brand-styles";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const num = (v: number | null | undefined): number => (typeof v === "number" ? v : 0);

interface Row {
  label: string;
  value: string;
}

// The pack's fund-level performance. Every figure is rendered from the AUDIT
// map (the display-rounded values computed beside the math in code), so the
// table reads identically to the LP letter, which cites the same map. Falls
// back to the raw computed number only if a key is absent.
export function PerformanceTable({
  performance,
  audit,
}: {
  performance: Record<string, number | null>;
  audit: Record<string, string>;
}) {
  const usd = (key: string, raw: number | null | undefined): string =>
    audit[key] ?? fmtUsd(num(raw));
  const ratio = (key: string, raw: number | null | undefined, suffix: string, dp: number): string =>
    audit[key] ?? `${num(raw).toFixed(dp)}${suffix}`;

  const moneyRows: Row[] = [
    { label: "Paid-in", value: usd("paid_in", performance.paidIn) },
    { label: "Distributions", value: usd("distributions", performance.distributions) },
    { label: "NAV", value: usd("nav", performance.nav) },
    { label: "Management fees (cumulative)", value: usd("fee_cum", performance.feeCum) },
    { label: "Accrued carry", value: usd("carry_accrual", performance.carryAccrual) },
  ];

  const ratioRows: Row[] = [
    { label: "DPI", value: ratio("dpi", performance.dpi, "x", 2) },
    { label: "TVPI", value: ratio("tvpi", performance.tvpi, "x", 2) },
    { label: "RVPI", value: ratio("rvpi", performance.rvpi, "x", 2) },
    { label: "Net IRR", value: ratio("net_irr", performance.netIrrPct, "%", 1) },
  ];

  return (
    <section className="border border-dashed border-black/25">
      <header className="flex items-center justify-between border-b border-dashed border-black/15 px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          Fund performance
        </span>
        <span className="flex items-center gap-2 text-[10px] text-black/45" style={monoFont}>
          <span className="h-1.5 w-1.5 rounded-full bg-[#00c758]" aria-hidden="true" />
          Ties to the computed tables
        </span>
      </header>

      <table className="w-full border-collapse">
        <tbody>
          {moneyRows.map((row) => (
            <tr key={row.label} className="border-b border-dashed border-black/10 last:border-b-0">
              <th scope="row" className="px-5 py-2.5 text-left text-sm font-normal text-black/65">
                {row.label}
              </th>
              <td
                className="px-5 py-2.5 text-right text-sm font-medium text-black tabular-nums"
                style={monoFont}
              >
                {row.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid grid-cols-2 border-t border-dashed border-black/15 sm:grid-cols-4">
        {ratioRows.map((row, i) => (
          <div
            key={row.label}
            className={`px-5 py-3.5 ${i < ratioRows.length - 1 ? "border-r border-dashed border-black/10" : ""}`}
          >
            <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
              {row.label}
            </p>
            <p className="mt-1.5 text-xl text-black tabular-nums" style={monoFont}>
              {row.value}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
