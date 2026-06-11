// The versioned market-norms module: the ONLY source of "what is market standard"
// in Terms Studio. Every norm value, severity rubric, and negotiation counter is
// transcribed from Venture Deals (Feld & Mendelson); model knowledge never invents
// a benchmark, and severity is never an LLM output. UI surfaces always render the
// "Venture Deals norms" provenance line plus NORMS_VERSION.

import {
  coerceBool,
  coerceCount,
  coerceDays,
  coerceMonths,
  coerceMultiple,
  coercePct,
  coerceTextArray,
  coerceUsd,
  coerceYearsFromClose,
  matchEnum,
} from "./coerce";
import type {
  AccelerationKind,
  AntiDilutionKind,
  Assessment,
  ClauseGroup,
  ClauseKey,
  NormalizedClauses,
  ParticipationKind,
  PoolTiming,
  Seniority,
  Severity,
  VotingStructure,
} from "./types";

export const NORMS_VERSION = "venture-deals.2026-06";

// Clauses where extraction runs a K=3 self-consistency vote (core economics:
// a misread here moves real dollars). Everything else is a single pass.
export const CORE_ECONOMICS_KEYS: ClauseKey[] = [
  "valuation_pre_money",
  "valuation_post_money",
  "liquidation_preference_multiple",
  "participation",
  "participation_cap",
  "anti_dilution_type",
  "option_pool",
];

// materiality drives negotiation posture: core terms are the 3-priorities
// material; tradable terms are currency; noise is lawyer theater.
export type Materiality = "core" | "tradable" | "noise";

export interface ClauseDef<K extends ClauseKey = ClauseKey> {
  key: K;
  label: string;
  group: ClauseGroup;
  materiality: Materiality;
  /** One-line market-standard statement (rendered with provenance). */
  norm: string;
  /** Venture Deals grounding (chapter/topic). */
  bookRef: string;
  /** One-line plain-English definition seeded into the explain prompts. */
  explainSeed: string;
  /** The book's negotiation counter for an off-market ask on this clause. */
  counterPlay: string;
  /** Severity when the sheet does not address this clause at all. */
  missingSeverity: Severity;
  /** Coerce the extractor's raw value into the typed normalized shape (null = unusable). */
  normalize: (raw: unknown) => NormalizedClauses[K] | null;
  /** Deterministic benchmark: typed value in, severity out. NEVER model output. */
  assess: (n: NormalizedClauses[K]) => Assessment;
  /** The standard VCOS drafting position (predatory values are unrepresentable). */
  vcDefault: NormalizedClauses[K] | null;
}

const ok = (note: string): Assessment => ({ severity: "ok", walkAway: false, note });
const info = (note: string): Assessment => ({ severity: "info", walkAway: false, note });
const caution = (note: string): Assessment => ({ severity: "caution", walkAway: false, note });
const redFlag = (note: string, walkAway = false): Assessment => ({
  severity: "red_flag",
  walkAway,
  note,
});

const obj = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

const PARTICIPATION_LOOKUP: Record<string, ParticipationKind> = {
  non_participating: "non_participating",
  no_participation: "non_participating",
  nonparticipating: "non_participating",
  straight_preferred: "non_participating",
  participating_capped: "participating_capped",
  capped_participation: "participating_capped",
  participating_with_cap: "participating_capped",
  participating_uncapped: "participating_uncapped",
  fully_participating: "participating_uncapped",
  full_participation: "participating_uncapped",
  participating: "participating_uncapped",
};

const ANTI_DILUTION_LOOKUP: Record<string, AntiDilutionKind> = {
  weighted_average_broad: "weighted_average_broad",
  broad_based_weighted_average: "weighted_average_broad",
  broad_based: "weighted_average_broad",
  bbwa: "weighted_average_broad",
  weighted_average: "weighted_average_broad",
  weighted_average_narrow: "weighted_average_narrow",
  narrow_based_weighted_average: "weighted_average_narrow",
  narrow_based: "weighted_average_narrow",
  full_ratchet: "full_ratchet",
  ratchet: "full_ratchet",
  none: "none",
  no_anti_dilution: "none",
};

const SENIORITY_LOOKUP: Record<string, Seniority> = {
  pari_passu: "pari_passu",
  pari: "pari_passu",
  equal_priority: "pari_passu",
  blended: "pari_passu",
  senior_stack: "senior_stack",
  senior: "senior_stack",
  stacked: "senior_stack",
  last_money_first: "senior_stack",
  junior: "junior",
};

