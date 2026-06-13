// Runs the deterministic fund math in E2B (the ledger-math contract) and
// builds the fee windows from register-shaped terms. Zero LLM arithmetic:
// the python in py.ts is the only place pack numbers are born.

import { runPythonJson } from "@/lib/clarity/e2b";
import { FUND_MATH_PY } from "./py";
import { type FundMathInput, type FundMathOutput, QC_MATH_VERSION } from "./types";

/** Build contiguous fee windows from the base rate + an optional step-down.
 *  Pin (MATH_CONVENTIONS.md): a step-down dated D records the LAST day of
 *  the prior basis; the new rate begins D+1. */
export function buildFeeWindows(args: {
  firstCloseDate: string;
  baseAnnualPct: number;
  baseBasis: "committed" | "invested" | "net_invested";
  stepDown: {
    lastDayOfPriorBasis: string;
    annualPct: number;
    basis: "committed" | "invested" | "net_invested";
  } | null;
}): FundMathInput["fund"]["feeWindows"] {
  if (!args.stepDown) {
    return [
      {
        start: args.firstCloseDate,
        end: null,
        annualPct: args.baseAnnualPct,
        basis: args.baseBasis,
      },
    ];
  }
  const boundary = args.stepDown.lastDayOfPriorBasis;
  const next = new Date(`${boundary}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextIso = next.toISOString().slice(0, 10);
  return [
    {
      start: args.firstCloseDate,
      end: boundary,
      annualPct: args.baseAnnualPct,
      basis: args.baseBasis,
    },
    { start: nextIso, end: null, annualPct: args.stepDown.annualPct, basis: args.stepDown.basis },
  ];
}

export async function runFundMath(input: FundMathInput): Promise<FundMathOutput> {
  if ((input.fund.carry.waterfall as string) !== "european") {
    // The register records other conventions as recorded_not_modeled; the
    // assemble gate must never let them reach this input.
    throw new Error("fund-math computes the european (whole-fund) waterfall only");
  }
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  const code = `import json, base64\nINPUTS = json.loads(base64.b64decode("${payload}").decode())\n${FUND_MATH_PY}\nprint(json.dumps(compute(INPUTS)))`;
  const out = await runPythonJson<Omit<FundMathOutput, "mathVersion">>(code, {
    ensureNumpyFinancial: true,
    timeoutMs: 180_000,
  });
  return { ...out, mathVersion: QC_MATH_VERSION };
}
