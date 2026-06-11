// Extraction + structuring contracts for Terms Studio.
// - TERMS_JSON_SCHEMA: strict json_schema (constrained decoding) for the clause
//   extractor — every clause is a Cell whose value is a clause-specific object
//   mirroring NormalizedClauses, so coercion is field-by-field, never free-form.
// - Zod schemas: the low-effort structuring calls after deep-text passes
//   (explanations, critic), per the dd/schemas.ts convention.

import { z } from "zod";
import type { ClauseKey } from "./types";

// ---------------------------------------------------------------------------
// Strict JSON schema (Groq json_schema mode)
// ---------------------------------------------------------------------------

const STR = { type: ["string", "null"] };
const NUM = { type: ["number", "null"] };
const INT = { type: ["integer", "null"] };
const BOOL = { type: ["boolean", "null"] };
const STR_ARR = { type: ["array", "null"], items: { type: "string" } };

function valueObj(props: Record<string, unknown>): Record<string, unknown> {
  return {
    type: ["object", "null"],
    additionalProperties: false,
    required: Object.keys(props),
    properties: props,
  };
}

// The clause-specific raw value shapes (what the model fills in). These mirror
// NormalizedClauses; coerce.ts/norms.ts normalize() do the authoritative typing.
const VALUE_SCHEMAS: Record<ClauseKey, Record<string, unknown>> = {
  valuation_pre_money: valueObj({ usd: NUM }),
  valuation_post_money: valueObj({ usd: NUM }),
  liquidation_preference_multiple: valueObj({ multiple: NUM }),
  liquidation_preference_seniority: valueObj({ kind: STR }),
  participation: valueObj({ kind: STR }),
  participation_cap: valueObj({ multiple: NUM }),
  dividends: valueObj({ pct: NUM, cumulative: BOOL }),
  anti_dilution_type: valueObj({ kind: STR }),
  anti_dilution_carveouts: valueObj({
    employeePool: BOOL,
    mna: BOOL,
    equipment: BOOL,
    other: STR_ARR,
  }),
  option_pool: valueObj({ pct: NUM }),
  option_pool_timing: valueObj({ timing: STR }),
  vesting: valueObj({ years: INT, cliffMonths: INT, founderCreditMonths: INT }),
  acceleration: valueObj({ kind: STR, extraMonths: INT }),
  board_composition: valueObj({ founders: INT, investors: INT, independents: INT }),
  protective_provisions: valueObj({ items: STR_ARR, voting: STR }),
  drag_along: valueObj({ present: BOOL }),
  co_sale: valueObj({ present: BOOL }),
  rofr_pro_rata: valueObj({ present: BOOL, multipleOfProRata: NUM }),
  registration_rights: valueObj({ demand: BOOL, piggyback: BOOL, s3: BOOL }),
  information_rights: valueObj({ present: BOOL }),
  redemption_rights: valueObj({ present: BOOL, startYear: INT, adverseChangeTrigger: BOOL }),
  pay_to_play: valueObj({ present: BOOL }),
  no_shop: valueObj({ days: INT }),
  conditions_precedent: valueObj({ items: STR_ARR, icApprovalAfterSignature: BOOL }),
  legal_fees: valueObj({ capUsd: NUM }),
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
      sourceRef: { type: ["string", "null"] }, // section heading / page marker
    },
  };
}

// Deal metadata (header line + simulator seed). Same Cell discipline.
const META_KEYS = ["companyName", "investorName", "seriesLabel", "roundSizeUsd"] as const;
export type MetaKey = (typeof META_KEYS)[number];

const META_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [...META_KEYS],
  properties: {
    companyName: cellSchema(STR),
    investorName: cellSchema(STR),
    seriesLabel: cellSchema(STR),
    roundSizeUsd: cellSchema(NUM),
  },
};

const CLAUSE_PROPS = Object.fromEntries(
  (Object.keys(VALUE_SCHEMAS) as ClauseKey[]).map((k) => [k, cellSchema(VALUE_SCHEMAS[k])]),
);

export const TERMS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [...Object.keys(VALUE_SCHEMAS), "meta"],
  properties: { ...CLAUSE_PROPS, meta: META_SCHEMA },
};

export const TERMS_EXPECTED_KEYS = Object.keys(VALUE_SCHEMAS);

// ---------------------------------------------------------------------------
// Zod schemas for post-deep-text structuring (low effort, withGroqRetry)
// ---------------------------------------------------------------------------

export const ClauseExplanationsSchema = z.object({
  explanations: z
    .array(
      z.object({
        clauseKey: z.string().describe("One of the 25 clause taxonomy ids"),
        plainEnglish: z
          .string()
          .describe(
            "What this sheet actually says here, in plain English for a non-technical partner",
          ),
        whyItMatters: z.string().describe("Why this clause matters for this deal, concretely"),
        negotiationNote: z
          .string()
          .describe("One actionable negotiation pointer, grounded in the provided doctrine"),
      }),
    )
    .describe("One entry per clause provided in the input"),
});
export type ClauseExplanations = z.infer<typeof ClauseExplanationsSchema>;

export const TermsCriticSchema = z.object({
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence that the extraction and severity calls are correct"),
  challenges: z
    .array(
      z.object({
        clauseKey: z.string().describe("The clause taxonomy id being challenged"),
        issue: z.string().describe("The specific suspected misread or weakness"),
      }),
    )
    .describe("Clauses a careful counsel would re-read before relying on"),
});
export type TermsCritic = z.infer<typeof TermsCriticSchema>;