const POOL_TIMING_LOOKUP: Record<string, PoolTiming> = {
  pre_money: "pre_money",
  premoney: "pre_money",
  in_the_pre: "pre_money",
  post_money: "post_money",
  postmoney: "post_money",
};

const ACCELERATION_LOOKUP: Record<string, AccelerationKind> = {
  none: "none",
  no_acceleration: "none",
  single_trigger: "single_trigger",
  single: "single_trigger",
  double_trigger: "double_trigger",
  double: "double_trigger",
};

const VOTING_LOOKUP: Record<string, VotingStructure> = {
  unified: "unified",
  single_class: "unified",
  all_preferred_together: "unified",
  as_a_single_class: "unified",
  per_series: "per_series",
  series_by_series: "per_series",
  each_series: "per_series",
};

// The standard 8-item protective-provisions list (Venture Deals, Control chapter).
export const STANDARD_PROTECTIVE_ITEMS = [
  "charter amendments",
  "new stock creation",
  "mergers or asset sales",
  "debt issuance",
  "dividends",
  "liquidation or dissolution",
  "board size changes",
  "executive compensation",
] as const;

function def<K extends ClauseKey>(d: ClauseDef<K>): ClauseDef<K> {
  return d;
}

// ---------------------------------------------------------------------------
// The 25-clause catalog. Norm values and rubric thresholds transcribed from the
// Venture Deals digest (economics vs control framing, numbers-and-norms table).
// ---------------------------------------------------------------------------

