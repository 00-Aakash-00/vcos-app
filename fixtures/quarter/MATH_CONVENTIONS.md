# Quarter Close fund-math conventions (v1, locked)

These conventions govern the golden-fund fixtures, both independent verification
computations, and `src/lib/quarter/py.ts`. Any change bumps `QC_MATH_VERSION`
and re-derives every `expected.json`.

## Scope

- Currency: USD only. All amounts cents-exact (2 decimal places).
- Periods: calendar quarters. `period_end` is always a calendar quarter end.
- Day count: ACT/365 (fixed) everywhere a day fraction appears.
- Waterfall: European (whole-fund) only. Deal-by-deal is `recorded_not_modeled`.

## Day-count and boundary pins (tiebreak rules)

- Days in an accrual window = `(end - start).days + 1` — inclusive of BOTH
  endpoints. A full Q3 (Jul 1 - Sep 30) = 92 days.
- The first accrual window starts at `first_close_date` (inclusive).
- A step-down entry whose `from` date is D records the LAST day of the prior
  basis (the investment period ends ON D); the new rate and basis begin D+1.
- Flow-discounting exponents (hurdle compounding, XIRR) use
  `d = (period_end - flow_date).days` (exclusive of the flow date).

## Management fees

- Accrued per calendar quarter, in arrears, day-counted ACT/365
  (`days_in_window / 365` per the pins above), from the fund's
  `first_close_date` through the period end being computed.
- Per-LP fee in a window = `lp.committed × lp_rate × days/365` on the
  committed basis, or `(lp.committed / total_committed) × basis_amount ×
  lp_rate × days/365` on invested bases. The GP-commit share of an invested
  basis is simply uncharged (rate 0).
- Basis during the investment period: per-LP `committed_usd`.
  Fee for LP in quarter Q = committed × annual_rate × days(Q)/365.
- Basis after the step-down date: the schedule's basis, sampled at the
  QUARTER START, allocated to LPs pro-rata by commitment:
  - `invested`: aggregate cost basis of active positions (investment +
    follow_on minus cost relieved by proceeds/write-offs).
  - `net_invested`: same minus cost of written-off positions (already relieved;
    identical to `invested` under these event rules; kept for register fidelity).
- A step-down boundary inside a quarter splits the quarter at the boundary
  date; each side is day-counted on its own basis and rate.
- Per-LP fee overrides (side letters) replace the annual rate for that LP only.
- GP-commit LPs (`kind = 'gp_commit'`) pay no management fee.
- Fee offsets, org-expense caps: never computed (recorded in register only).

## Capital accounts (per LP, recomputed from inception every run)

```
beginning (0 at inception)
+ contributions        (call flows)
- distributions        (distribution + recallable_distribution flows)
- management fees      (cumulative per the rules above)
+ allocated gain/loss  (pro-rata by commitment over ALL LPs incl. GP commit)
- allocated carry      (pro-rata by commitment over non-exempt LPs only)
= ending balance
```

- Portfolio gain/loss (cumulative, fund level) =
  realized P&L + unrealized P&L, where:
  - every `proceeds` event carries an explicit `costRelievedUsd`;
    realized P&L = Σ (proceeds.amount − proceeds.costRelieved).
  - `write_off` relieves cost with zero proceeds (realized loss = −cost).
  - unrealized P&L = Σ (current mark − remaining cost basis) over active
    positions. Exited/written-off positions carry mark 0 and basis 0.
- Fund NAV at period end = Σ per-LP ending balances. Identity check:
  NAV = contributions − distributions − fees − carry accrual + portfolio P&L.

## Carry accrual (European, accrual for reporting, never "due")

- `contributed` = Σ LP contributions to date (incl. GP commit).
- Preferred-return balance (if a hurdle exists): each LP flow compounds
  annually at the hurdle rate from its date to period end, ACT/365 exponent:
  `pref = Σ_calls amt×((1+r)^(d/365)) − Σ_dists amt×((1+r)^(d/365)) − contributed_net`
  where `contributed_net = Σ calls − Σ distributions`. (I.e. pref is the
  return component only.) Floor at 0. No hurdle → pref = 0.
- Total value TV = NAV_before_carry + Σ distributions.
- Excess = max(0, TV − Σ calls − pref).
- No catch-up: carry = carry_pct × excess.
- 100% catch-up: catchup_full = pref × carry_pct / (1 − carry_pct);
  carry = min(excess, catchup_full) + carry_pct × max(0, excess − catchup_full).
- Carry accrues against non-exempt LPs pro-rata by commitment.
  GP-commit LPs are carry-exempt.
- NAV reported = NAV_before_carry − carry accrual is NOT done in v1: the
  capital-account allocation already deducts carry per LP; fund NAV is the sum
  of post-carry LP balances plus the GP's accrued carry is reported as its own
  line `carry_accrual` in the pack (never added to any LP balance).

## Performance metrics

- paid_in = Σ call flows (fund or per LP).
- DPI = (Σ distributions EXCLUDING recallable) / paid_in.
- TVPI = (Σ distributions INCLUDING recallable + NAV) / paid_in.
- RVPI = NAV / paid_in. (TVPI = DPI + RVPI only when no recallable
  distributions exist; the identity check uses TVPI = (dists_all + NAV)/paid_in
  and flags the recallable wedge explicitly.)
- Recallable distributions are added back to unfunded commitment and tracked
  cumulatively against the register's recycling cap (warning only).
- Net IRR: XIRR in FUTURE-VALUE form — the rate r solving
  Σ amt_i × (1+r)^(+d_i/365) = 0 over dated flows (each flow compounds
  forward to the period end; algebraically identical to the standard
  NPV-form XIRR): calls negative, all distributions positive, terminal NAV
  positive at period end (d = 0). Solved by bisection on [−0.9999, 10],
  1e-9 tolerance. (The −d discounted form inverts the rate; pinned by the
  double-blind verification, see fund/01-meridian/NOTES.md.)
  Cross-check: numpy_financial.irr over monthly-bucketed flows, annualized as
  (1+r_m)^12 − 1, must agree within 25 bps or a named check fails.
- Per-position: cost (remaining basis), realized (Σ proceeds amounts),
  fmv (current mark), MOIC = (realized + fmv) / total invested cost.

## Comparison tolerances

USD ±$1.00 · multiples ±0.01 · IRR ±25 bps (cross-check) / ±10 bps (golden).
