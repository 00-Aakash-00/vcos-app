// Registry of valuation methods. Every input is a friendly, labeled field (dollars
// / percent / multiple / score / shares) — the UI never shows JSON. `toTemplateInputs`
// assembles the structured shapes the Python templates expect, and `coerce` parses
// the form strings (percent fields are entered as e.g. 12 and converted to 0.12).
// Stage guidance follows the research brief (pre-revenue -> Berkus/Scorecard/RFS;
// revenue -> VC method/comparables; B+ -> DCF/First Chicago).

export type Unit = "dollars" | "percent" | "multiple" | "shares" | "score" | "number";

export interface InputField {
  key: string;
  label: string;
  unit: Unit;
  required: boolean;
  hint?: string;
}

export interface ValuationMethod {
  key: string;
  label: string;
  blurb: string;
  stages: string[];
  inputs: InputField[];
}

export const STAGES = ["pre-seed", "seed", "series-a", "series-b+"] as const;

// Score scale shown as a friendly select (Risk Factor Summation).
export const SCORE_OPTIONS = [
  { value: 2, label: "Very low risk (+2)" },
  { value: 1, label: "Low risk (+1)" },
  { value: 0, label: "Neutral (0)" },
  { value: -1, label: "High risk (-1)" },
  { value: -2, label: "Very high risk (-2)" },
];

// Bill Payne standard weights (fixed; the user only enters comparison ratios).
const SCORECARD_WEIGHTS: Record<string, number> = {
  team: 0.3,
  opportunity: 0.25,
  product: 0.15,
  competition: 0.1,
  marketing: 0.1,
  need: 0.05,
  other: 0.05,
};

const dollars = (key: string, label: string, required = false): InputField => ({
  key,
  label,
  unit: "dollars",
  required,
});
const percent = (key: string, label: string, required = false, hint?: string): InputField => ({
  key,
  label,
  unit: "percent",
  required,
  hint,
});