export const CLAUSES = [
  def({
    key: "valuation_pre_money",
    label: "Pre-money valuation",
    group: "economics",
    materiality: "core",
    norm: "Set by stage, traction, and competition for the deal; the headline economic term.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "The value placed on the company before the new money goes in. With the round size, it fixes how much of the company the investor buys.",
    counterPlay:
      "Anchor with comparable-round data, not adjectives. Valuation trades against structure: a clean 1x non-participating deal at a lower price usually beats a higher price with heavy structure.",
    missingSeverity: "info",
    normalize: (raw) => {
      const usd = coerceUsd(obj(raw).usd ?? raw);
      return usd === null ? null : { usd };
    },
    // Stage bands are 2011-vintage; never escalate price alone past info.
    assess: () =>
      ok("Priced by negotiation; judge it against the round size and structure together."),
    vcDefault: null, // set from deal inputs (check size + target ownership), not a constant
  }),

  def({
    key: "valuation_post_money",
    label: "Post-money valuation",
    group: "economics",
    materiality: "core",
    norm: "Pre-money plus the new investment; investor ownership = investment / post-money.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "The company's value immediately after the round: pre-money plus the cash invested. Ownership math runs off this number.",
    counterPlay:
      "Confirm whether the option pool sits inside the pre-money; a pool inside the pre lowers the true price per share.",
    missingSeverity: "info",
    normalize: (raw) => {
      const usd = coerceUsd(obj(raw).usd ?? raw);
      return usd === null ? null : { usd };
    },
    assess: () => ok("Cross-checked in code against pre-money plus round size."),
    vcDefault: null,
  }),

  def({
    key: "liquidation_preference_multiple",
    label: "Liquidation preference",
    group: "economics",
    materiality: "core",
    norm: "1x is market standard; 2x appears in larger or later rounds; above 2x is aggressive.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "How many times their money investors get back before common shareholders see a dollar in a sale.",
    counterPlay:
      "Hold 1x as the anchor. If pressed above 1x, trade it against participation or the cap rather than conceding both.",
    missingSeverity: "info",
    normalize: (raw) => {
      const multiple = coerceMultiple(obj(raw).multiple ?? raw);
      return multiple === null ? null : { multiple };
    },
    assess: (n) => {
      if (n.multiple <= 1) return ok("1x preference, the market standard.");
      if (n.multiple <= 2)
        return caution(
          `${n.multiple}x preference is above the 1x market standard; seen in larger rounds but negotiable.`,
        );
      if (n.multiple <= 3)
        return redFlag(
          `${n.multiple}x preference is far above market; it cuts common out of moderate exits.`,
        );
      return redFlag(
        `${n.multiple}x preference is outside anything the book treats as market.`,
        true,
      );
    },
    vcDefault: { multiple: 1 },
  }),

  def({
    key: "liquidation_preference_seniority",
    label: "Preference seniority",
    group: "economics",
    materiality: "tradable",
    norm: "Pari passu (all preferred equal) is the cleaner norm; stacked seniority appears in later rounds.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "Whether all preferred investors share exit proceeds equally or later rounds get paid before earlier ones.",
    counterPlay:
      "Stacked seniority compounds across rounds; push for pari passu early because the first stack becomes the precedent.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const kind = matchEnum(obj(raw).kind ?? raw, SENIORITY_LOOKUP);
      return kind === null ? null : { kind };
    },
    assess: (n) => {
      if (n.kind === "pari_passu") return ok("All preferred share equally, the cleaner structure.");
      if (n.kind === "senior_stack")
        return info("Last money in gets paid first; common in later rounds, sets a precedent.");
      return info("Junior to existing preferred, unusual and investor-unfriendly.");
    },
    vcDefault: { kind: "pari_passu" },
  }),

  def({
    key: "participation",
    label: "Participation",
    group: "economics",
    materiality: "core",
    norm: "Non-participating is market standard (roughly three quarters of deals); uncapped participating is rare and aggressive.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "Whether investors take their preference AND THEN also share in the remainder (participating), or choose one or the other (non-participating).",
    counterPlay:
      "Participation is double dipping. If it cannot be struck, cap it at 2 to 3x and trade something noisy for the cap.",
    missingSeverity: "info",
    normalize: (raw) => {
      const kind = matchEnum(obj(raw).kind ?? raw, PARTICIPATION_LOOKUP);
      return kind === null ? null : { kind };
    },
    assess: (n) => {
      if (n.kind === "non_participating") return ok("Non-participating, the market standard.");
      if (n.kind === "participating_capped")
        return caution("Participating preferred, capped; investors double dip up to the cap.");
      return redFlag("Uncapped participating preferred; investors double dip without limit.");
    },
    vcDefault: { kind: "non_participating" },
  }),

  def({
    key: "participation_cap",
    label: "Participation cap",
    group: "economics",
    materiality: "tradable",
    norm: "When participation exists at all, caps run 2x to 3x; no cap is the aggressive form.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "The ceiling on a participating investor's total take, expressed as a multiple of their investment.",
    counterPlay:
      "A 2x cap is the fallback position when participation cannot be struck entirely; 2.5x is the outer edge.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      if (o.multiple === null || o.multiple === undefined) return { multiple: null };
      const multiple = coerceMultiple(o.multiple);
      return multiple === null ? null : { multiple };
    },
    assess: (n) => {
      if (n.multiple === null) return ok("No cap stated; only relevant when participation exists.");
      if (n.multiple <= 2.5)
        return info(`Capped at ${n.multiple}x, within the book's 2x to 3x band.`);
      if (n.multiple <= 3)
        return caution(`A ${n.multiple}x cap sits at the top of the market band.`);
      return redFlag(`A ${n.multiple}x cap is above anything the book treats as market.`);
    },
    vcDefault: { multiple: null },
  }),

  def({
    key: "dividends",
    label: "Dividends",
    group: "economics",
    materiality: "noise",
    norm: "6 to 8 percent, non-cumulative, board-declared (rarely paid). Cumulative dividends are the trap.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "A stated annual return on preferred stock. Non-cumulative dividends are rarely declared or paid; cumulative ones quietly grow the preference every year.",
    counterPlay:
      "Accept non-cumulative as written. Strike cumulative dividends; they compound the liquidation preference.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      const pct = o.pct === null || o.pct === undefined ? null : coercePct(o.pct, 30);
      const cumulative = coerceBool(o.cumulative) ?? false;
      return { pct, cumulative };
    },
    assess: (n) => {
      if (n.cumulative)
        return caution(
          "Cumulative dividends compound the preference every year; the book recommends striking them.",
        );
      if (n.pct !== null && n.pct > 8)
        return info(
          `${n.pct}% is above the 6 to 8 percent norm, but non-cumulative dividends are rarely paid.`,
        );
      return ok("Non-cumulative within the 6 to 8 percent norm; mostly ceremonial.");
    },
    vcDefault: { pct: 6, cumulative: false },
  }),

  def({
    key: "anti_dilution_type",
    label: "Anti-dilution",
    group: "economics",
    materiality: "core",
    norm: "Broad-based weighted average is market standard. Full ratchet is predatory and rare.",
    bookRef: "Economics of the Term Sheet (ch. 5)",
    explainSeed:
      "Protection that reprices the investor's shares if a later round is raised at a lower price. Weighted average blends the two prices; full ratchet resets entirely to the lower price.",
    counterPlay:
      "Weighted average only. If full ratchet appears, that is the hill: counter with broad-based weighted average plus standard carve-outs, citing it as the overwhelming market norm.",
    missingSeverity: "info",
    normalize: (raw) => {
      const kind = matchEnum(obj(raw).kind ?? raw, ANTI_DILUTION_LOOKUP);
      return kind === null ? null : { kind };
    },
    assess: (n) => {
      if (n.kind === "weighted_average_broad")
        return ok("Broad-based weighted average, the market standard.");
      if (n.kind === "weighted_average_narrow")
        return info("Narrow-based weighted average reprices harder than the broad-based norm.");
      if (n.kind === "none") return info("No price protection at all, founder-favorable and rare.");
      return redFlag(
        "Full ratchet resets the investor's price to the new round's price entirely; the book calls this predatory.",
      );
    },
    vcDefault: { kind: "weighted_average_broad" },
  }),

  def({
    key: "anti_dilution_carveouts",
    label: "Anti-dilution carve-outs",
    group: "economics",
    materiality: "tradable",
    norm: "Standard carve-outs: the employee option pool, M&A consideration, and equipment financing.",
    bookRef: "Economics of the Term Sheet (ch. 5)",
    explainSeed:
      "Share issuances that do NOT trigger anti-dilution repricing, like normal option grants to employees.",
    counterPlay:
      "Get the employee pool carve-out in writing in the term sheet; without it every routine grant nicks the conversion price.",
    missingSeverity: "info",
    normalize: (raw) => {
      const o = obj(raw);
      return {
        employeePool: coerceBool(o.employeePool) ?? false,
        mna: coerceBool(o.mna) ?? false,
        equipment: coerceBool(o.equipment) ?? false,
        other: coerceTextArray(o.other),
      };
    },
    assess: (n) => {
      if (!n.employeePool)
        return caution(
          "The employee option pool is not carved out; routine grants would trigger repricing.",
        );
      return ok("Standard carve-outs present, including the employee pool.");
    },
    vcDefault: { employeePool: true, mna: true, equipment: true, other: [] },
  }),

  def({
    key: "option_pool",
    label: "Option pool",
    group: "economics",
    materiality: "core",
    norm: "10 to 20 percent of the fully diluted cap table; 10 to 15 percent at Series A.",
    bookRef: "Economics of the Term Sheet (ch. 3) and Capitalization Tables (ch. 6)",
    explainSeed:
      "Equity reserved for future employee grants. Its size, and whether it sits inside the pre-money, directly moves the founders' real price.",
    counterPlay:
      "Tie the pool to the actual hiring plan, not a round number; every extra point inside the pre-money is a hidden price cut.",
    missingSeverity: "info",
    normalize: (raw) => {
      const pct = coercePct(obj(raw).pct ?? raw, 60);
      return pct === null ? null : { pct };
    },
    assess: (n) => {
      if (n.pct < 10)
        return info(
          `${n.pct}% is below the typical 10 to 20 percent band; fine if the hiring plan is light.`,
        );
      if (n.pct <= 20) return ok(`${n.pct}% sits inside the 10 to 20 percent norm.`);
      if (n.pct <= 25)
        return caution(
          `${n.pct}% is above the 10 to 20 percent norm; that dilution lands on the founders.`,
        );
      return redFlag(`${n.pct}% is far above market; the pool is doing valuation work.`);
    },
    vcDefault: { pct: 15 },
  }),

  def({
    key: "option_pool_timing",
    label: "Option pool timing",
    group: "economics",
    materiality: "tradable",
    norm: "The pool conventionally sits inside the pre-money (the standard ask); post-money pools are founder-favorable.",
    bookRef: "Economics of the Term Sheet (ch. 3)",
    explainSeed:
      "Whether the new option pool is carved out of the pre-money valuation (diluting existing holders only) or created after the round (diluting everyone).",
    counterPlay:
      "If the pool is in the pre, compute the effective pre-money and negotiate THAT number out loud.",
    missingSeverity: "info",
    normalize: (raw) => {
      const timing = matchEnum(obj(raw).timing ?? raw, POOL_TIMING_LOOKUP);
      return timing === null ? null : { timing };
    },
    assess: (n) =>
      n.timing === "pre_money"
        ? ok(
            "Pool inside the pre-money, the conventional structure; price the effective pre accordingly.",
          )
        : info("Pool created post-money, founder-favorable; investors share the pool dilution."),
    vcDefault: { timing: "pre_money" },
  }),

  def({
    key: "vesting",
    label: "Founder vesting",
    group: "control",
    materiality: "tradable",
    norm: "4-year vest with a 1-year cliff; founders typically negotiate credit for time already served.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "Founders re-earn their own shares over time so a departure does not walk away with dead equity.",
    counterPlay:
      "Accept the standard 4/1 structure; negotiate vesting credit for the year(s) already worked rather than fighting vesting itself.",
    missingSeverity: "info",
    normalize: (raw) => {
      const o = obj(raw);
      const years = coerceCount(o.years, 10);
      if (years === null) return null;
      return {
        years,
        cliffMonths: coerceMonths(o.cliffMonths) ?? 12,
        founderCreditMonths: coerceMonths(o.founderCreditMonths) ?? 0,
      };
    },
    assess: (n) => {
      if (n.years === 4 && n.cliffMonths <= 12)
        return ok("Standard 4-year vest with a 1-year cliff.");
      if (n.years > 4)
        return caution(`${n.years}-year vesting is longer than the 4-year standard.`);
      if (n.years < 4) return info(`${n.years}-year vesting is shorter than the 4-year standard.`);
      return info(`${n.cliffMonths}-month cliff differs from the 12-month norm.`);
    },
    vcDefault: { years: 4, cliffMonths: 12, founderCreditMonths: 12 },
  }),

  def({
    key: "acceleration",
    label: "Acceleration on change of control",
    group: "control",
    materiality: "tradable",
    norm: "Double trigger (acquired AND terminated without cause) with one additional year is the norm.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "Whether unvested founder shares vest early when the company is acquired. Double trigger requires both an acquisition and a termination.",
    counterPlay:
      "Double trigger protects founders without spooking acquirers; single trigger is founder-favorable but acquirer-hostile, so expect pushback.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      const kind = matchEnum(o.kind ?? raw, ACCELERATION_LOOKUP);
      if (kind === null) return null;
      return { kind, extraMonths: coerceMonths(o.extraMonths) };
    },
    assess: (n) => {
      if (n.kind === "double_trigger") return ok("Double-trigger acceleration, the market norm.");
      if (n.kind === "single_trigger")
        return info(
          "Single trigger is founder-favorable and acquirer-hostile; acquirers usually push back.",
        );
      return info("No acceleration; unvested equity survives an acquisition unprotected.");
    },
    vcDefault: { kind: "double_trigger", extraMonths: 12 },
  }),

  def({
    key: "board_composition",
    label: "Board composition",
    group: "control",
    materiality: "core",
    norm: "Series A norm: 5 seats, balanced (2 founders, 1 to 2 investors, 1 independent). Beyond 7 turns dysfunctional.",
    bookRef: "Control (ch. 4)",
    explainSeed:
      "Who controls the board. Economics decide who gets paid; the board decides everything else.",
    counterPlay:
      "Keep investor seats to one per lead. Excess investors take observer seats; protect the independent seat's neutrality.",
    missingSeverity: "info",
    normalize: (raw) => {
      const o = obj(raw);
      const founders = coerceCount(o.founders, 10);
      const investors = coerceCount(o.investors, 10);
      const independents = coerceCount(o.independents, 10);
      if (founders === null || investors === null || independents === null) return null;
      return { founders, investors, independents, total: founders + investors + independents };
    },
    assess: (n) => {
      if (n.total > 7) return caution(`${n.total} seats; boards beyond 7 turn dysfunctional.`);
      if (n.investors > n.founders)
        return caution(
          "Investors outnumber founders; the board controls everything the preference does not.",
        );
      return ok("Balanced board within the 5-to-7-seat norm.");
    },
    vcDefault: { founders: 2, investors: 2, independents: 1, total: 5 },
  }),

  def({
    key: "protective_provisions",
    label: "Protective provisions",
    group: "control",
    materiality: "core",
    norm: "The standard 8-item veto list, voted by all preferred together as a single class.",
    bookRef: "Control (ch. 4)",
    explainSeed:
      "Investor veto rights over major corporate actions (new stock, mergers, debt, dividends, charter changes).",
    counterPlay:
      "Fight per-series voting hard: separate series vetoes create deadlock in every later round. The standard list is fine; resist expansions.",
    missingSeverity: "info",
    normalize: (raw) => {
      const o = obj(raw);
      const voting = matchEnum(o.voting, VOTING_LOOKUP) ?? "unified";
      return { items: coerceTextArray(o.items), voting };
    },
    assess: (n) => {
      if (n.voting === "per_series")
        return caution(
          "Each series votes separately; per-series vetoes create deadlock as rounds stack.",
        );
      if (n.items.length > 10)
        return caution(`${n.items.length} veto items, expanded beyond the standard 8-item list.`);
      return ok("Standard veto list with all preferred voting as one class.");
    },
    vcDefault: { items: [...STANDARD_PROTECTIVE_ITEMS], voting: "unified" },
  }),

  def({
    key: "drag_along",
    label: "Drag-along",
    group: "control",
    materiality: "noise",
    norm: "Standard: a majority can compel minority holders to join an approved sale.",
    bookRef: "Control (ch. 4)",
    explainSeed:
      "Lets a majority force all shareholders into an approved sale so a tiny holder cannot block an exit.",
    counterPlay: "Standard and reasonable; spend negotiation capital elsewhere.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const present = coerceBool(obj(raw).present ?? raw);
      return present === null ? null : { present };
    },
    assess: (n) =>
      n.present
        ? ok("Standard drag-along; prevents minority hold-ups in a sale.")
        : info("No drag-along stated."),
    vcDefault: { present: true },
  }),

  def({
    key: "co_sale",
    label: "Co-sale / tag-along",
    group: "control",
    materiality: "noise",
    norm: "Standard: founders selling shares must let investors sell alongside pro-rata.",
    bookRef: "Control (ch. 4)",
    explainSeed:
      "If a founder sells shares before an exit, investors may sell a proportional piece alongside.",
    counterPlay: "Standard; accept and move on.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const present = coerceBool(obj(raw).present ?? raw);
      return present === null ? null : { present };
    },
    assess: (n) => (n.present ? ok("Standard co-sale right.") : info("No co-sale right stated.")),
    vcDefault: { present: true },
  }),

  def({
    key: "rofr_pro_rata",
    label: "Pro-rata / right of first refusal",
    group: "control",
    materiality: "tradable",
    norm: "Major investors keep pro-rata rights in future rounds; super pro-rata (multiples of pro-rata) is an over-ask.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "The investor's right to maintain their ownership percentage by buying into future rounds.",
    counterPlay:
      "Plain pro-rata is standard. Super pro-rata eats the next round's allocation and annoys the next lead; cap at 1x.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      const present = coerceBool(o.present ?? raw);
      if (present === null) return null;
      return { present, multipleOfProRata: coerceMultiple(o.multipleOfProRata) };
    },
    assess: (n) => {
      if (!n.present) return info("No pro-rata right stated.");
      if (n.multipleOfProRata !== null && n.multipleOfProRata > 1)
        return caution(
          `${n.multipleOfProRata}x super pro-rata squeezes the next round's allocation; the norm is plain pro-rata.`,
        );
      return ok("Plain pro-rata, the market standard.");
    },
    vcDefault: { present: true, multipleOfProRata: 1 },
  }),

  def({
    key: "registration_rights",
    label: "Registration rights",
    group: "other",
    materiality: "noise",
    norm: "Demand (max 2), piggyback, and S-3 rights; heavily lawyered, rarely exercised, terminate at IPO.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "Rights to force or join an IPO share registration. The book calls these lawyer theater: almost never exercised as written.",
    counterPlay:
      "Pure trading currency; concede gracefully in exchange for something that matters.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      return {
        demand: coerceBool(o.demand) ?? false,
        piggyback: coerceBool(o.piggyback) ?? false,
        s3: coerceBool(o.s3) ?? false,
      };
    },
    // Hardwired info: present-but-ceremonial is exactly "worth knowing".
    assess: () =>
      info("Largely ceremonial before an IPO; the book files these under lawyer noise."),
    vcDefault: { demand: true, piggyback: true, s3: true },
  }),

  def({
    key: "information_rights",
    label: "Information rights",
    group: "other",
    materiality: "noise",
    norm: "Annual audited and quarterly unaudited financials, annual budget, inspection rights; terminate at IPO.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed: "The investor's right to regular financial reporting and inspection.",
    counterPlay:
      "Reasonable and standard; running a company without reporting is the real red flag.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const present = coerceBool(obj(raw).present ?? raw);
      return present === null ? null : { present };
    },
    assess: (n) =>
      n.present ? ok("Standard reporting package.") : info("No information rights stated."),
    vcDefault: { present: true },
  }),

  def({
    key: "redemption_rights",
    label: "Redemption rights",
    group: "other",
    materiality: "tradable",
    norm: "Rarely exercised; plain redemption starting year 5+ is mostly benign. Adverse-change or short-fuse redemption is the book's hard line.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "The investor's right to force the company to buy their shares back. Plain versions are an accounting nuisance; adverse-change triggers are a loaded gun.",
    counterPlay:
      "Push to strike entirely. If it stays, insist on year 5 or later and absolutely no adverse-change trigger.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      const present = coerceBool(o.present ?? raw);
      if (present === null) return null;
      return {
        present,
        startYear: coerceYearsFromClose(o.startYear),
        adverseChangeTrigger: coerceBool(o.adverseChangeTrigger) ?? false,
      };
    },
    assess: (n) => {
      if (!n.present) return ok("No redemption rights, the cleaner outcome.");
      if (n.adverseChangeTrigger)
        return redFlag(
          "Redemption on an adverse change lets the investor demand their money back when things wobble; the book's hard line.",
          true,
        );
      if (n.startYear !== null && n.startYear < 5)
        return redFlag(
          `Redeemable from year ${n.startYear}; anything before year 5 is a short fuse.`,
          true,
        );
      return caution(
        "Plain year-5+ redemption; rarely exercised but creates an accounting liability.",
      );
    },
    vcDefault: { present: false, startYear: null, adverseChangeTrigger: false },
  }),

  def({
    key: "pay_to_play",
    label: "Pay-to-play",
    group: "other",
    materiality: "tradable",
    norm: "Investors who skip the next round convert to common; emerged post-2001, reasonable in down markets.",
    bookRef: "Other Terms (ch. 5)",
    explainSeed:
      "Investors must fund their share of future rounds or lose preferred privileges; keeps the syndicate committed.",
    counterPlay:
      "Generally founder-aligned (it pressures investors, not founders); angels and small funds dislike it.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const present = coerceBool(obj(raw).present ?? raw);
      return present === null ? null : { present };
    },
    assess: (n) =>
      n.present
        ? info(
            "Pay-to-play present; keeps investors committed in down rounds, hardest on small checks.",
          )
        : ok("No pay-to-play provision."),
    vcDefault: { present: false },
  }),

  def({
    key: "no_shop",
    label: "No-shop",
    group: "other",
    materiality: "tradable",
    norm: "45 to 60 days, binding; the book treats 45 days as plenty.",
    bookRef: "Negotiation Tactics (ch. 10) and Letters of Intent (ch. 13)",
    explainSeed:
      "An exclusivity window: the company stops talking to other investors while the deal papers.",
    counterPlay:
      "45 days maximum, with automatic termination if the investor walks; longer windows only leak your leverage.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      if (o.days === null || o.days === undefined) {
        const d = coerceDays(raw);
        return d === null ? { days: null } : { days: d };
      }
      const days = coerceDays(o.days);
      return days === null ? null : { days };
    },
    assess: (n) => {
      if (n.days === null) return info("No-shop present but the window is not stated.");
      if (n.days <= 45) return ok(`${n.days}-day exclusivity, within the book's norm.`);
      if (n.days <= 60) return info(`${n.days} days is at the long end of the 45-to-60-day norm.`);
      return caution(
        `${n.days} days of exclusivity drains your leverage; the norm tops out at 60.`,
      );
    },
    vcDefault: { days: 45 },
  }),

  def({
    key: "conditions_precedent",
    label: "Conditions to closing",
    group: "other",
    materiality: "tradable",
    norm: "Standard conditions only (docs, diligence confirmation). A close contingent on post-signature IC approval is not a commitment.",
    bookRef: "Issues at Different Financing Stages (ch. 12)",
    explainSeed: "What still has to happen between signing the term sheet and wiring the money.",
    counterPlay:
      "If the sheet says the deal still needs investment-committee approval after signature, you do not have a deal; get the commitment before signing the no-shop.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      return {
        items: coerceTextArray(o.items),
        icApprovalAfterSignature: coerceBool(o.icApprovalAfterSignature) ?? false,
      };
    },
    assess: (n) => {
      if (n.icApprovalAfterSignature)
        return redFlag(
          "Closing is contingent on the investor's own committee approving AFTER signature; you are exclusive without a commitment.",
        );
      if (n.items.length > 6)
        return caution(
          `${n.items.length} closing conditions; a long list signals a difficult close.`,
        );
      return ok("Standard closing conditions.");
    },
    vcDefault: {
      items: ["definitive documents", "customary closing certificates"],
      icApprovalAfterSignature: false,
    },
  }),

  def({
    key: "legal_fees",
    label: "Legal fees",
    group: "other",
    materiality: "noise",
    norm: "Company pays investor counsel, capped; 20 to 40 thousand dollars is the typical Series A band.",
    bookRef: "The Players (ch. 1) and Other Terms (ch. 5)",
    explainSeed: "Who pays the investor's lawyers, and the cap on that bill.",
    counterPlay: "Always cap it; an uncapped fee clause is a blank check to opposing counsel.",
    missingSeverity: "ok",
    normalize: (raw) => {
      const o = obj(raw);
      if (o.capUsd === null || o.capUsd === undefined) return { capUsd: null };
      const capUsd = coerceUsd(o.capUsd);
      return capUsd === null ? null : { capUsd };
    },
    assess: (n) => {
      if (n.capUsd === null)
        return caution("No cap on investor legal fees; a blank check to opposing counsel.");
      if (n.capUsd <= 40_000)
        return ok(`Capped at $${Math.round(n.capUsd / 1000)}k, within the typical band.`);
      return info(
        `$${Math.round(n.capUsd / 1000)}k cap is above the typical 20 to 40 thousand dollar band.`,
      );
    },
    vcDefault: { capUsd: 30_000 },
  }),
] as const;

