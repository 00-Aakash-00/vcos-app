// The drafting pipeline (run kind 'draft'): position -> clauses -> self_review
// -> author. The clause VALUES are assembled in CODE from the norms module's
// vcDefaults plus deal-derived valuation (predatory values are unrepresentable
// by construction); the model only writes the posture memo, the per-clause
// rationales, and the document prose. A pure-TS self_review gate re-runs
// assess() over every drafted value and refuses to publish anything worse than
// "worth knowing" (the fixture-12 contract is zero red flags; this exceeds it).

import type { SupabaseClient } from "@supabase/supabase-js";
import { generateObject } from "ai";
import { z } from "zod";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { authorDocument } from "@/lib/clarity/docgen/author";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import type { Database, Json } from "@/lib/supabase/database.types";
import { formatClauseValue } from "./format";
import { clauseDef, NEGOTIATION_DOCTRINE, NORMS_VERSION } from "./norms";
import type { ClauseKey, NormalizedClauses, TermSheetSummary } from "./types";
import { CLAUSE_KEYS } from "./types";

type Svc = SupabaseClient<Database>;

export interface DraftSeeds {
  checkSizeUsd?: number | null;
  targetOwnershipPct?: number | null;
  companyName?: string | null;
  investorName?: string | null;
  stageLabel?: string | null;
}

interface CounterClause {
  clauseKey: ClauseKey;
  normalized: Record<string, unknown> | null;
  severity: string;
}

type DraftValues = Partial<Record<ClauseKey, NormalizedClauses[ClauseKey]>>;

// Assemble the drafted clause values in code. Structure comes from vcDefaults;
// price comes from the countered sheet (counter on structure, keep their price)
// or from the seeds (post = check / ownership).
export function deriveDraftValues(counter: CounterClause[] | null, seeds: DraftSeeds): DraftValues {
  const values: DraftValues = {};
  for (const key of CLAUSE_KEYS) {
    const d = clauseDef(key);
    if (d.vcDefault !== null) values[key] = d.vcDefault;
  }

  const counterBy = new Map((counter ?? []).map((c) => [c.clauseKey, c.normalized]));
  const pre = counterBy.get("valuation_pre_money") as { usd?: number } | null | undefined;
  const post = counterBy.get("valuation_post_money") as { usd?: number } | null | undefined;
  if (typeof pre?.usd === "number") values.valuation_pre_money = { usd: pre.usd };
  if (typeof post?.usd === "number") values.valuation_post_money = { usd: post.usd };

  if (
    values.valuation_post_money === undefined &&
    seeds.checkSizeUsd &&
    seeds.targetOwnershipPct &&
    seeds.targetOwnershipPct > 0 &&
    seeds.targetOwnershipPct < 100
  ) {
    const postUsd = Math.round(seeds.checkSizeUsd / (seeds.targetOwnershipPct / 100));
    values.valuation_post_money = { usd: postUsd };
    values.valuation_pre_money = { usd: postUsd - seeds.checkSizeUsd };
  }

  // Keep the countered pool size when it was within norms (a counter fights the
  // structure, not every number); otherwise the 15% default stands.
  const pool = counterBy.get("option_pool") as { pct?: number } | null | undefined;
  if (typeof pool?.pct === "number" && pool.pct >= 10 && pool.pct <= 20) {
    values.option_pool = { pct: pool.pct };
  }

  return values;
}

// Pure-TS publication gate: every drafted value must assess ok or info.
export function selfReview(
  values: DraftValues,
): { ok: true } | { ok: false; violations: string[] } {
  const violations: string[] = [];
  for (const key of Object.keys(values) as ClauseKey[]) {
    const v = values[key];
    if (v === undefined) continue;
    const a = clauseDef(key).assess(v as never);
    if (a.severity === "caution" || a.severity === "red_flag" || a.walkAway) {
      violations.push(`${key}: ${a.note}`);
    }
  }
  return violations.length ? { ok: false, violations } : { ok: true };
}

