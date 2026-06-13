// Per-company tear sheets. The writer sees ONLY confirmed Pulse ledger cells,
// confirmed-observation evidence quotes, and the position economics computed
// in code (cost, realized, FMV, MOIC) — never raw founder text (the brief.ts
// doctrine). Every numeral is audited against the computed figures + the
// ledger; a fabricated number triggers one constrained repair, then the
// deterministic template. A company with no confirmed in-quarter data gets a
// code-built stub with zero LLM prose.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import {
  auditNumerals,
  auditQuotes,
  buildAllowedNumerals,
  lintPulseProse,
} from "@/lib/pulse/audit";

const fmtUsd = (v: number): string =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

export interface TearSheetLedgerPoint {
  asOf: string;
  value: number;
  unit: string;
}
export interface TearSheetSeries {
  label: string;
  unit: string;
  points: TearSheetLedgerPoint[]; // oldest -> newest, confirmed live rows only
}

export interface TearSheetContext {
  positionName: string;
  security: string | null;
  periodLabel: string; // "Q1 2026"
  economics: { cost: number; realized: number; fmv: number; moic: number | null };
  /** Confirmed ledger series for the linked Pulse company (may be empty). */
  ledger: TearSheetSeries[];
  /** Verbatim confirmed-observation quotes, with their dates. */
  evidence: { quote: string; asOf: string }[];
  priorMarkUsd: number | null;
}

export interface TearSheetResult {
  markdown: string;
  status: "ready" | "fallback";
  findings: { metricsCited: number; evidenceCited: number };
  citationAudit: { failures: string[] };
  numeralAudit: { failures: string[] };
  usedTemplate: boolean;
}

function economicsTable(ctx: TearSheetContext): string {
  const rows = [
    `| Cost basis held | ${fmtUsd(ctx.economics.cost)} |`,
    `| Realized proceeds | ${fmtUsd(ctx.economics.realized)} |`,
    `| Fair value (your mark) | ${fmtUsd(ctx.economics.fmv)} |`,
    ctx.economics.moic !== null ? `| Gross multiple | ${ctx.economics.moic.toFixed(2)}x |` : null,
  ].filter(Boolean);
  return `| Position | Amount |\n| --- | --- |\n${rows.join("\n")}`;
}

function ledgerTable(ctx: TearSheetContext): string {
  if (ctx.ledger.length === 0) return "";
  const lines: string[] = ["| Metric | As of | Value |", "| --- | --- | --- |"];
  for (const s of ctx.ledger) {
    const latest = s.points.at(-1);
    if (!latest) continue;
    const display =
      s.unit === "usd"
        ? fmtUsd(latest.value)
        : s.unit === "pct"
          ? `${latest.value}%`
          : String(latest.value);
    lines.push(`| ${s.label} | ${latest.asOf} | ${display} |`);
  }
  return lines.join("\n");
}

function templateTearSheet(ctx: TearSheetContext): string {
  const parts = [
    `### ${ctx.positionName}${ctx.security ? ` (${ctx.security})` : ""}`,
    economicsTable(ctx),
  ];
  const lt = ledgerTable(ctx);
  if (lt) {
    parts.push("Confirmed metrics on file:");
    parts.push(lt);
  } else {
    parts.push(
      "No confirmed founder data this quarter. The figures above are your position and mark of record.",
    );
  }
  return parts.join("\n\n");
}

const SYSTEM =
  "You write a one-paragraph portfolio company tear sheet for a venture fund's LP letter. Plain, factual, no adjectives of judgment, no forward-looking promises, no advice. Output ONLY the paragraph, no heading, no preamble.";