export const VALUATION_METHODS: ValuationMethod[] = [
  {
    key: "berkus",
    label: "Berkus Method",
    blurb:
      "Pre-revenue rule of thumb: assign value to five risk-reduction milestones (max ~$2.5M).",
    stages: ["pre-seed", "seed"],
    inputs: [
      dollars("b_sound_idea", "Sound idea / basic value", true),
      dollars("b_prototype", "Prototype / working technology", true),
      dollars("b_team", "Quality management team", true),
      dollars("b_relationships", "Strategic relationships", true),
      dollars("b_rollout", "Product rollout / early sales", true),
    ],
  },
  {
    key: "scorecard",
    label: "Scorecard",
    blurb: "Adjust a regional average pre-money by how the company compares (1.0 = average).",
    stages: ["pre-seed", "seed"],
    inputs: [
      dollars("regional_avg", "Regional average pre-money", true),
      {
        key: "sc_team",
        label: "Management team (vs average)",
        unit: "multiple",
        required: true,
        hint: "1.25",
      },
      {
        key: "sc_opportunity",
        label: "Size of opportunity",
        unit: "multiple",
        required: true,
        hint: "1.5",
      },
      {
        key: "sc_product",
        label: "Product / technology",
        unit: "multiple",
        required: true,
        hint: "1.5",
      },
      {
        key: "sc_competition",
        label: "Competitive environment",
        unit: "multiple",
        required: true,
        hint: "1.0",
      },
      {
        key: "sc_marketing",
        label: "Marketing / sales",
        unit: "multiple",
        required: true,
        hint: "1.0",
      },
      {
        key: "sc_need",
        label: "Need for more investment",
        unit: "multiple",
        required: true,
        hint: "1.0",
      },
      { key: "sc_other", label: "Other factors", unit: "multiple", required: true, hint: "1.0" },
    ],
  },
  {
    key: "risk_factor_summation",
    label: "Risk Factor Summation",
    blurb: "Adjust a base pre-money up or down across twelve risk factors ($250k per point).",
    stages: ["pre-seed", "seed"],
    inputs: [
      dollars("base_value", "Base pre-money", true),
      { key: "rfs_management", label: "Management", unit: "score", required: true },
      { key: "rfs_stage", label: "Stage of the business", unit: "score", required: true },
      {
        key: "rfs_legislation",
        label: "Legislation / political risk",
        unit: "score",
        required: true,
      },
      { key: "rfs_manufacturing", label: "Manufacturing risk", unit: "score", required: true },
      { key: "rfs_sales", label: "Sales & marketing risk", unit: "score", required: true },
      { key: "rfs_funding", label: "Funding / capital risk", unit: "score", required: true },
      { key: "rfs_competition", label: "Competition risk", unit: "score", required: true },
      { key: "rfs_technology", label: "Technology risk", unit: "score", required: true },
      { key: "rfs_litigation", label: "Litigation risk", unit: "score", required: true },
      { key: "rfs_international", label: "International risk", unit: "score", required: true },
      { key: "rfs_reputation", label: "Reputation risk", unit: "score", required: true },
      { key: "rfs_exit", label: "Potential lucrative exit", unit: "score", required: true },
    ],
  },
  {
    key: "vc_method",
    label: "VC Method",
    blurb: "Back into today's value from an expected exit and a required return multiple.",
    stages: ["seed", "series-a", "series-b+"],
    inputs: [
      dollars("investment", "Investment amount", true),
      dollars("exit_value", "Expected exit value", true),
      {
        key: "roi",
        label: "Required return multiple",
        unit: "multiple",
        required: true,
        hint: "10",
      },
      percent("retention", "Ownership kept to exit", false, "70"),
    ],
  },
  {
    key: "multiple_valuation",
    label: "Market Multiple",
    blurb: "Apply a revenue / ARR / EBITDA multiple to the company's metric.",
    stages: ["seed", "series-a", "series-b+"],
    inputs: [
      dollars("metric", "Metric (e.g. ARR)", true),
      { key: "multiple", label: "Multiple", unit: "multiple", required: true, hint: "9" },
      dollars("net_debt", "Net debt", false),
    ],
  },
  {
    key: "first_chicago",
    label: "First Chicago",
    blurb:
      "Probability-weighted blend of upside, base, and downside scenarios (probabilities sum to 100%).",
    stages: ["series-a", "series-b+"],
    inputs: [
      dollars("upside_val", "Upside valuation", true),
      percent("upside_prob", "Upside probability", true, "25"),
      dollars("base_val", "Base valuation", true),
      percent("base_prob", "Base probability", true, "60"),
      dollars("down_val", "Downside valuation", true),
      percent("down_prob", "Downside probability", true, "15"),
    ],
  },
  {
    key: "dcf",
    label: "Discounted Cash Flow",
    blurb: "Present value of five years of free cash flow plus a terminal value.",
    stages: ["series-b+"],
    inputs: [
      dollars("fcf1", "Free cash flow, year 1", true),
      dollars("fcf2", "Free cash flow, year 2", true),
      dollars("fcf3", "Free cash flow, year 3", true),
      dollars("fcf4", "Free cash flow, year 4", true),
      dollars("fcf5", "Free cash flow, year 5", true),
      percent("wacc", "Discount rate (WACC)", true, "12"),
      percent("terminal_growth", "Terminal growth rate", false, "3"),
      dollars("net_debt", "Net debt", false),
    ],
  },
  {
    key: "safe_conversion",
    label: "SAFE / Note",
    blurb: "Convert a SAFE or note at the lower of cap price and discount price.",
    stages: ["pre-seed", "seed"],
    inputs: [
      dollars("investment", "SAFE / note amount", true),
      dollars("cap", "Valuation cap", false),
      percent("discount", "Discount", false, "20"),
      dollars("round_pps", "Priced-round price per share", false),
      {
        key: "cap_denominator_shares",
        label: "Pre-priced fully-diluted shares",
        unit: "shares",
        required: false,
      },
    ],
  },
  {
    key: "round_math",
    label: "Round Math",
    blurb: "Ownership, price per share, dilution, and the option-pool shuffle for a priced round.",
    stages: ["seed", "series-a", "series-b+"],
    inputs: [
      dollars("pre_money", "Pre-money valuation", true),
      dollars("investment", "Investment amount", true),
      {
        key: "pre_fd_shares",
        label: "Pre-round fully-diluted shares",
        unit: "shares",
        required: true,
      },
      percent("pool_pct", "New option pool (% of post)", false, "10"),
    ],
  },
];

export function getMethod(key: string): ValuationMethod | undefined {
  return VALUATION_METHODS.find((m) => m.key === key);
}

export function methodsForStage(stage: string | null): ValuationMethod[] {
  if (!stage) return VALUATION_METHODS;
  const s = stage.toLowerCase().replace(/\s+/g, "-");
  return VALUATION_METHODS.filter((m) => m.stages.some((st) => s.includes(st.replace("-", ""))));
}