const RationalesSchema = z.object({
  items: z
    .array(
      z.object({
        clauseKey: z.string().describe("One of the provided clause ids"),
        rationale: z
          .string()
          .describe(
            "One or two sentences: why this position, in plain English for the counterparty",
          ),
      }),
    )
    .describe("One entry per provided clause"),
});

function clauseTable(values: DraftValues): string {
  return (Object.keys(values) as ClauseKey[])
    .map((key) => {
      const def = clauseDef(key);
      return `- ${key} (${def.label}): ${formatClauseValue(key, values[key])} [norm: ${def.norm}]`;
    })
    .join("\n");
}

export interface DraftStepIO {
  runStep: <T>(
    step: string,
    title: string,
    fn: () => Promise<{ findings: T; summary?: string; tokens?: number }>,
  ) => Promise<T>;
}

interface DraftContext {
  svc: Svc;
  sheetId: string;
  counter: CounterClause[] | null;
  counterTitle: string | null;
  seeds: DraftSeeds;
  thesisLine: string | null;
  io: DraftStepIO;
}

// Execute the draft pipeline for an issued sheet. Caller (orchestrate) owns run
// claiming and terminal status; this owns the steps and the sheet contents.
export async function executeDraft(ctx: DraftContext): Promise<void> {
  const { svc, sheetId, counter, counterTitle, seeds, thesisLine, io } = ctx;

  // 1. Position memo (model prose; skipped for a fully cold start).
  const position = await io.runStep("position", "Negotiation position", async () => {
    const haveContext = Boolean(counter?.length || thesisLine || seeds.stageLabel);
    if (!haveContext) {
      return {
        findings: {
          text: "Standard opening posture: clean economics (1x non-participating, broad-based weighted average), a balanced board, and no structure that needs apologizing for later.",
        },
        summary: "Standard posture (no prior context).",
      };
    }
    const counterDigest = (counter ?? [])
      .filter((c) => c.severity === "caution" || c.severity === "red_flag")
      .map((c) => `- ${c.clauseKey}: ${JSON.stringify(c.normalized)} (${c.severity})`)
      .join("\n");
    const { text, tokens } = await generateDeepText({
      system:
        "You are a venture partner setting the negotiation posture for a term sheet your fund is about to issue. Ground yourself ONLY in the provided doctrine and context. Plain English, no JSON, no headings. Do not use em dashes.",
      prompt: `DOCTRINE\n${NEGOTIATION_DOCTRINE}\n\nCONTEXT\n${thesisLine ?? "(no thesis on file)"}\n${seeds.stageLabel ? `Stage: ${seeds.stageLabel}` : ""}\n${counterTitle ? `Countering: ${counterTitle}` : ""}\n${counterDigest ? `Off-market terms in their sheet:\n${counterDigest}` : ""}\n\nWrite a tight posture memo (under 200 words): what we hold, what we trade, what we strike, and the tone to take.`,
      maxOutputTokens: 8_000,
    });
    return {
      findings: { text: sanitizeModelText(cleanDashes(text)) },
      summary: "Posture set.",
      tokens,
    };
  });

  // 2. Clause values (code) + rationales (model).
  const drafted = await io.runStep("clauses", "Clause positions", async () => {
    const values = deriveDraftValues(counter, seeds);
    let rationales = new Map<string, string>();
    try {
      const { object } = await withGroqRetry(() =>
        generateObject({
          model: ddModel,
          schema: RationalesSchema,
          schemaName: "draft_rationales",
          prompt: `A venture fund is issuing this term sheet. For EACH clause below, write a one-or-two-sentence rationale the partner can say out loud to the founder: why this position, in plain English, consistent with the posture. Never invent different values.\n\nPOSTURE\n${(position as { text: string }).text}\n\nCLAUSES\n${clauseTable(values)}`,
          maxOutputTokens: 12_000,
          maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
          providerOptions: groqOptions("medium", "hidden"),
        }),
      );
      rationales = new Map(
        object.items.map((i) => [i.clauseKey, sanitizeModelText(cleanDashes(i.rationale))]),
      );
    } catch (e) {
      console.error("[terms] draft rationales failed; defaults stand:", e);
    }
    return {
      findings: { values, rationales: Object.fromEntries(rationales) },
      summary: `${Object.keys(values).length} clause positions set.`,
    };
  });

  // 3. Self-review gate (pure TS; an invariant, not a hope).
  await io.runStep("self_review", "Self review against the norms", async () => {
    const verdict = selfReview(drafted.values);
    if (!verdict.ok) {
      throw new Error(`Draft failed its own benchmark: ${verdict.violations.join("; ")}`);
    }
    return { findings: { ok: true }, summary: "Every position at or near market standard." };
  });

  // 4. Author the document; persist clauses + sheet.
  await io.runStep("author", "Document authoring", async () => {
    const context = `PARTIES\nInvestor: ${seeds.investorName ?? "[investor name to be confirmed]"}\nCompany: ${seeds.companyName ?? counterTitle ?? "[company name to be confirmed]"}\nSecurity: ${seeds.stageLabel ? `${seeds.stageLabel} Preferred Stock` : "Preferred Stock (series to be confirmed)"}\n\nPOSTURE\n${(position as { text: string }).text}\n\nFIXED CLAUSE TABLE (transcribe exactly)\n${clauseTable(drafted.values)}`;
    const markdown = await authorDocument({
      kind: "term_sheet",
      context,
      notes: seeds.checkSizeUsd
        ? `Investment amount: $${seeds.checkSizeUsd.toLocaleString("en-US")}.`
        : "",
    });

    // Deterministic cross-checks before anything persists.
    const pre = (drafted.values.valuation_pre_money as { usd: number } | undefined)?.usd;
    const post = (drafted.values.valuation_post_money as { usd: number } | undefined)?.usd;
    if (pre !== undefined && post !== undefined && seeds.checkSizeUsd) {
      if (Math.abs(pre + seeds.checkSizeUsd - post) > post * 0.01) {
        throw new Error("Drafted valuations do not reconcile (pre + round must equal post).");
      }
    }

    const rows = (Object.keys(drafted.values) as ClauseKey[]).map((key) => {
      const a = clauseDef(key).assess(drafted.values[key] as never);
      return {
        term_sheet_id: sheetId,
        clause_key: key,
        clause_group: clauseDef(key).group,
        cell: {
          value: drafted.values[key],
          status: "confirmed",
          confidence: 1,
          evidence: null,
          sourceRef: null,
        } as unknown as Json,
        normalized: drafted.values[key] as unknown as Json,
        severity: a.severity,
        walk_away: false,
        rationale: (drafted.rationales as Record<string, string>)[key] ?? null,
        needs_review: false,
      };
    });
    const { error: clauseErr } = await svc
      .from("term_sheet_clauses")
      .upsert(rows, { onConflict: "term_sheet_id,clause_key" });
    if (clauseErr) throw clauseErr;

    const flags = { info: 0, caution: 0, red_flag: 0 };
    for (const r of rows) {
      if (r.severity !== "ok") flags[r.severity as keyof typeof flags] += 1;
    }
    const summary: TermSheetSummary & { meta: Record<string, unknown> } = {
      verdict: "sign",
      counts: { found: 0, inferred: 0, missing: 0, confirmed: rows.length },
      flags,
      walkAway: false,
      headline: null,
      meta: {
        companyName: seeds.companyName ?? null,
        investorName: seeds.investorName ?? null,
        seriesLabel: seeds.stageLabel ?? null,
        roundSizeUsd: seeds.checkSizeUsd ?? null,
      },
    };
    await svc
      .from("term_sheets")
      .update({
        document_markdown: markdown,
        summary: summary as unknown as Json,
        norms_version: NORMS_VERSION,
        status: "ready",
        error: null,
      })
      .eq("id", sheetId);

    return {
      findings: { chars: markdown.length },
      summary: "Draft authored and benchmarked clean.",
    };
  });
}
