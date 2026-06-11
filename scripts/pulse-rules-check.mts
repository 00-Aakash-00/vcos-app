// Boundary checks for the Pulse rule engine: fire/no-fire on every threshold,
// missed-cycle date math, contradiction tolerance, fingerprint stability, and
// the observation-phrased copy lint (no advice words). Pure TS, no model, no
// network. Run: `pnpm dlx tsx scripts/pulse-rules-check.mts`.

const { evaluateRules, PULSE_RULES_VERSION } = await import("../src/lib/pulse/rules.ts");

let pass = 0;
let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
  );
  ok ? pass++ : fail++;
}

type Input = Parameters<typeof evaluateRules>[0];

const metric = (
  label: string,
  latest: { as_of: string; value: number } | null,
  prior: { as_of: string; value: number } | null = null,
) => ({
  label,
  unit: "usd",
  latest,
  prior,
  delta_abs: latest && prior ? latest.value - prior.value : null,
  delta_pct: latest && prior?.value ? (100 * (latest.value - prior.value)) / prior.value : null,
  points: (latest ? 1 : 0) + (prior ? 1 : 0),
  stale_days: null,
});

const base = (over: Partial<Input> = {}): Input => ({
  computed: {
    metrics: {},
    derived: [],
    net_burn: { value: null, source: "none", as_of: null },
    runway_months: null,
    data_quality: [],
    audit: {},
  },
  company: {
    status: "active",
    cadence: "monthly",
    cadenceDueDays: 45,
    lastUpdateAt: "2026-06-01T00:00:00Z",
  },
  review: { pending: 0, oldestPendingAt: null },
  restatements: [],
  now: "2026-06-10T00:00:00Z",
  ...over,
});

const fire = (input: Input, rule: string) => evaluateRules(input).filter((f) => f.ruleKey === rule);

// ---- runway_low -----------------------------------------------------------------------
const withRunway = (months: number | null): Input => {
  const i = base();
  if (i.computed) i.computed.runway_months = months;
  return i;
};
check("runway 12 -> no flag", fire(withRunway(12), "runway_low").length, 0);
check("runway 9 (boundary) -> no flag", fire(withRunway(9), "runway_low").length, 0);
check("runway 8.9 -> warn", fire(withRunway(8.9), "runway_low")[0]?.severity, "warn");
check("runway 6 (boundary) -> warn", fire(withRunway(6), "runway_low")[0]?.severity, "warn");
check("runway 5.9 -> critical", fire(withRunway(5.9), "runway_low")[0]?.severity, "critical");
check("runway unknown -> no flag", fire(withRunway(null), "runway_low").length, 0);
check(
  "runway fingerprint stable across drifting values",
  fire(withRunway(8), "runway_low")[0]?.fingerprint,
  fire(withRunway(7), "runway_low")[0]?.fingerprint,
);
check(
  "runway copy is observation-phrased",
  fire(withRunway(5), "runway_low")[0]?.copy,
  "Implied runway is 5 months at the current net burn.",
);

// ---- burn_spike -----------------------------------------------------------------------
const withBurn = (prior: number, latest: number): Input => {
  const i = base();
  if (i.computed) {
    i.computed.metrics.burn = metric(
      "Net burn",
      { as_of: "2026-05-31", value: latest },
      { as_of: "2026-04-30", value: prior },
    );
  }
  return i;
};
check(
  "burn 200k -> 290k (1.45x) no flag",
  fire(withBurn(200_000, 290_000), "burn_spike").length,
  0,
);
check(
  "burn 200k -> 300k (1.5x boundary) no flag",
  fire(withBurn(200_000, 300_000), "burn_spike").length,
  0,
);
check("burn 200k -> 310k (1.55x) fires", fire(withBurn(200_000, 310_000), "burn_spike").length, 1);
check(
  "burn copy states the rise",
  fire(withBurn(200_000, 400_000), "burn_spike")[0]?.copy,
  "Net burn rose 100% between 2026-04-30 and 2026-05-31.",
);
check("burn single point no flag", fire(base(), "burn_spike").length, 0);

// ---- headcount_drop --------------------------------------------------------------------
const withHc = (prior: number, latest: number): Input => {
  const i = base();
  if (i.computed) {
    i.computed.metrics.headcount = metric(
      "Headcount",
      { as_of: "2026-05-31", value: latest },
      { as_of: "2026-04-30", value: prior },
    );
  }
  return i;
};
check(
  "headcount 20 -> 17 (15% boundary) no flag",
  fire(withHc(20, 17), "headcount_drop").length,
  0,
);
check("headcount 20 -> 16 (20%) fires", fire(withHc(20, 16), "headcount_drop").length, 1);
check("headcount growth no flag", fire(withHc(14, 16), "headcount_drop").length, 0);

// ---- revenue_drop ----------------------------------------------------------------------
const withArr = (prior: number, latest: number): Input => {
  const i = base();
  if (i.computed) {
    i.computed.metrics.arr = metric(
      "ARR",
      { as_of: "2026-05-31", value: latest },
      { as_of: "2026-04-30", value: prior },
    );
  }
  return i;
};
check("arr -20% (boundary) no flag", fire(withArr(1_000_000, 800_000), "revenue_drop").length, 0);
check("arr -25% fires", fire(withArr(1_000_000, 750_000), "revenue_drop").length, 1);
check(
  "revenue_drop fingerprint carries the metric",
  fire(withArr(1_000_000, 700_000), "revenue_drop")[0]?.fingerprint,
  "revenue_drop:arr:2026-05-31",
);

