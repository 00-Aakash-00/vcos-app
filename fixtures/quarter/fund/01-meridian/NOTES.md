# 01-meridian fixture notes

## Verified expectations

The values in `expected.json` (both the 2025-03-31 and 2026-03-31 checkpoints for 01-meridian, and the 2024-12-31 checkpoint for 02-mini) were verified double-blind on 2026-06-11: two independent computations were produced without access to each other's intermediate results, and the outputs agreed exactly on every figure.

### Method notes

Fee accrual: I iterate calendar quarters from the quarter containing first_close_date through the checkpoint period end; each quarter's window is [max(quarter_start, first_close), quarter_end] with days = (end-start).days+1 inclusive of both endpoints (so Meridian's first window is the single day 2021-06-30, giving 1281 committed-basis days through 2024-12-31; Mini's first window is 77 days). If the step-down date D lies strictly inside a window I split it into [start,D] old and [D+1,end] new; for Meridian D=2024-12-31 equals a quarter end so the whole of Q4-2024 stays on the committed basis and the invested basis starts Q1-2025. Committed-phase per-LP fee = committed x rate x days/365; post-step-down fee = (committed/total_committed) x invested_basis_sampled_at_quarter_start x rate x days/365, where invested basis = investments + follow-ons minus cost relieved by proceeds/write-offs as of the quarter start (19.2M for Q1-Q2 2025, 18.7M for Q3-Q4 2025, 18.0M for Q1 2026); rate = feePctOverride if present else the phase schedule rate, and gp_commit LPs accrue 0.

Hurdle: pref = max(0, SUM_calls amt x (1.08)^(d/365) - SUM_dists amt x (1.08)^(d/365) - (calls_total - dists_total)) with d = (period_end - flow_date).days; TV = NAV_before_carry + all distributions (NAV_before_carry = paidIn - dists - feeCum + portfolioPnl); excess = max(0, TV - calls_total - pref); no catch-up so carry = 0.20 x excess, allocated pro-rata by commitment over non-exempt LPs (29.4M base for Meridian); gains allocated pro-rata over ALL LPs incl. the GP commit.

One deliberate interpretation: the spec's XIRR line literally says solve SUM amt x (1+r)^(-d/365) = 0 with d measured back from period end, but that orientation inverts the rate (a -100 call one year before a +110 terminal NAV would yield -9.09% instead of +10%) and contradicts both the spec's own forward-compounding hurdle convention and the numpy-financial cross-check tolerance, so I solved the standard XIRR in future-value form SUM amt x (1+r)^(+d/365) = 0 (algebraically identical to the NPV-form XIRR), calls negative, all distributions positive, terminal NAV (post-carry, sum of LP endings) at d=0, bisection on [-0.9999, 10] to 1e-9; under the literal inverted formula the three IRRs would instead be -8.48, -10.40, -11.75.

Identity NAV = paidIn - dists - feeCum - carry + portfolioPnl was asserted to the cent at all three checkpoints. Script: /tmp/qc-verify-1/verify.py; raw JSON: /tmp/qc-verify-1/results.json.