function writerPrompt(ctx: TearSheetContext): string {
  const ledger = ctx.ledger
    .map(
      (s) =>
        `${s.label}: ${s.points.map((p) => `${p.asOf} = ${p.unit === "usd" ? fmtUsd(p.value) : p.value}`).join(", ")}`,
    )
    .join("\n");
  const evidence = ctx.evidence.map((e) => `(${e.asOf}) "${e.quote}"`).join("\n");
  return [
    `Company: ${ctx.positionName}${ctx.security ? ` holding ${ctx.security}` : ""}. Reporting period: ${ctx.periodLabel}.`,
    "Position economics (computed; use these figures EXACTLY as written, do not recompute):",
    economicsTable(ctx),
    ledger
      ? `Confirmed metrics (use these values exactly):\n${ledger}`
      : "No confirmed metrics this quarter.",
    evidence ? `Confirmed founder quotes you MAY cite verbatim in double quotes:\n${evidence}` : "",
    "Rules:",
    "1. Use ONLY the figures and quotes above. Never introduce a number that is not in this material.",
    "2. Do NOT compute or derive any new figure: no growth rates, no percentages, no ratios, no period-over-period changes. State the figures as given. You may say a value rose or fell, but never by how much unless that figure is listed above.",
    "3. A quote must be copied verbatim inside double quotes from the list above.",
    "4. No words like recommend, should, winner, loser, or any forward-looking promise.",
    "5. One tight paragraph. State what the position is worth and what the confirmed data shows.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function buildTearSheet(ctx: TearSheetContext): Promise<TearSheetResult> {
  const hasData = ctx.ledger.some((s) => s.points.length > 0) || ctx.evidence.length > 0;

  // No confirmed in-quarter data: deterministic stub, zero LLM prose.
  if (!hasData) {
    return {
      markdown: templateTearSheet(ctx),
      status: "fallback",
      findings: { metricsCited: 0, evidenceCited: 0 },
      citationAudit: { failures: [] },
      numeralAudit: { failures: [] },
      usedTemplate: true,
    };
  }

  const values = [
    ctx.economics.cost,
    ctx.economics.realized,
    ctx.economics.fmv,
    ...(ctx.economics.moic !== null ? [ctx.economics.moic] : []),
    ...(ctx.priorMarkUsd !== null ? [ctx.priorMarkUsd] : []),
    ...ctx.ledger.flatMap((s) => s.points.map((p) => p.value)),
  ];
  // The allowed numerals must cover EVERY figure shown to the model: the
  // rendered economics + ledger tables (e.g. "2.40x"), not just the raw
  // values (which would only yield "2.4"). The tables are also the grounding
  // corpus for quotes.
  const corpus = [...ctx.evidence.map((e) => e.quote), economicsTable(ctx), ledgerTable(ctx)];
  const allowed = buildAllowedNumerals({
    auditRef: {},
    values,
    dates: [
      ...ctx.evidence.map((e) => e.asOf),
      ...ctx.ledger.flatMap((s) => s.points.map((p) => p.asOf)),
    ],
    // The period label carries the reporting year/quarter the writer may state
    // (e.g. "2026"); harvest it into the allowed set, as the letter does.
    evidence: [...corpus, ctx.periodLabel],
  });

  let prompt = writerPrompt(ctx);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { text } = await generateDeepText({
      system: SYSTEM,
      prompt,
      maxOutputTokens: 8_000,
      reasoningEffort: "low",
    });
    const prose = cleanDashes(sanitizeModelText(text)).trim();
    if (!prose || !lintPulseProse(prose)) {
      prompt = `${writerPrompt(ctx)}\n6. Your previous draft broke a rule (advice, banned words, or a dash). Follow every rule exactly.`;
      continue;
    }
    const quotes = auditQuotes(prose, corpus, []);
    const numerals = auditNumerals(prose, allowed);
    if (quotes.ok && numerals.ok) {
      const body = `### ${ctx.positionName}${ctx.security ? ` (${ctx.security})` : ""}\n\n${economicsTable(ctx)}\n\n${prose}`;
      return {
        markdown: body,
        status: "ready",
        findings: { metricsCited: ctx.ledger.length, evidenceCited: ctx.evidence.length },
        citationAudit: { failures: [] },
        numeralAudit: { failures: [] },
        usedTemplate: false,
      };
    }
    const failing = [...quotes.failures, ...numerals.failures].slice(0, 10);
    prompt = `${writerPrompt(ctx)}\n6. Your previous draft used these unverifiable quotes or numbers: ${failing
      .map((f) => JSON.stringify(f))
      .join(
        ", ",
      )}. These were rejected because they are not in the material above (often a growth rate or percentage you computed). Use ONLY figures and quotes exactly as written; state no derived figure.`;
  }

  return {
    markdown: templateTearSheet(ctx),
    status: "fallback",
    findings: { metricsCited: ctx.ledger.length, evidenceCited: ctx.evidence.length },
    citationAudit: { failures: [] },
    numeralAudit: { failures: [] },
    usedTemplate: true,
  };
}