// Required fields missing from the entered values (drives the "enter these" prompt).
export function missingInputs(
  method: ValuationMethod,
  values: Record<string, string>,
): InputField[] {
  return method.inputs.filter((i) => i.required && !values[i.key]?.trim());
}

// Parse a single form value to a number, converting percent fields to decimals.
function num(values: Record<string, string>, field: InputField): number | undefined {
  const raw = values[field.key];
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw.replace(/[$,%\s]/g, ""));
  if (!Number.isFinite(n)) return undefined;
  return field.unit === "percent" ? n / 100 : n;
}

// Assemble the exact inputs each Python template expects from the friendly values.
export function toTemplateInputs(
  methodKey: string,
  values: Record<string, string>,
): Record<string, unknown> {
  const method = getMethod(methodKey);
  if (!method) return {};
  const v = (key: string): number | undefined => {
    const field = method.inputs.find((f) => f.key === key);
    return field ? num(values, field) : undefined;
  };
  const put = (obj: Record<string, unknown>, key: string, val: number | undefined) => {
    if (val !== undefined) obj[key] = val;
  };

  switch (methodKey) {
    case "berkus":
      return {
        factors: {
          sound_idea: v("b_sound_idea") ?? 0,
          prototype: v("b_prototype") ?? 0,
          quality_team: v("b_team") ?? 0,
          relationships: v("b_relationships") ?? 0,
          rollout: v("b_rollout") ?? 0,
        },
      };
    case "scorecard":
      return {
        regional_avg: v("regional_avg") ?? 0,
        comparisons: {
          team: v("sc_team") ?? 1,
          opportunity: v("sc_opportunity") ?? 1,
          product: v("sc_product") ?? 1,
          competition: v("sc_competition") ?? 1,
          marketing: v("sc_marketing") ?? 1,
          need: v("sc_need") ?? 1,
          other: v("sc_other") ?? 1,
        },
        weights: SCORECARD_WEIGHTS,
      };
    case "risk_factor_summation":
      return {
        base_value: v("base_value") ?? 0,
        scores: {
          management: v("rfs_management") ?? 0,
          stage: v("rfs_stage") ?? 0,
          legislation: v("rfs_legislation") ?? 0,
          manufacturing: v("rfs_manufacturing") ?? 0,
          sales: v("rfs_sales") ?? 0,
          funding: v("rfs_funding") ?? 0,
          competition: v("rfs_competition") ?? 0,
          technology: v("rfs_technology") ?? 0,
          litigation: v("rfs_litigation") ?? 0,
          international: v("rfs_international") ?? 0,
          reputation: v("rfs_reputation") ?? 0,
          exit: v("rfs_exit") ?? 0,
        },
      };
    case "first_chicago":
      return {
        scenarios: [
          [v("upside_val") ?? 0, v("upside_prob") ?? 0],
          [v("base_val") ?? 0, v("base_prob") ?? 0],
          [v("down_val") ?? 0, v("down_prob") ?? 0],
        ],
      };
    case "dcf": {
      const fcfs = ["fcf1", "fcf2", "fcf3", "fcf4", "fcf5"]
        .map((k) => v(k))
        .filter((n): n is number => n !== undefined);
      const out: Record<string, unknown> = { fcfs, wacc: v("wacc") ?? 0 };
      put(out, "terminal_growth", v("terminal_growth"));
      put(out, "net_debt", v("net_debt"));
      return out;
    }
    case "vc_method": {
      const out: Record<string, unknown> = {
        investment: v("investment") ?? 0,
        exit_value: v("exit_value") ?? 0,
        roi: v("roi") ?? 1,
      };
      put(out, "retention", v("retention"));
      return out;
    }
    case "multiple_valuation": {
      const out: Record<string, unknown> = {
        metric: v("metric") ?? 0,
        multiple: v("multiple") ?? 0,
      };
      put(out, "net_debt", v("net_debt"));
      return out;
    }
    case "safe_conversion": {
      const out: Record<string, unknown> = { investment: v("investment") ?? 0 };
      put(out, "cap", v("cap"));
      put(out, "discount", v("discount"));
      put(out, "round_pps", v("round_pps"));
      put(out, "cap_denominator_shares", v("cap_denominator_shares"));
      return out;
    }
    case "round_math": {
      const out: Record<string, unknown> = {
        pre_money: v("pre_money") ?? 0,
        investment: v("investment") ?? 0,
        pre_fd_shares: v("pre_fd_shares") ?? 0,
      };
      put(out, "pool_pct", v("pool_pct"));
      return out;
    }
    default:
      return {};
  }
}
