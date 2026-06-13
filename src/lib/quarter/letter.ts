// The LP letter: a single-writer composer (the Cognition rule) over the
// computed fund tables, the confirmed register, and the condensed tear-sheet
// findings. Prior letters are quarantined as STYLE ONLY — the style prompt
// never sees a figure, and style notes are digit-linted. A skeptic pass
// raises challenges (unsupported claims, forward-looking promises, tone
// drift); a deterministic numeral/quote audit + a reconciled-claim lint gate
// the prose; failure triggers one constrained repair, then a template letter
// built only from the computed tables. Edit-and-send-yourself: no send path.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { auditNumerals, auditQuotes, buildAllowedNumerals } from "@/lib/pulse/audit";

export interface LetterContext {
  fundName: string;
  gpEntityName: string | null;
  periodLabel: string; // "the first quarter of 2026"
  /** Display-rounded headline figures, keyed (from the math audit map). */
  auditRef: Record<string, string>;
  /** Raw computed numbers for the numeral audit. */
  values: number[];
  /** The fund performance table, already rendered (markdown). */
  performanceTable: string;
  /** Condensed tear-sheet findings: one short factual line per company. */
  companyLines: string[];
  /** Digit-free tone descriptors from prior letters (style only). */
  styleNotes: string[];
  /** True while any reconciliation discrepancy is open. */
  hasOpenDiscrepancies: boolean;
}

export interface LetterResult {
  markdown: string;
  status: "ready" | "fallback";
  skeptic: string;
  citationAudit: { failures: string[] };
  numeralAudit: { failures: string[] };
  usedTemplate: boolean;
}

// Letter-specific drift lint: no advice, no forward-looking promises, no
// AI-speak, no em dashes. Targets genuine PROMISES and advice, not benign
// future tense: "we will report next quarter" is fine; "we are confident the
// fund will return 3x" is not.
const LETTER_BANNED_RE =
  /\brecommend\b|\byou should\b|\bwe are confident\b|\bwe are positioned\b|\b(?:poised|on track) to\b|\bguarant\w*|\bwe expect (?:to (?:deliver|return|outperform)|strong|continued|robust)\b|\bour AI\b|\bAI[- ](?:generated|analysis|system)\b|\balgorithm\b|[{}<>]/i;

// Reconciled-claim lint: the letter may not assert the books tie out while a
// discrepancy is open. Deterministic, applied only when open items exist.
const RECONCILED_CLAIM_RE =
  /\b(reconciled|tie[sd]? out|every figure agrees|fully agree|matches the administrator|in full agreement)\b/i;

export function letterLintFailures(prose: string, hasOpenDiscrepancies: boolean): string[] {
  const failures: string[] = [];
  if (!prose.trim()) return ["empty"];
  if (LETTER_BANNED_RE.test(prose)) failures.push("advice or forward-looking language");
  if (prose.includes("—")) failures.push("em dash");
  if (hasOpenDiscrepancies && RECONCILED_CLAIM_RE.test(prose)) {
    failures.push("claims the books reconcile while items are still open");
  }
  return failures;
}

