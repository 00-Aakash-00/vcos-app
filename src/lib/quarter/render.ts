// Pack assembly: turn the computed math + tear sheets + letter into the
// markdown the tie-out screen renders and the .docx export ships. Every
// number here comes from the math output (display-rounded beside the math);
// this module never computes, it only lays out.

import type { FundMathLpResult, FundMathOutput } from "./types";

const fmtUsd = (v: number): string =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const fmtUsdCents = (v: number): string =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function performanceTable(math: FundMathOutput): string {
  const f = math.fund;
  const a = math.audit;
  // Prefer the display-rounded audit strings (the same values the letter prose
  // cites), so the embedded table and the prose never disagree (e.g. DPI).
  const usd = (key: string, raw: number) => a[key] ?? fmtUsd(raw);
  const ratio = (key: string, raw: number, suffix: string, dp: number) =>
    a[key] ?? `${raw.toFixed(dp)}${suffix}`;
  const rows = [
    `| Paid-in capital | ${usd("paid_in", f.paidIn)} |`,
    `| Distributions | ${usd("distributions", f.distributions)} |`,
    `| Net asset value | ${usd("nav", f.nav)} |`,
    `| Management fees (cumulative) | ${usd("fee_cum", f.feeCum)} |`,
    `| Accrued carried interest | ${usd("carry_accrual", f.carryAccrual)} |`,
    f.dpi !== null ? `| DPI | ${ratio("dpi", f.dpi, "x", 2)} |` : null,
    f.tvpi !== null ? `| TVPI | ${ratio("tvpi", f.tvpi, "x", 2)} |` : null,
    f.rvpi !== null ? `| RVPI | ${ratio("rvpi", f.rvpi, "x", 2)} |` : null,
    f.netIrrPct !== null
      ? `| Net IRR since inception | ${ratio("net_irr", f.netIrrPct, "%", 1)} |`
      : null,
  ].filter(Boolean);
  return `| Fund performance | Value |\n| --- | --- |\n${rows.join("\n")}`;
}

export function capitalAccountsTable(perLp: FundMathLpResult[]): string {
  const header =
    "| Limited Partner | Contributions | Distributions | Management fees | Carried interest | Ending balance | Unfunded |\n| --- | --- | --- | --- | --- | --- | --- |";
  const rows = perLp.map(
    (l) =>
      `| ${l.name} | ${fmtUsdCents(l.contributions)} | ${fmtUsdCents(l.distributions)} | ${fmtUsdCents(l.feesCum)} | ${fmtUsdCents(l.carryAllocated)} | ${fmtUsdCents(l.ending)} | ${fmtUsdCents(l.unfundedCommitment)} |`,
  );
  return `${header}\n${rows.join("\n")}`;
}

export interface PackParts {
  fundName: string;
  periodLabel: string;
  math: FundMathOutput;
  tearSheets: string[]; // each is a tear-sheet markdown block
  letterMarkdown: string;
  openDiscrepancies: { detail: string }[];
}

/** The full pack markdown: letter, performance, capital accounts, tear sheets,
 *  and a footnote of any open reconciliation items. */
export function assemblePackMarkdown(parts: PackParts): string {
  const sections: string[] = [
    `# ${parts.fundName}`,
    `## Quarterly Report to Limited Partners, ${parts.periodLabel}`,
    parts.letterMarkdown,
    "## Fund performance",
    performanceTable(parts.math),
    "## Capital accounts",
    capitalAccountsTable(parts.math.perLp),
  ];
  if (parts.tearSheets.length) {
    sections.push("## Portfolio");
    sections.push(...parts.tearSheets);
  }
  if (parts.openDiscrepancies.length) {
    sections.push("## Items being confirmed with the administrator");
    sections.push(parts.openDiscrepancies.map((d) => `- ${d.detail}`).join("\n"));
  }
  sections.push(
    `_Net IRR is computed as the money-weighted return (XIRR) on dated limited-partner cash flows and the period-end net asset value. All figures are computed by VCOS and are subject to the administrator's confirmation._`,
  );
  return sections.join("\n\n");
}
