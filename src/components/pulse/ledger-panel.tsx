import { monoFont } from "@/lib/brand-styles";
import type { DerivedRowView, LedgerSeriesView } from "@/lib/pulse/queries";

// Editorial ledger table: confirmed figures only, mono numerals, ink. The math
// lives server-side; this only formats what the ledger says.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-05-31" -> "May 31, 26"
function shortDate(asOf: string): string {
  const [y, m, d] = asOf.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return asOf;
  return `${MONTHS[m - 1]} ${d}, ${String(y).slice(2)}`;
}

const compactUsd = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const plainCount = new Intl.NumberFormat("en-US");

function formatCell(value: number, unit: string): string {
  if (unit === "usd") return `${value < 0 ? "-" : ""}$${compactUsd.format(Math.abs(value))}`;
  if (unit === "pct") return `${Math.round(value * 10) / 10}%`;
  if (unit === "months") return `${Math.round(value * 10) / 10} mo`;
  return plainCount.format(value);
}

// Latest vs prior point, as a rounded percent. Null when there is no pair or
// the prior value is zero.
function seriesDelta(series: LedgerSeriesView): number | null {
  const pts = series.points;
  if (pts.length < 2) return null;
  const latest = pts[pts.length - 1].value;
  const prior = pts[pts.length - 2].value;
  if (!prior) return null;
  return Math.round(((latest - prior) / Math.abs(prior)) * 100);
}

export function LedgerPanel({
  ledger,
  derived,
  dataQuality,
}: {
  ledger: LedgerSeriesView[];
  derived: DerivedRowView[];
  dataQuality: string[];
}) {
  if (ledger.length === 0) {
    return (
      <div className="border border-dashed border-black/25 px-5 py-12 text-center">
        <p className="mx-auto max-w-md text-sm leading-snug text-black/50">
          Nothing confirmed yet. Confirm figures from the Review tab and they appear here.
        </p>
      </div>
    );
  }

  // The union of the last 6 distinct as-of dates across every series.
  const cols = [...new Set(ledger.flatMap((s) => s.points.map((p) => p.asOf)))].sort().slice(-6);

  return (
    <div className="flex flex-col">
      <div className="overflow-x-auto border border-dashed border-black/25">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="border-b border-dashed border-black/25">
              <th
                className="px-4 py-2.5 text-left text-[10px] font-normal uppercase tracking-[0.25em] text-black/45"
                style={monoFont}
              >
                Metric
              </th>
              {cols.map((d) => (
                <th
                  key={d}
                  className="whitespace-nowrap px-3 py-2.5 text-right text-[10px] font-normal uppercase tracking-[0.15em] text-black/45 tabular-nums"
                  style={monoFont}
                >
                  {shortDate(d)}
                </th>
              ))}
              <th
                className="px-4 py-2.5 text-right text-[10px] font-normal uppercase tracking-[0.15em] text-black/45"
                style={monoFont}
              >
                Δ
              </th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((series) => {
              const byDate = new Map(series.points.map((p) => [p.asOf, p]));
              const delta = seriesDelta(series);
              return (
                <tr
                  key={series.metricKey}
                  className="border-b border-dashed border-black/15 last:border-b-0"
                >
                  <td className="whitespace-nowrap px-4 py-2 text-sm font-medium text-black">
                    {series.label}
                  </td>
                  {cols.map((col) => {
                    const point = byDate.get(col);
                    return point ? (
                      <td
                        key={col}
                        title={`${
                          point.enteredBy === "partner"
                            ? "Confirmed by a partner"
                            : "Entered automatically (policy)"
                        }${point.restated ? " · restated" : ""}`}
                        className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-black/80"
                        style={monoFont}
                      >
                        {formatCell(point.value, point.unit)}
                      </td>
                    ) : (
                      <td key={col} className="px-3 py-2 text-right text-black/25" style={monoFont}>
                        ·
                      </td>
                    );
                  })}
                  <td
                    className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-black/55"
                    style={monoFont}
                  >
                    {delta == null ? (
                      <span className="text-black/25">·</span>
                    ) : delta === 0 ? (
                      "0%"
                    ) : (
                      `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta)}%`
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {derived.length > 0 || dataQuality.length > 0 ? (
        <div className="mt-6 border-t border-dashed border-black/25 pt-4">
          <p
            className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            Computed from confirmed figures
          </p>
          {derived.map((d) => (
            <div
              key={d.label}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-dashed border-black/15 py-2 last:border-b-0"
            >
              <span className="text-sm text-black">{d.label}</span>
              <span className="text-sm tabular-nums text-black" style={monoFont}>
                {d.display}
              </span>
              <span className="text-xs text-black/45">{d.basis}</span>
              {d.asOf ? (
                <span className="ml-auto text-[10px] tabular-nums text-black/40" style={monoFont}>
                  {shortDate(d.asOf)}
                </span>
              ) : null}
            </div>
          ))}
          {dataQuality.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1">
              {dataQuality.map((line) => (
                <li key={line} className="text-xs leading-snug text-black/45">
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
