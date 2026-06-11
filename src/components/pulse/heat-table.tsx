import Link from "next/link";
import { formatReceived } from "@/components/flow/inbound-format";
import { monoFont } from "@/lib/brand-styles";
import type { PulseCompanyRow } from "@/lib/pulse/queries";

// Shared column template so the sticky header and the link rows line up.
const GRID =
  "grid grid-cols-[minmax(170px,1.6fr)_minmax(84px,0.7fr)_minmax(96px,0.8fr)_minmax(96px,0.8fr)_minmax(96px,0.8fr)_minmax(92px,0.7fr)_minmax(150px,1.2fr)] items-center";

const HEADERS = [
  { label: "Company", align: "text-left" },
  { label: "Runway", align: "text-right" },
  { label: "Cash", align: "text-right" },
  { label: "Net burn", align: "text-right" },
  { label: "Revenue Δ", align: "text-right" },
  { label: "Last update", align: "text-right" },
  { label: "Flags", align: "text-left" },
] as const;

const SEVERITIES = ["critical", "warn", "watch"] as const;

const countBySeverity = (row: PulseCompanyRow, severity: (typeof SEVERITIES)[number]) =>
  row.flags.filter((f) => f.severity === severity).length;

// Urgency order: open critical flags desc, then runway asc (null last), then
// the stalest update first.
function compareRows(a: PulseCompanyRow, b: PulseCompanyRow): number {
  const byCritical = countBySeverity(b, "critical") - countBySeverity(a, "critical");
  if (byCritical !== 0) return byCritical;
  if (a.runwayMonths == null && b.runwayMonths != null) return 1;
  if (a.runwayMonths != null && b.runwayMonths == null) return -1;
  if (a.runwayMonths != null && b.runwayMonths != null && a.runwayMonths !== b.runwayMonths) {
    return a.runwayMonths - b.runwayMonths;
  }
  return (a.lastUpdateAt ?? "").localeCompare(b.lastUpdateAt ?? "");
}

const runwayLabel = (months: number) =>
  `${Number.isInteger(months) ? months : months.toFixed(1)} mo`;

// Empty cell placeholder. Never an em dash (banned in visible copy).
function Empty() {
  return <span className="text-black/25">·</span>;
}

// The heat list: every Pulse company, densest-signal columns, whole row links
// into the company workspace.
export function HeatTable({ companies }: { companies: PulseCompanyRow[] }) {
  const rows = [...companies].sort(compareRows);

  // The frame's single orange: only the shortest runway under 9 months.
  const shortRunways = rows
    .map((r) => r.runwayMonths)
    .filter((m): m is number => m != null && m < 9);
  const minRunway = shortRunways.length > 0 ? Math.min(...shortRunways) : null;
  const orangeId = minRunway == null ? null : rows.find((r) => r.runwayMonths === minRunway)?.id;

  // The frame's single purple: the most urgent row's band word, once.
  const purpleId = rows[0] && countBySeverity(rows[0], "critical") > 0 ? rows[0].id : null;

  return (
    <div>
      <div className="max-h-[calc(100dvh-16rem)] overflow-auto border border-dashed border-black/25 bg-background">
        <div className="min-w-[820px]">
          {/* Sticky mono header */}
          <div
            className={`${GRID} sticky top-0 z-10 border-b border-dashed border-black/25 bg-background`}
            style={monoFont}
          >
            {HEADERS.map((h) => (
              <span
                key={h.label}
                className={`px-3 py-2.5 text-[10px] uppercase tracking-[0.2em] text-black/45 ${h.align}`}
              >
                {h.label}
              </span>
            ))}
          </div>

          {rows.map((row) => (
            <Link
              key={row.id}
              href={`/pulse/${row.id}`}
              className={`${GRID} border-b border-dashed border-black/15 transition-colors last:border-b-0 hover:bg-black/[0.03]`}
            >
              <span className="truncate px-3 py-2.5 text-sm font-medium text-black">
                {row.name}
              </span>
              <span
                className={`px-3 py-2.5 text-right text-sm tabular-nums ${
                  row.id === orangeId ? "text-brand-orange" : "text-black"
                }`}
                style={monoFont}
              >
                {row.runwayMonths != null ? runwayLabel(row.runwayMonths) : <Empty />}
              </span>
              <span
                className="px-3 py-2.5 text-right text-sm text-black/70 tabular-nums"
                style={monoFont}
              >
                {row.cash ?? <Empty />}
              </span>
              <span
                className="px-3 py-2.5 text-right text-sm text-black/70 tabular-nums"
                style={monoFont}
              >
                {row.netBurn ?? <Empty />}
              </span>
              <span
                className="px-3 py-2.5 text-right text-sm text-black/70 tabular-nums"
                style={monoFont}
              >
                {row.revenueDeltaPct ?? <Empty />}
              </span>
              <span
                className="px-3 py-2.5 text-right text-sm text-black/60 tabular-nums"
                style={monoFont}
              >
                {row.lastUpdateAt ? formatReceived(row.lastUpdateAt) : <Empty />}
              </span>
              <span className="flex flex-wrap gap-1 px-3 py-2.5">
                {row.flags.length === 0 ? (
                  <Empty />
                ) : (
                  SEVERITIES.map((severity) => {
                    const count = countBySeverity(row, severity);
                    if (count === 0) return null;
                    return (
                      <span
                        key={severity}
                        className="inline-flex h-4 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55 tabular-nums"
                        style={monoFont}
                      >
                        {count}{" "}
                        <span
                          className={
                            severity === "critical" && row.id === purpleId
                              ? "ml-1 text-brand-purple"
                              : "ml-1"
                          }
                        >
                          {severity}
                        </span>
                      </span>
                    );
                  })
                )}
              </span>
            </Link>
          ))}
        </div>
      </div>
      <p className="mt-2 text-[10px] text-black/45" style={monoFont}>
        Ordered by implied runway, shortest first. Not a quality ranking.
      </p>
    </div>
  );
}