// ---- missed_cycles ---------------------------------------------------------------------
// monthly cadence + 45 due days = 75-day cycle; flag after 2 cycles = 150 days.
check(
  "silent 149 days -> no flag",
  fire(
    base({
      company: {
        status: "active",
        cadence: "monthly",
        cadenceDueDays: 45,
        lastUpdateAt: "2026-01-12T00:00:00Z",
      },
      now: "2026-06-10T00:00:00Z",
    }),
    "missed_cycles",
  ).length,
  0,
);
check(
  "silent 151 days -> fires",
  fire(
    base({
      company: {
        status: "active",
        cadence: "monthly",
        cadenceDueDays: 45,
        lastUpdateAt: "2026-01-10T00:00:00Z",
      },
      now: "2026-06-10T00:00:00Z",
    }),
    "missed_cycles",
  ).length,
  1,
);
check(
  "quarterly cadence stretches the window (silent 200d, cycle 272d) -> no flag",
  fire(
    base({
      company: {
        status: "active",
        cadence: "quarterly",
        cadenceDueDays: 45,
        lastUpdateAt: "2025-11-22T00:00:00Z",
      },
      now: "2026-06-10T00:00:00Z",
    }),
    "missed_cycles",
  ).length,
  0,
);
check(
  "never-updated company (lastUpdateAt null) -> no flag (cold start is not silence)",
  fire(
    base({
      company: { status: "active", cadence: "monthly", cadenceDueDays: 45, lastUpdateAt: null },
    }),
    "missed_cycles",
  ).length,
  0,
);

// ---- contradiction ---------------------------------------------------------------------
const withRestatement = (oldValue: number, newValue: number): Input =>
  base({
    restatements: [
      {
        metricKey: "arr",
        asOf: "2026-04-30",
        oldValue,
        newValue,
        restatedAt: "2026-06-01T00:00:00Z",
      },
    ],
  });
check(
  "restated +4% (under tolerance) no flag",
  fire(withRestatement(1_000_000, 1_040_000), "contradiction").length,
  0,
);
check("restated +6% fires", fire(withRestatement(1_000_000, 1_060_000), "contradiction").length, 1);
check(
  "contradiction copy names metric and period",
  fire(withRestatement(1_000_000, 1_100_000), "contradiction")[0]?.copy,
  "The arr figure for 2026-04-30 was restated by 10%.",
);

// ---- review_backlog --------------------------------------------------------------------
check(
  "pending 6 days -> no flag",
  fire(base({ review: { pending: 3, oldestPendingAt: "2026-06-04T00:00:00Z" } }), "review_backlog")
    .length,
  0,
);
check(
  "pending 8 days -> fires",
  fire(base({ review: { pending: 3, oldestPendingAt: "2026-06-02T00:00:00Z" } }), "review_backlog")
    .length,
  1,
);
check(
  "zero pending never fires",
  fire(base({ review: { pending: 0, oldestPendingAt: "2026-05-01T00:00:00Z" } }), "review_backlog")
    .length,
  0,
);

// ---- paused/exited companies carry no flags ----------------------------------------------
{
  const i = withRunway(3);
  i.company.status = "exited";
  check("exited company yields no flags", evaluateRules(i).length, 0);
}

// ---- copy lint: observations, never advice -------------------------------------------------
{
  const everything: Input = base({
    review: { pending: 9, oldestPendingAt: "2026-05-01T00:00:00Z" },
    restatements: [
      {
        metricKey: "arr",
        asOf: "2026-04-30",
        oldValue: 1_000_000,
        newValue: 1_500_000,
        restatedAt: "2026-06-01T00:00:00Z",
      },
    ],
    company: {
      status: "active",
      cadence: "monthly",
      cadenceDueDays: 45,
      lastUpdateAt: "2025-12-01T00:00:00Z",
    },
  });
  if (everything.computed) {
    everything.computed.runway_months = 4;
    everything.computed.metrics.burn = metric(
      "Net burn",
      { as_of: "2026-05-31", value: 400_000 },
      { as_of: "2026-04-30", value: 200_000 },
    );
    everything.computed.metrics.headcount = metric(
      "Headcount",
      { as_of: "2026-05-31", value: 10 },
      { as_of: "2026-04-30", value: 16 },
    );
    everything.computed.metrics.arr = metric(
      "ARR",
      { as_of: "2026-05-31", value: 700_000 },
      { as_of: "2026-04-30", value: 1_000_000 },
    );
  }
  const flags = evaluateRules(everything);
  check("all seven rules can fire together", flags.length, 7);
  const ADVICE_RE =
    /\b(should|must|recommend|consider|urgent|act now|sell|raise|cut|bridge|write[- ]off)\b/i;
  check(
    "no flag copy contains advice words",
    flags.some((f) => ADVICE_RE.test(f.copy)),
    false,
  );
  const EM_DASH = /—/;
  check(
    "no flag copy contains em dashes",
    flags.some((f) => EM_DASH.test(f.copy)),
    false,
  );
  check("rules version pinned", PULSE_RULES_VERSION, "pulse-rules.2026-06");
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
