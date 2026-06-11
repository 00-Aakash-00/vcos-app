// Narrative templates composed in CODE from the Python outputs. Every number a
// partner reads here exists verbatim in the grid; no model touches arithmetic.
// (The plan allowed an optional LLM polish pass with a regex post-check; the
// deterministic templates already read clean, so the safer path ships.)

import { formatUsdCompact } from "../format";
import { type SimOutput, TOGGLE_BITS } from "./types";

function comboOf(asWritten: {
  participating: boolean;
  ratchet: boolean;
  poolPre: boolean;
}): number {
  return (
    (asWritten.participating ? TOGGLE_BITS.participating : 0) |
    (asWritten.ratchet ? TOGGLE_BITS.fullRatchet : 0) |
    (asWritten.poolPre ? TOGGLE_BITS.poolPreMoney : 0)
  );
}

function foundersAt(output: SimOutput, combo: number, exitUsd: number): number | null {
  const c = output.combos.find((x) => x.combo === combo);
  if (!c) return null;
  let best: { d: number; v: number } | null = null;
  for (const s of c.slices) {
    const d = Math.abs(s.exitUsd - exitUsd);
    if (!best || d < best.d) best = { d, v: s.founders };
  }
  return best?.v ?? null;
}

export interface NarrativeTemplates {
  /** One-liner about the conversion crossover, as written. */
  crossover: string | null;
  /** What striking participation is worth to founders at $60M (when relevant). */
  participationDelta: string | null;
  /** What ratchet vs weighted average costs founders in the down-round scenario. */
  ratchetDelta: string | null;
  /** The standardized assumptions line, always shown. */
  assumptions: string;
}

export function buildNarratives(output: SimOutput): NarrativeTemplates {
  const i = output.inputs;
  const asWritten = {
    participating: i.participatingAsWritten,
    ratchet: i.fullRatchetAsWritten,
    poolPre: i.poolPreMoneyAsWritten,
  };
  const base = comboOf(asWritten);
  const probe = Math.max(60_000_000, i.postUsd * 3);

  const written = output.combos.find((c) => c.combo === base);
  const crossover =
    written?.crossoverUsd && Number.isFinite(written.crossoverUsd)
      ? `The preference stops mattering above a ${formatUsdCompact(written.crossoverUsd)} exit; below it, the ${i.prefMultiple}x comes off the top first.`
      : null;

  let participationDelta: string | null = null;
  if (i.participatingAsWritten) {
    const withPart = foundersAt(output, base, probe);
    const without = foundersAt(output, base & ~TOGGLE_BITS.participating, probe);
    if (withPart !== null && without !== null && without - withPart > 1e5) {
      participationDelta = `Striking participation is worth ${formatUsdCompact(without - withPart)} to the founders at a ${formatUsdCompact(probe)} exit.`;
    }
  }

  let ratchetDelta: string | null = null;
  if (i.fullRatchetAsWritten) {
    const downBase = base | TOGGLE_BITS.downRound;
    const withRatchet = foundersAt(output, downBase, probe);
    const withWA = foundersAt(output, downBase & ~TOGGLE_BITS.fullRatchet, probe);
    if (withRatchet !== null && withWA !== null && withWA - withRatchet > 1e5) {
      ratchetDelta = `If the modeled down round happens, the full ratchet alone moves ${formatUsdCompact(withWA - withRatchet)} away from the founders at a ${formatUsdCompact(probe)} exit, versus the standard weighted average.`;
    }
  }

  return {
    crossover,
    participationDelta,
    ratchetDelta,
    assumptions: `Modeled from the verified terms: ${formatUsdCompact(i.roundUsd)} round at ${formatUsdCompact(i.postUsd)} post-money, ${i.prefMultiple}x preference, ${i.poolPct}% pool. Down-round scenario: another ${formatUsdCompact(i.downRound.raiseUsd)} raised at a price ${i.downRound.priceDropPct}% lower. Founders modeled at 75% of non-investor equity.`,
  };
}
