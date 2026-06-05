// Structured output contracts for the DD engine. Each specialist subagent emits a
// Findings object (claims must carry a source - Karpathy's grounding lever); the
// synthesis step emits a Report (the IC memo + the consolidated missing-inputs list).
// No optional fields: Groq strict json_schema requires every property present, so we
// use sentinels (empty arrays / "unknown") instead of optionals.

import { z } from "zod";

export const ClaimSchema = z.object({
  claim: z.string().describe("A specific, verifiable factual statement"),
  evidence: z
    .string()
    .describe("The verbatim quote, data point, or document passage supporting it"),
  source: z.string().describe("The URL or uploaded-document name this is grounded in"),
  confidence: z.enum(["high", "medium", "low"]),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const FindingsSchema = z.object({
  summary: z.string().describe("2-4 sentence synthesis of this workstream's conclusion"),
  assessment: z.enum(["strong", "adequate", "weak", "concerning", "unknown"]),
  claims: z.array(ClaimSchema).describe("Grounded findings, each with a source"),
  redFlags: z.array(z.string()).describe("Concrete risks/concerns surfaced (empty if none)"),
  openItems: z
    .array(z.string())
    .describe(
      "Material facts that only the company can supply and were NOT found in the documents or web (empty if none). Never fabricate these - list the gap.",
    ),
});
export type Findings = z.infer<typeof FindingsSchema>;

export const RiskSchema = z.object({
  risk: z.string(),
  mitigant: z.string().describe("A concrete mitigant or the open question to resolve it"),
  severity: z.enum(["high", "medium", "low"]),
});

export const MissingInputSchema = z.object({
  item: z.string().describe("The specific piece of information needed"),
  reason: z.string().describe("Why it matters / what it blocks"),
  workstream: z.string().describe("Which workstream needs it"),
});
export type MissingInput = z.infer<typeof MissingInputSchema>;

export const ReportSchema = z.object({
  recommendation: z.enum(["proceed", "pass", "more_diligence"]),
  oneLiner: z.string().describe("One-sentence description of the company"),
  thesis: z.string().describe("The core investment thesis in 2-3 crisp points"),
  sections: z
    .array(z.object({ heading: z.string(), body: z.string() }))
    .describe("The memo body, one entry per workstream (Market, Team, etc.)"),
  risks: z.array(RiskSchema).describe("Material risks paired with mitigants"),
  missingInputs: z
    .array(MissingInputSchema)
    .describe("Every material fact still needed from the company, consolidated across workstreams"),
});
export type Report = z.infer<typeof ReportSchema>;

// Adversarial verification: an independent skeptic re-checks the analysts' work.
export const VerificationSchema = z.object({
  overallConfidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence that the report's conclusion is well-supported"),
  concerns: z
    .array(z.object({ issue: z.string(), severity: z.enum(["high", "medium", "low"]) }))
    .describe("Weaknesses in the analysis: thin sourcing, shaky logic, over-optimism"),
  contradictions: z
    .array(z.string())
    .describe("Claims that conflict across workstreams or with the documents"),
  unsupportedClaims: z
    .array(z.string())
    .describe("Material claims not backed by a credible source"),
});
export type Verification = z.infer<typeof VerificationSchema>;

// The report as stored/rendered: the synthesized memo plus the verification pass.
export type StoredReport = Report & { verification?: Verification };
