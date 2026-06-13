# 04-clean-pdf-source fixture notes

- `doc.md` in this directory is the SOURCE for a generated PDF used in parse-path coverage. The PDF is generated in build Step 5 (admin statement ingestion + reconciliation) and run through the document parse path; the parsed lines must then reconcile clean against `fund/01-meridian` at period end 2026-03-31.
- Values are IDENTICAL to `statements/01-clean` (the verified 2026-03-31 checkpoint of `fund/01-meridian/expected.json`). Only the visual layout differs: one capital account statement section per LP instead of a single combined table.
- `expectedDiscrepancies` is empty: every comparable field ties to the computed value to the cent, inside the $1.00 recon tolerance.
- Presentation conventions (per `src/lib/quarter/reconcile.ts` and `MATH_CONVENTIONS.md`):
  - "Allocated gain (loss)" per LP is NET of that LP's allocated carried interest (`gainLossAllocated - carryAllocated`), so each partner section self-adds to the ending balance.
  - Ending balances are the post-carry computed endings (the `ending` field of the verified values), not pre-carry balances.
  - Accrued carried interest ($921,988.37) appears only as a fund-level line, never as a per-LP deduction.
  - No beginning-balance row (administrators vary; v1 reconciles the six listed fields only).
  - Unfunded commitment = commitment - contributions + recallable distributions received (recallable escrow release of 2025-12-15, pro-rata by commitment).
  - Known one-cent presentational wedge: Tarn House Capital's section self-adds to $2,424,211.80 against a stated ending of $2,424,211.81 (rounding of unrounded intermediates; covered by the rounding note and far inside tolerance).
