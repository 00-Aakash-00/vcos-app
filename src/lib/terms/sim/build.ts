// clauses -> SimInput, in CODE. Verified cells only; any required number the
// sheet did not state becomes a UI prompt (never a guess). Optional terms fall
// back to the market-standard defaults from the norms module, which the UI
// discloses as assumptions.

import type { TermSheetClauseRow, TermSheetListItem } from "../queries";
import type { SimInput, SimMissing } from "./types";

const EXIT_POINTS = 48;

function num(clauses: TermSheetClauseRow[], key: string, field: string): number | null {
  const row = clauses.find((c) => c.clauseKey === key);
  const v = row?.normalized?.[field];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(clauses: TermSheetClauseRow[], key: string, field: string): string | null {
  const row = clauses.find((c) => c.clauseKey === key);
  const v = row?.normalized?.[field];
  return typeof v === "string" ? v : null;
}

export interface BuildOverrides {
  roundUsd?: number;
  postUsd?: number;
}

export function buildSimInput(
  sheet: Pick<TermSheetListItem, "summary">,
  clauses: TermSheetClauseRow[],
  overrides: BuildOverrides = {},
): SimInput | SimMissing {
  const meta = (sheet.summary?.meta ?? {}) as Record<string, unknown>;
  const metaRound = typeof meta.roundSizeUsd === "number" ? meta.roundSizeUsd : null;

  const pre = num(clauses, "valuation_pre_money", "usd");
  let post = overrides.postUsd ?? num(clauses, "valuation_post_money", "usd");
  let round = overrides.roundUsd ?? metaRound;
  // Derive the third leg when two are known.
  if (round === null && post !== null && pre !== null) round = post - pre;
  if (post === null && pre !== null && round !== null) post = pre + round;

  const missing: SimMissing["missing"] = [];
  if (round === null || round <= 0) missing.push("roundUsd");
  if (post === null || post <= 0) missing.push("postUsd");
  if (missing.length > 0) return { missing };
  if (round === null || post === null) return { missing: ["roundUsd", "postUsd"] };

  const participationKind = str(clauses, "participation", "kind");
  const adKind = str(clauses, "anti_dilution_type", "kind");
  const poolTiming = str(clauses, "option_pool_timing", "timing");

  // Exit grid: dense near zero (where preferences bite), sparse above. Always
  // includes the preference stack and the headline presets.
  const top = Math.max(post * 12, 130_000_000);
  const exits = new Set<number>();
  for (let i = 1; i <= EXIT_POINTS; i++) {
    const t = i / EXIT_POINTS;
    exits.add(Math.round((t * t * top) / 1e5) * 1e5); // quadratic spacing
  }
  for (const preset of [30_000_000, 60_000_000, 120_000_000, round, post]) {
    exits.add(Math.round(preset / 1e5) * 1e5);
  }
  exits.delete(0);

  return {
    roundUsd: round,
    postUsd: post,
    prefMultiple: num(clauses, "liquidation_preference_multiple", "multiple") ?? 1,
    participationCapX: num(clauses, "participation_cap", "multiple"),
    participatingAsWritten:
      participationKind === "participating_capped" ||
      participationKind === "participating_uncapped",
    fullRatchetAsWritten: adKind === "full_ratchet",
    poolPct: num(clauses, "option_pool", "pct") ?? 0,
    poolPreMoneyAsWritten: poolTiming !== "post_money",
    exits: [...exits].sort((a, b) => a - b),
    // Standardized stress scenario, disclosed in the UI: a next round raising
    // the same amount again at a price 30 percent below this round's.
    downRound: { raiseUsd: round, priceDropPct: 30 },
  };
}

export function isMissing(x: SimInput | SimMissing): x is SimMissing {
  return Array.isArray((x as SimMissing).missing);
}
