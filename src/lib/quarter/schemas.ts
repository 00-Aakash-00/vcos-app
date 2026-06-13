// Extraction contracts for the Fund Terms Register (the terms/schemas.ts
// convention): every term is a Cell whose value is a term-specific object
// mirroring NormalizedTerms, so coercion is field-by-field, never free-form.
// Schemas are built PER EXTRACTION GROUP — the sectioner routes each group
// its own document window and the strict json_schema lists only that group's
// keys.

import type { TermKey } from "./lpa-norms";

const STR = { type: ["string", "null"] };
const NUM = { type: ["number", "null"] };
const INT = { type: ["integer", "null"] };
const BOOL = { type: ["boolean", "null"] };

function valueObj(props: Record<string, unknown>): Record<string, unknown> {
  return {
    type: ["object", "null"],
    additionalProperties: false,
    required: Object.keys(props),
    properties: props,
  };
}

const STEP_ENTRY = {
  type: "object",
  additionalProperties: false,
  required: ["from", "pct", "basis"],
  properties: {
    from: STR, // "investment_period_end" | ISO date
    pct: NUM,
    basis: STR,
  },
};

const VALUE_SCHEMAS: Record<TermKey, Record<string, unknown>> = {
  management_fee_rate: valueObj({ pct: NUM, basis: STR }),
  management_fee_step_down: valueObj({ schedule: { type: ["array", "null"], items: STEP_ENTRY } }),
  fee_offset: valueObj({ pct: NUM }),
  organizational_expense_cap: valueObj({ usd: NUM }),
  carried_interest_rate: valueObj({ pct: NUM }),
  preferred_return_hurdle: valueObj({ pct: NUM, compounding: STR }),
  waterfall_type: valueObj({ kind: STR }),
  gp_catch_up: valueObj({ present: BOOL, pct: NUM }),
  clawback: valueObj({ present: BOOL, interim: BOOL, escrowPct: NUM }),
  gp_commitment: valueObj({ pct: NUM, usd: NUM }),
  recycling: valueObj({ permitted: BOOL, capPctOfCommitments: NUM, windowYears: NUM }),
  investment_period: valueObj({ years: NUM, extensions: STR }),
  fund_term: valueObj({ years: NUM, extensions: STR }),
  successor_fund_restriction: valueObj({ present: BOOL }),
  key_man_provision: valueObj({ present: BOOL, consequence: STR }),
  no_fault_divorce: valueObj({ thresholdPct: NUM }),
  lpac: valueObj({ present: BOOL, size: INT }),
  indemnification_standard: valueObj({ text: STR }),
  reporting_obligations: valueObj({
    quarterlyDeadlineDays: INT,
    annualAuditedDeadlineDays: INT,
    k1Deadline: STR,
  }),
  valuation_policy: valueObj({ standard: STR }),
  mfn_clause: valueObj({ present: BOOL, scope: STR }),
  side_letter_fee_break: valueObj({ mgmtPctOverride: NUM, carryPctOverride: NUM }),
  excuse_rights: valueObj({ present: BOOL }),
  co_investment_rights: valueObj({ present: BOOL }),
};

function cellSchema(valueSchema: Record<string, unknown>): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["value", "status", "confidence", "evidence", "sourceRef"],
    properties: {
      value: valueSchema,
      status: { type: "string" }, // found | missing | inferred (verifier whitelists)
      confidence: { type: "number" },
      evidence: { type: ["string", "null"] },
      sourceRef: { type: ["string", "null"] },
    },
  };
}

/** Strict json_schema for one extraction group's keys. */
export function quarterJsonSchema(keys: TermKey[]): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: [...keys],
    properties: Object.fromEntries(keys.map((k) => [k, cellSchema(VALUE_SCHEMAS[k])])),
  };
}