export type AnyClauseDef = (typeof CLAUSES)[number];

export const CLAUSE_BY_KEY: ReadonlyMap<ClauseKey, AnyClauseDef> = new Map(
  CLAUSES.map((c) => [c.key, c]),
);

export function clauseDef<K extends ClauseKey>(key: K): ClauseDef<K> {
  const d = CLAUSE_BY_KEY.get(key);
  if (!d) throw new Error(`Unknown clause key: ${key}`);
  return d as unknown as ClauseDef<K>;
}

// ---------------------------------------------------------------------------
// Negotiation doctrine (Venture Deals, ch. 10) — grounding for the playbook
// pipeline. Injected verbatim as DATA; the strategist applies it to this deal.
// ---------------------------------------------------------------------------
export const NEGOTIATION_DOCTRINE = `
THE THREE PRIORITIES. Only two dimensions of a term sheet fundamentally matter:
economics (valuation, liquidation preference, participation, pool) and control
(board, protective provisions). Pick at most three core priorities and treat
everything else as trading currency.

BATNA FIRST. Know the walk-away alternative before the first counter: other term
sheets, runway to profitability, or bootstrapping. Leverage comes from real
alternatives, synchronized so competing offers overlap; never name the other
investors (it invites collusion), only signal that they exist.

ANCHOR SPECIFICALLY. State the wanted number with its justification (comparable
rounds, traction) and hold it while conceding noise. Vague counters invite
endless iteration.

NOISE IS CURRENCY. Registration rights, information-rights detail, and similar
lawyer theater exist to be conceded. Trade them, visibly, for movement on a core
term.

NEVER ACCEPT "MARKET". When the other side justifies a term as market standard,
demand the comparable deals. Most "market" claims collapse under the request.

READ THE NEGOTIATOR. Bully: do not out-yell, deflate with data. Nice guy: pin
down specifics in writing. Technocrat: keep returning to your three priorities.
Wimp: do not over-punish, the relationship is long. Curmudgeon: patience.

THE GAME REPEATS. A financing is one move in a multi-year repeated game with
this investor and this market. Reputation compounds; scorched-earth wins are
losses. Document handshake concessions in writing the same day.
`.trim();

// ---------------------------------------------------------------------------
// Severity → UI words (single source of truth for rendering).
// ---------------------------------------------------------------------------
export const SEVERITY_LABELS: Record<Severity, string> = {
  ok: "Standard",
  info: "Worth knowing",
  caution: "Negotiate",
  red_flag: "Red flag",
};

export const WALK_AWAY_LABEL = "Consider walking";
export const NORMS_PROVENANCE = "Venture Deals norms";
