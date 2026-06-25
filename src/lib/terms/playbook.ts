// The negotiation playbook pipeline (run kind 'playbook'): strategize ->
// red_team x2 (parallel, distinct lenses) -> synthesize. Grounded ONLY in the
// Venture Deals doctrine, the verified clause flags (with the book's per-clause
// counters), and the deterministic simulator narratives; the model argues
// strategy, never invents numbers or norms.

import { generateObject } from "ai";
import { z } from "zod";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDeep } from "@/lib/clarity/text";
import { formatClauseValue } from "./format";
import { clauseDef, NEGOTIATION_DOCTRINE, SEVERITY_LABELS } from "./norms";
import type { TermSheetClauseRow } from "./queries";

export const PlaybookSchema = z.object({
  threePriorities: z
    .array(z.object({ priority: z.string(), why: z.string() }))
    .describe("The at-most-three terms worth real capital in this negotiation, with why"),
  batna: z
    .string()
    .describe("The walk-away frame for this deal, one short paragraph in plain English"),
  trades: z
    .array(z.object({ give: z.string(), get: z.string(), why: z.string() }))
    .describe("Concrete give/get trades, noise traded for core terms"),
  counterScripts: z
    .array(
      z.object({
        clauseKey: z.string().describe("The flagged clause id this script answers"),
        theirLikelyAsk: z.string().describe("How the other side will defend the term"),
        ourResponse: z.string().describe("The exact thing to say back, quotable out loud"),
      }),
    )
    .describe("One script per flagged clause"),
  archetypePlays: z
    .array(z.object({ archetype: z.string(), play: z.string() }))
    .describe(
      "How to adjust if the counterparty is a bully / nice guy / technocrat / wimp / curmudgeon",
    ),
});
export type Playbook = z.infer<typeof PlaybookSchema>;

function flaggedDigest(clauses: TermSheetClauseRow[]): string {
  const flagged = clauses.filter((c) => c.severity !== "ok");
  if (flagged.length === 0) return "(no off-market terms; the sheet is clean)";
  return flagged
    .map((c) => {
      const def = clauseDef(c.clauseKey);
      return [
        `## ${c.clauseKey} (${def.label}) · ${SEVERITY_LABELS[c.severity]}${c.walkAway ? " · consider walking" : ""}`,
        `this sheet: ${formatClauseValue(c.clauseKey, c.normalized)}`,
        `verified evidence: ${c.cell.evidence ?? "(no quoted evidence; treat this clause as weakly supported)"}`,
        `source ref: ${c.cell.sourceRef ?? "(not stated)"}`,
        `market norm: ${def.norm}`,
        `the book's counter: ${def.counterPlay}`,
        c.explanation ? `analysis note: ${c.explanation}` : null,
      ].join("\n");
    })
    .join("\n\n");
}

const PLAYBOOK_GROUNDING =
  "Ground every statement ONLY in the provided deal line, verified flagged-clause evidence, deterministic economics, and doctrine. Do not invent outside leverage, customer traction, financing pressure, fundraising alternatives, counterparty motives, market heat, timelines, or unstated relationship dynamics. If bargaining power is not evidenced, say the play relies on clause fairness and economics only.";

export interface PlaybookStepIO {
  runStep: <T>(
    step: string,
    title: string,
    fn: () => Promise<{ findings: T; summary?: string; tokens?: number }>,
  ) => Promise<T>;
}

