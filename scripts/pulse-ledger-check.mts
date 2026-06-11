// Worked examples for the Pulse E2B ledger math (live sandbox) plus the pure
// fingerprint/collapse helpers. Every number asserted here was computed by
// hand. Run: `pnpm dlx tsx scripts/pulse-ledger-check.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { runLedgerMath } = await import("../src/lib/pulse/ledger-math.ts");
const { collapseLedger, ledgerFingerprint } = await import("../src/lib/pulse/compute.ts");

let pass = 0;
let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
  );
  ok ? pass++ : fail++;
}

const usd = (
  label: string,
  points: { as_of: string; value: number }[],
  kind = "point_in_time",
) => ({
  unit: "usd" as const,
  kind: kind as "point_in_time" | "flow",
  direction: "up" as const,
  label,
  points,
});

// ---- full house: ARR + burn + cash + headcount --------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      arr: usd("ARR", [
        { as_of: "2026-03-31", value: 1_000_000 },
        { as_of: "2026-04-30", value: 1_200_000 },
        { as_of: "2026-05-31", value: 1_320_000 },
      ]),
      burn: usd(
        "Net burn",
        [
          { as_of: "2026-04-30", value: 180_000 },
          { as_of: "2026-05-31", value: 210_000 },
        ],
        "flow",
      ),
      cash: usd("Cash", [{ as_of: "2026-05-31", value: 2_600_000 }]),
      headcount: {
        unit: "count" as const,
        kind: "point_in_time" as const,
        direction: "up" as const,
        label: "Headcount",
        points: [
          { as_of: "2026-04-30", value: 14 },
          { as_of: "2026-05-31", value: 16 },
        ],
      },
    },
  });

  check("arr latest", out.metrics.arr.latest, { as_of: "2026-05-31", value: 1_320_000 });
  check("arr prior", out.metrics.arr.prior, { as_of: "2026-04-30", value: 1_200_000 });
  check("arr delta abs", out.metrics.arr.delta_abs, 120_000);
  check("arr delta pct", out.metrics.arr.delta_pct, 10);
  check("arr points", out.metrics.arr.points, 3);
  check("arr stale days (May 31 -> Jun 10)", out.metrics.arr.stale_days, 10);
  check("burn reported wins", out.net_burn, {
    value: 210_000,
    source: "reported",
    as_of: "2026-05-31",
  });
  // runway = 2,600,000 / 210,000 = 12.380952... -> 12.4
  check("implied runway", out.runway_months, 12.4);
  check(
    "derived: implied runway present with basis",
    out.derived.find((d) => d.key === "implied_runway")?.basis,
    "cash ÷ net burn",
  );
  check("audit: arr display", out.audit.arr, "$1.3M");
  check("audit: burn display", out.audit.net_burn, "$210k");
  check("audit: runway display", out.audit.implied_runway, "12 months");
  check("audit: arr delta pct display", out.audit.arr_delta_pct, "10%");
  check("audit: headcount display", out.audit.headcount, "16");
  check(
    "quality: single-point cash noted",
    out.data_quality.some((q) => q.includes("Cash") && q.includes("single")),
    true,
  );
}

// ---- burn derived from cash delta -----------------------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      cash: usd("Cash", [
        { as_of: "2026-04-30", value: 3_100_000 },
        { as_of: "2026-05-31", value: 2_870_000 },
      ]),
    },
  });
  // (3,100,000 - 2,870,000) * 30 / 31 days = 222,580.645... -> 222580.65
  check("derived burn rate", out.net_burn.value, 222_580.65);
  check("derived burn source", out.net_burn.source, "derived_from_cash");
  // runway = 2,870,000 / 222,580.65 = 12.894... -> 12.9
  check("runway off derived burn", out.runway_months, 12.9);
  check(
    "quality: derived burn noted",
    out.data_quality.some((q) => q.includes("change in cash")),
    true,
  );
}

