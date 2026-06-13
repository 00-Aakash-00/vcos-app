// The deterministic sectioner: LPAs run 80-150 pages and blow the one-call
// document cap, so each extraction GROUP gets its own window of relevant
// sections, routed by keyword — pure code, no model. Grounding always runs
// against the FULL document (verify.ts), so a window can never fabricate.

import type { TermGroup } from "./lpa-norms";

/** Per-window cap. Instructions sit above AND below the document content in
 *  the extraction messages (the GPT-4.1 long-context guidance). */
export const MAX_WINDOW_CHARS = 120_000;

interface Section {
  heading: string;
  body: string;
}

// Split on markdown headings and numbered "Section N." / "ARTICLE N" lines.
const HEADING_RE =
  /^(#{1,6}\s+.+|(?:Section|SECTION)\s+\d+[\d.]*\s*[.:-]?\s*.*|ARTICLE\s+[IVXLC\d]+.*)$/;

export function splitSections(markdown: string): Section[] {
  const lines = markdown.split("\n");
  const sections: Section[] = [];
  let heading = "";
  let body: string[] = [];
  const flush = () => {
    if (heading || body.some((l) => l.trim())) {
      sections.push({ heading, body: body.join("\n") });
    }
  };
  for (const line of lines) {
    if (HEADING_RE.test(line.trim())) {
      flush();
      heading = line.trim();
      body = [];
    } else {
      body.push(line);
    }
  }
  flush();
  return sections;
}

// Keyword routing per group. A section can serve several groups; a section
// matching nothing still reaches every group via the shared head (below).
const GROUP_ROUTES: Record<TermGroup, RegExp> = {
  economics:
    /management fee|advisory fee|fee basis|basis point|organizational expense|fee offset|offset against|operating expense/i,
  carry:
    /carried interest|carry|distribut|waterfall|preferred return|hurdle|catch[- ]?up|clawback|escrow/i,
  capital:
    /commitment|capital contribution|drawdown|investment period|term of the (fund|partnership)|recycl|reinvest|successor fund|gp commit|general partner commit/i,
  governance:
    /key (man|person)|no[- ]fault|divorce|advisory (committee|board)|lpac|indemnif|removal|conflict/i,
  reporting:
    /report|quarterly|audited|financial statement|k-1|schedule k|valuation|asc 820|ipev|fair value/i,
  side_letter:
    /most favored|mfn|side letter|fee (break|waiver|holiday|reduction)|excuse|co-invest|reduced (fee|management)/i,
};

/** Build one group's extraction window: the document head (title, parties,
 *  defined terms usually live up front) plus every routed section, capped. */
export function windowForGroup(markdown: string, group: TermGroup): string {
  if (markdown.length <= MAX_WINDOW_CHARS) return markdown;

  const sections = splitSections(markdown);
  const head = markdown.slice(0, 6_000);
  const route = GROUP_ROUTES[group];
  const parts: string[] = [head];
  let used = head.length;
  for (const s of sections) {
    const text = `${s.heading}\n${s.body}`;
    if (!route.test(s.heading) && !route.test(s.body)) continue;
    if (used + text.length > MAX_WINDOW_CHARS) break;
    parts.push(text);
    used += text.length;
  }
  // Nothing routed (unusual formatting): fall back to the front of the doc.
  if (parts.length === 1) return markdown.slice(0, MAX_WINDOW_CHARS);
  return parts.join("\n\n");
}