export async function executePlaybook(ctx: {
  clauses: TermSheetClauseRow[];
  dealLine: string;
  simLines: string[];
  io: PlaybookStepIO;
}): Promise<Playbook> {
  const { clauses, dealLine, simLines, io } = ctx;
  const digest = flaggedDigest(clauses);
  const simBlock = simLines.length
    ? `\n\nDETERMINISTIC ECONOMICS (computed, trustworthy):\n${simLines.map((l) => `- ${l}`).join("\n")}`
    : "";

  // 1. Strategize (high effort).
  const strategy = await io.runStep("strategize", "Strategy draft", async () => {
    const { text, tokens } = await generateDeepText({
      system: `You are a veteran venture negotiator preparing a partner for a term sheet negotiation. ${PLAYBOOK_GROUNDING} Never invent norms or numbers. Plain English, conversational but precise, no headings, no lists of more than five items. Do not use em dashes.`,
      prompt: `DOCTRINE\n${NEGOTIATION_DOCTRINE}\n\nDEAL\n${dealLine}\n\nFLAGGED TERMS\n${digest}${simBlock}\n\nLay out the negotiation: the at-most-three priorities worth real capital, the walk-away frame, the trades (what noise we concede for what core movement), what to say when they defend each flagged term, and how to adapt to the negotiator across the table. If a point depends on facts not present above, name it as a diligence gap instead of using it. Under 600 words.`,
      maxOutputTokens: 16_000,
    });
    if (!text.trim()) throw new Error("Strategy generation returned nothing.");
    return { findings: { text }, summary: "Strategy drafted.", tokens };
  });

  // 2. Two independent red-team passes, distinct lenses, in parallel.
  const [counselAttack, partnerAttack] = await Promise.all([
    io.runStep("red_team_counsel", "Red team · their counsel", async () => {
      const { text, tokens } = await generateDeepText({
        system: `You are the OTHER side's counsel. Attack this negotiation plan using only the provided deal line and flagged terms: where will it be countered, which asks will be laughed off, which market-standard claims will they throw back, and which bargaining-power assumptions lack evidence. Be specific and brutal, but do not invent facts. Plain English. Do not use em dashes.`,
        prompt: `THE DEAL\n${dealLine}\n\nFLAGGED TERMS\n${digest}\n\nGROUNDING RULE\n${PLAYBOOK_GROUNDING}\n\nTHEIR PLAN\n${(strategy as { text: string }).text}\n\nList the five strongest counters you would run against this plan.`,
        maxOutputTokens: 8_000,
      });
      return { findings: { text }, summary: "Opposing counsel heard.", tokens };
    }),
    io.runStep("red_team_partner", "Red team · skeptical partner", async () => {
      const { text, tokens } = await generateDeepText({
        system:
          "You are a skeptical senior partner at the SAME fund reviewing a colleague's negotiation plan before the call. Find what is wrong on OUR side: unsupported bargaining-power assumptions, trades that give away too much, priorities that are actually noise, and relationship damage being underpriced. Use only the provided facts. Plain English. Do not use em dashes.",
        prompt: `THE DEAL\n${dealLine}\n\nFLAGGED TERMS\n${digest}${simBlock}\n\nGROUNDING RULE\n${PLAYBOOK_GROUNDING}\n\nTHE PLAN\n${(strategy as { text: string }).text}\n\nWhat would you fix before this plan walks into the room? Five points, concrete.`,
        maxOutputTokens: 8_000,
      });
      return { findings: { text }, summary: "Internal skeptic heard.", tokens };
    }),
  ]);

  // 3. Synthesize into the structured playbook (low effort; structuring only).
  return io.runStep("synthesize", "Final playbook", async () => {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: PlaybookSchema,
        schemaName: "negotiation_playbook",
        prompt: `Merge this negotiation plan and the two red-team critiques into the final structured playbook. Where a critique exposed a weakness, fix the plan rather than repeating it. ${PLAYBOOK_GROUNDING} counterScripts must use the clause ids from the flagged terms. Keep every entry quotable out loud in a real negotiation; plain English; no em dashes.\n\nFLAGGED TERMS\n${digest}\n\nPLAN\n${(strategy as { text: string }).text}\n\nTHEIR COUNSEL'S ATTACK\n${(counselAttack as { text: string }).text}\n\nTHE SKEPTICAL PARTNER'S FIXES\n${(partnerAttack as { text: string }).text}`,
        maxOutputTokens: 12_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("medium", "hidden"),
      }),
    );
    const playbook = cleanDeep(object);
    return {
      findings: playbook,
      summary: `${playbook.counterScripts.length} counter script(s), ${playbook.trades.length} trade(s).`,
    };
  });
}