/** Lint style notes for digits: tone material must never carry a figure. */
export function digitFreeStyleNotes(notes: string[]): string[] {
  return notes
    .map((n) =>
      n
        .replace(/\d[\d,.]*/g, "")
        .replace(/\s{2,}/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

const SYSTEM =
  "You are a venture fund's managing partner drafting the quarterly letter to limited partners. Plain, candid, measured. You state what happened and what the numbers are. You never give advice, never promise future returns, never use marketing language. Output ONLY the letter body in markdown, no preamble.";

function writerPrompt(ctx: LetterContext): string {
  const style = digitFreeStyleNotes(ctx.styleNotes);
  return [
    `Fund: ${ctx.fundName}. Period: ${ctx.periodLabel}.`,
    "The performance table (use these figures EXACTLY as written; do not recompute or round differently):",
    ctx.performanceTable,
    ctx.companyLines.length
      ? `Portfolio notes you may draw on (each is already verified; do not add figures beyond these):\n${ctx.companyLines.join("\n")}`
      : "",
    style.length ? `Tone to match (style only, contains no facts): ${style.join("; ")}.` : "",
    ctx.hasOpenDiscrepancies
      ? "NOTE: some figures are still being reconciled with the administrator. Do NOT claim the books tie out; you may say figures are subject to the administrator's confirmation."
      : "",
    "Rules:",
    "1. Use ONLY the figures in the performance table and portfolio notes. Never introduce a number that is not there. The reporting year and quarter (e.g. the year shown in the period) may be stated.",
    "2. Do NOT compute or derive any new figure: no percentages, growth rates, allocations, or ratios beyond the multiples already in the table. If a figure is not given above, do not state it.",
    "3. No advice and no forward-looking promises about returns or performance. Plain future tense about process is fine (for example, you may say you will report again next quarter), but never predict or promise results.",
    "4. Open with a one-line greeting to the partners, give the quarter's headline figures, then a short portfolio paragraph, then a brief close. Keep it to roughly 250 to 400 words.",
    "5. Sign off as the General Partner; do not invent a person's name.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function templateLetter(ctx: LetterContext): string {
  const tvpi = ctx.auditRef.tvpi ?? "n/a";
  const dpi = ctx.auditRef.dpi ?? "n/a";
  const nav = ctx.auditRef.nav ?? "n/a";
  const irr = ctx.auditRef.net_irr ?? "n/a";
  const recon = ctx.hasOpenDiscrepancies
    ? "\n\nA small number of figures are still being confirmed with our administrator. Any adjustments will be reflected next quarter."
    : "";
  return [
    "Dear Limited Partners,",
    `This letter reports on ${ctx.fundName} for ${ctx.periodLabel}.`,
    `As of the period end, net asset value stood at ${nav}, with a total value to paid-in multiple of ${tvpi}, distributions to paid-in of ${dpi}, and a net internal rate of return since inception of ${irr}.`,
    "The full performance detail follows.",
    ctx.performanceTable,
    ...(ctx.companyLines.length
      ? ["Portfolio activity this quarter:", ctx.companyLines.map((l) => `- ${l}`).join("\n")]
      : []),
    `We thank you for your continued partnership.${recon}`,
    "Sincerely,",
    ctx.gpEntityName ? `${ctx.gpEntityName}, General Partner` : "The General Partner",
  ].join("\n\n");
}

export async function buildLetter(ctx: LetterContext): Promise<LetterResult> {
  const allowed = buildAllowedNumerals({
    auditRef: ctx.auditRef,
    values: ctx.values,
    dates: [],
    // The period label carries the reporting year/quarter the letter may
    // legitimately state (e.g. "2026"); harvest it into the allowed set.
    evidence: [ctx.periodLabel, ctx.performanceTable, ...ctx.companyLines],
  });
  const corpus = [ctx.performanceTable, ...ctx.companyLines];

  let prompt = writerPrompt(ctx);
  let skepticNote = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const { text } = await generateDeepText({
      system: SYSTEM,
      prompt,
      maxOutputTokens: 8_000,
      reasoningEffort: "low",
    });
    const prose = cleanDashes(sanitizeModelText(text)).trim();
    const lint = letterLintFailures(prose, ctx.hasOpenDiscrepancies);
    if (lint.length > 0) {
      prompt = `${writerPrompt(ctx)}\n6. Your previous draft broke these rules: ${lint.join(", ")}. Fix every one.`;
      continue;
    }
    const quotes = auditQuotes(prose, corpus, []);
    const numerals = auditNumerals(prose, allowed);
    if (quotes.ok && numerals.ok) {
      const { text: skeptic } = await generateDeepText({
        system:
          "You are a fund CFO reviewing a draft LP letter for unsupported claims, forward-looking promises, and tone drift. Reply 'clean' if there are none, else list them tersely.",
        prompt: `PERFORMANCE TABLE AND NOTES:\n${corpus.join("\n")}\n\nLETTER:\n${prose}\n\nProblems?`,
        reasoningEffort: "low",
        maxOutputTokens: 4_000,
      });
      skepticNote = skeptic.trim().slice(0, 1_000);
      const clean = !skepticNote || /^clean\b/i.test(skepticNote);
      if (clean || attempt === 2) {
        return {
          markdown: prose,
          status: "ready",
          skeptic: skepticNote,
          citationAudit: { failures: [] },
          numeralAudit: { failures: [] },
          usedTemplate: false,
        };
      }
      prompt = `${writerPrompt(ctx)}\n6. A reviewer found these problems; fix every one without inventing material:\n${skepticNote}`;
      continue;
    }
    const failing = [...quotes.failures, ...numerals.failures].slice(0, 10);
    prompt = `${writerPrompt(ctx)}\n6. Your previous draft used these unverifiable quotes or numbers: ${failing
      .map((f) => JSON.stringify(f))
      .join(", ")}. Use ONLY figures from the performance table and notes, exactly as written.`;
  }

  return {
    markdown: templateLetter(ctx),
    status: "fallback",
    skeptic: skepticNote,
    citationAudit: { failures: [] },
    numeralAudit: { failures: [] },
    usedTemplate: true,
  };
}
