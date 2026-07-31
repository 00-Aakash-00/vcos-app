// The synthesis step: a "VC partner" assembles the IC memo from the specialist
// workstream findings. Grounded strictly in those findings (no new facts), and it
// aggregates every open item into one consolidated missingInputs list — the
// "ask the user for all the gaps at once" requirement.

import { generateObject } from "ai";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDeep } from "@/lib/clarity/text";
import { type Findings, type Report, ReportSchema } from "./schemas";

export interface WorkstreamResult {
  key: string;
  label: string;
  findings: Findings;
}

function findingsBlock(r: WorkstreamResult): string {
  const claims =
    r.findings.claims
      .map((c) => `  - ${c.claim} [${c.confidence}] (source: ${c.source}; evidence: ${c.evidence})`)
      .join("\n") || "  (none)";
  const flags = r.findings.redFlags.map((f) => `  - ${f}`).join("\n") || "  (none)";
  const open = r.findings.openItems.map((o) => `  - ${o}`).join("\n") || "  (none)";
  return `## ${r.label} (assessment: ${r.findings.assessment})\nSummary: ${r.findings.summary}\nClaims:\n${claims}\nRed flags:\n${flags}\nOpen items:\n${open}`;
}

function oneLinerFrom(companyContext: string): string {
  const line = companyContext.split("\n").find((l) => l.startsWith("One-liner:"));
  return line ? line.replace("One-liner:", "").trim() : "";
}

export async function synthesizeReport(opts: {
  companyContext: string;
  stage: string | null;
  results: WorkstreamResult[];
}): Promise<Report> {
  const blocks = opts.results.map(findingsBlock).join("\n\n");

  // Step 1 — write the full IC memo, pursuing MAX reasoning first then stepping
  // down (free text, so the high-effort tool-call leak can't break it). This is
  // where partnership-grade judgment, depth, and length come from.
  const memo = await generateDeepText({
    system:
      "You are a venture-capital partner writing the Investment Committee due-diligence memo from your analysts' workstream findings. Be decisive and specific. Base every factual statement strictly on the claims, sources, and evidence passages provided; do not invent facts or market numbers. If evidence is thin, say what is missing. Never call a fact verified, confirmed or checked unless the finding you are drawing from names the source that was retrieved, and carry that source into the memo; otherwise write that the founder or the deck asserts it. A partner will repeat these facts to the founder and to their LPs, so an asserted claim and a checked one must be tellable apart. Write in plain, active voice. Never use em dashes.",
    prompt: `INVESTMENT\n${opts.companyContext}\nStage: ${opts.stage ?? "unknown"}\n\nWORKSTREAM FINDINGS:\n${blocks}\n\nWrite the full, thorough IC memo: a clear recommendation (proceed / pass / more_diligence) with the 3-5 reasons; a one-liner; the investment thesis; one detailed section per workstream (Market, Team, Traction & Financials, Competition) grounded in that workstream's findings; the material risks each paired with a concrete mitigant or open question; and a consolidated list of every fact still needed from the company (aggregating the open items across all workstreams). Be exhaustive. Never use em dashes.`,
    maxOutputTokens: 32_000,
  });
  const memoText = memo.text || blocks;

  // Step 2 — structure the memo into the Report schema at HIGH effort with retry.
  // If gpt-oss still can't emit valid JSON, fall back to a structured report built
  // directly from the findings (the rich memo + per-workstream analysis are kept).
  try {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: ReportSchema,
        schemaName: "ic_memo",
        prompt: `Convert this Investment Committee memo into the structured object. Preserve its recommendation, thesis, sections (one per workstream, with full body text), risks+mitigants, and the consolidated list of facts still needed from the company (as missingInputs). Do not add new facts. Never use em dashes.\n\nMEMO:\n${memoText}`,
        maxOutputTokens: 16_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    return cleanDeep(object);
  } catch (e) {
    console.error(
      "[dd] memo structuring failed; building report from findings:",
      e instanceof Error ? e.message : e,
    );
    return cleanDeep({
      recommendation: "more_diligence",
      oneLiner: oneLinerFrom(opts.companyContext),
      thesis: memoText.slice(0, 1200),
      sections: opts.results.map((r) => ({ heading: r.label, body: r.findings.summary })),
      risks: opts.results.flatMap((r) =>
        r.findings.redFlags.map((f) => ({
          risk: f,
          mitigant: "See the workstream analysis for detail.",
          severity: "medium" as const,
        })),
      ),
      missingInputs: opts.results.flatMap((r) =>
        r.findings.openItems.map((o) => ({
          item: o,
          reason: "Needed to complete diligence.",
          workstream: r.label,
        })),
      ),
    });
  }
}