// ---- growing cash = zero burn, no runway division ------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      cash: usd("Cash", [
        { as_of: "2026-04-30", value: 2_000_000 },
        { as_of: "2026-05-31", value: 2_400_000 },
      ]),
    },
  });
  check("growing cash reads zero burn", out.net_burn.value, 0);
  check("zero burn yields no runway figure", out.runway_months, null);
}

// ---- ARR run rate derived from MRR ----------------------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      mrr: usd("MRR", [{ as_of: "2026-05-31", value: 103_000 }]),
    },
  });
  const rr = out.derived.find((d) => d.key === "arr_run_rate");
  check("arr run rate = mrr x 12", rr?.value, 1_236_000);
  check("arr run rate basis labeled", rr?.basis, "MRR × 12");
  check("audit: run rate display", out.audit.arr_run_rate, "$1.2M");
}

// ---- missing-cash + single metric edge ------------------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      headcount: {
        unit: "count" as const,
        kind: "point_in_time" as const,
        direction: "up" as const,
        label: "Headcount",
        points: [{ as_of: "2026-01-31", value: 12 }],
      },
    },
  });
  check("no burn at all", out.net_burn.source, "none");
  check("no runway", out.runway_months, null);
  check(
    "quality: stale point noted (Jan -> Jun = 130 days)",
    out.data_quality.some((q) => q.includes("130 days")),
    true,
  );
  check(
    "quality: missing cash noted",
    out.data_quality.some((q) => q.includes("No confirmed cash")),
    true,
  );
}

// ---- display rounding rules -----------------------------------------------------------
{
  const out = await runLedgerMath({
    today: "2026-06-10",
    metrics: {
      cash: usd("Cash", [{ as_of: "2026-05-31", value: 947_500 }]),
      arr: usd("ARR", [{ as_of: "2026-05-31", value: 12_460_000 }]),
      churn_pct: {
        unit: "pct" as const,
        kind: "flow" as const,
        direction: "down" as const,
        label: "Churn",
        points: [{ as_of: "2026-05-31", value: 1.6 }],
      },
    },
  });
  check("usd below $1M rounds to $10k steps", out.audit.cash, "$950k");
  check("usd above $1M rounds to 0.1M steps", out.audit.arr, "$12.5M");
  check("pct rounds to whole points", out.audit.churn_pct, "2%");
}

// ---- pure helpers: collapse + fingerprint ---------------------------------------------
{
  const rows = [
    {
      id: "a",
      metric_key: "arr",
      as_of: "2026-04-30",
      value: 1_200_000,
      unit: "usd",
      supersedes_entry_id: null,
      entered_at: "2026-05-01T00:00:00Z",
    },
    {
      id: "b",
      metric_key: "arr",
      as_of: "2026-04-30",
      value: 1_250_000,
      unit: "usd",
      supersedes_entry_id: "a",
      entered_at: "2026-06-01T00:00:00Z",
    },
    {
      id: "c",
      metric_key: "cash",
      as_of: "2026-04-30",
      value: 2_000_000,
      unit: "usd",
      supersedes_entry_id: null,
      entered_at: "2026-05-01T00:00:00Z",
    },
  ];
  const { live, restatements } = collapseLedger(rows);
  check("collapse keeps the superseding row", live.map((r) => r.id).sort(), ["b", "c"]);
  check("collapse records the restatement", restatements, [
    {
      metricKey: "arr",
      asOf: "2026-04-30",
      oldValue: 1_200_000,
      newValue: 1_250_000,
      restatedAt: "2026-06-01T00:00:00Z",
    },
  ]);
  const fp1 = ledgerFingerprint(live);
  const fp2 = ledgerFingerprint([...live].reverse());
  check("fingerprint is order-independent", fp1 === fp2, true);
  const fp3 = ledgerFingerprint(live.slice(0, 1));
  check("fingerprint moves with content", fp1 === fp3, false);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
