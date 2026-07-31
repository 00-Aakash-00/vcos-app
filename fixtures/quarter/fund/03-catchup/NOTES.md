# 03-catchup fixture notes

## Why this fixture exists

01-meridian and 02-mini both carry `"catchUp": "none"`, so before this fixture the
catch-up branch of the carry waterfall had never executed under test. A real
production quarter close was the first run through it, and a partial (non-100%)
catch-up was being silently dropped: the code only recognised `catch_up == 100`
and let everything else fall through to the plain `carry_pct x excess` split.

Sable Creek is one ledger modelled twice, once under a 100% catch-up and once
under an 80% catch-up. `expected.json` carries `catchUpPct` on each checkpoint
and `scripts/quarter-math-check.mts` uses it to override the fund's own term, so
the same contributions, fees, marks and hurdle drive both branches and only the
carry line moves.

All three period ends are deliberate: they place the excess in each of the three
positions it can occupy relative to the tier, and only together do they pin the
whole formula.

At 2025-03-31 the excess is SMALLER than both tiers, so the tier is still open
and the catch-up rate is the whole answer (100% and 80% differ by exactly the
rate ratio). At 2025-12-31 the excess is LARGER than both tiers, so the tier
closes and total carry lands on `carry_pct x (pref + excess)` for both rates. A
fixture built only on the second case would not distinguish the two rates at
all.

Those two alone still leave a hole, which is why 2025-09-30 exists. Inside the
tier the answer is `p x excess` and the tier WIDTH cancels out, so 2025-03-31
cannot see a wrong C at all: it returns 58,924.01 whether C is computed as
`pref x c/(p - c)` or with the 100%-only `pref x c/(1 - c)`. At 2025-09-30 the
marks are set so the excess falls strictly BETWEEN the two tiers (0.2888 x pref,
against tier ratios of 0.25 and 0.3333), so the 100% rate is beyond its tier
while the 80% rate is still inside its own. It is the only checkpoint where the
two rates take different branches, and with 2025-12-31 it pins C from both
sides.

## Convention applied

Per `MATH_CONVENTIONS.md` and the extraction contract in
`src/lib/quarter/extract.ts`, a "P% catch-up" means the GP receives P% of every
distributed dollar in the catch-up tier (NOT that the GP catches up to P% of
full carry). The tier runs until the GP holds `carry_pct` of everything
distributed above return of capital, i.e. of (pref + tier). So with `p = P/100`
and `c = carry_pct`, the tier width C solves

```
p x C = c x (pref + C)   ->   C = pref x c / (p - c)
carry = p x min(excess, C) + c x max(0, excess - C)
```

`p = 1` reproduces the doc's 100% form `C = pref x c / (1 - c)` exactly, to the
bit. Equivalently `carry = min(p x excess, c x (pref + excess))`: below the
tier the GP takes p of everything, above it the GP holds its carry share of all
profit. A catch-up rate at or below the carry rate can never catch up (the GP
stays short of its share for every dollar of the tier), so there is no tier to
model and the plain split applies; that also covers `carry_pct = 100%`, where
the GP already takes the whole excess.

## Verified expectations

Values in `expected.json` were derived three ways on 2026-07-31 and agree to the
cent on every field of all six checkpoints: (1) the closed-form arithmetic
written out below, (2) an implementation of `MATH_CONVENTIONS.md` written
directly from the conventions doc rather than from `src/lib/quarter/py.ts`, and
(3) `FUND_MATH_PY` itself. 01-meridian and 02-mini were re-run under the fixed
carry block and still tie to their existing `expected.json` exactly, and the
100% branch was sweep-tested bit-identical (600k inputs) against the pre-fix
expression.

The 2025-09-30 pair was added afterwards, on the same terms: the tier width was
re-derived from scratch out of `MATH_CONVENTIONS.md` (not read off `py.ts`), the
marks were solved for the excess ratio wanted, and every figure — fees, pref
legs, excess, both carries, both NAVs, all four per-LP accounts, the positions
and both IRRs — was computed by hand before the harness was run. It agreed with
the implementation to the cent on the first run, with no field adjusted after
the fact.

The whole fixture was then mutation-tested to prove it can fail. Injecting each
regression into `FUND_MATH_PY` as a string (leaving the repo file untouched) and
re-running the six checkpoints gives:

| Mutant | 2025-03-31 | 2025-09-30 | 2025-12-31 |
|---|---|---|---|
| pre-fix plain split (80% leg) | caught 14,731.00 | caught 38,720.79 | caught 370,745.87 |
| 100%-only tier width (80% leg) | NOT caught | caught 139,260.47 | caught 485,007.56 |

All 100% legs are insensitive to both mutants by construction, which is the
point: they are the unchanged-behaviour control.

### Ledger

Committed 10,000,000 across Windrow 4,800,000 / Calder Bay 2,400,000 / Ostberg
2,400,000 / SCV Principals 400,000 (GP commit: fee exempt and carry exempt), so
the fee-bearing base is 9,600,000, gains allocate 48/24/24/4 percent over all
LPs and carry allocates 50/25/25/0 percent over the non-exempt 9,600,000.
Calls 3,000,000 on 2024-01-15, 2,000,000 on 2024-07-15, 2,000,000 on 2025-01-15
(paid in 7,000,000). One distribution of 3,000,000 on 2025-06-30 out of the
Halyard exit (3,000,000 proceeds against 2,000,000 cost relieved, 2025-06-15).

Fees: 2% on committed, no step-down, ACT/365 with inclusive day counts from
first close 2024-01-01. The quarter windows are 91 (leap Feb) / 91 / 92 / 92 /
90 / 91 / 92 / 92, so days = 456 through 2025-03-31, 639 through 2025-09-30 and
731 through 2025-12-31 (366 + 90, 366 + 273, 366 + 365). On the 9,600,000
fee-bearing base the annual fee is 192,000, giving fee_cum = 192,000 x 456/365 =
239,868.4932, 192,000 x 639/365 = 336,131.5068 and 192,000 x 731/365 =
384,526.0274; the quarter figures are Q1-2025 90 days = 47,342.4658 and both
Q3-2025 and Q4-2025 92 days = 48,394.5205. Per LP it is 96,000 x days/365
for Windrow and 48,000 x days/365 for each of Calder Bay and Ostberg — Windrow
119,934.25 / 168,065.75 / 192,263.01 at the three period ends.

### 2025-03-31 (tier still open)

Marks 2,400,000 / 2,800,000 / 1,550,000 against cost 2,000,000 / 2,500,000 /
1,500,000, so portfolio P&L = 400,000 + 300,000 + 50,000 = 750,000, all
unrealized. NAV before carry = 7,000,000 - 0 - 239,868.4932 + 750,000 =
7,510,131.5068, and with no distributions TV is the same number.

Hurdle 8% annual, d = (period_end - flow_date).days: 441, 259, 75 days.
3,000,000 x 1.08^(441/365) = 3,292,338.4736; 2,000,000 x 1.08^(259/365) =
2,112,258.7910; 2,000,000 x 1.08^(75/365) = 2,031,879.2284. Sum 7,436,476.4930
less contributed net 7,000,000 gives pref = 436,476.4930.

excess = 7,510,131.5068 - 7,000,000 - 436,476.4930 = 73,655.0139.

- 100% catch-up: C = 436,476.4930 x 0.2/0.8 = 109,119.1232. excess < C, tier
  still open, so the GP takes 100% of the excess: carry = 73,655.0139 ->
  **73,655.01**. Cross-check: carry equal to the whole excess means NAV falls
  back to paid in plus pref, and indeed 7,000,000 + 436,476.49 = 7,436,476.49,
  the reported NAV.
- 80% catch-up: C = 436,476.4930 x 0.2/0.6 = 145,492.1643. excess < C, so
  carry = 0.8 x 73,655.0139 = 58,924.0111 -> **58,924.01**.
- Before the fix the 80% case returned 0.2 x 73,655.0139 = 14,731.00, short by
  44,193.01 (a factor of four).

Carry allocates 50/25/25: 36,827.51 / 18,413.75 / 18,413.75 at 100% and
29,462.01 / 14,731.00 / 14,731.00 at 80%. Gains allocate 360,000 / 180,000 /
180,000 / 30,000. Windrow ending at 100% = 3,360,000 - 0 - 119,934.25 +
360,000 - 36,827.51 = 3,563,238.25.

### 2025-09-30 (excess lands BETWEEN the two tiers)

Halyard is already exited (cost 0, mark 0, 3,000,000 realized against 2,000,000
cost relieved). Marks are Pentwater 2,700,000 against 2,500,000 cost and
Grayling flat at 1,500,000, chosen precisely so the excess falls between C100
and C80: realized 1,000,000 plus unrealized 200,000 = 1,200,000 P&L. NAV before
carry = 7,000,000 - 3,000,000 - 336,131.5068 + 1,200,000 = 4,863,868.4932, and
TV = 4,863,868.4932 + 3,000,000 = 7,863,868.4932.

Hurdle legs at d = 624, 442, 258 for the calls and 92 for the distribution:
3,391,131.0857 + 2,176,076.3363 + 2,161,820.4453 - 3,058,763.3126 =
4,670,264.5546, less contributed net 4,000,000, so pref = 670,264.5546.

excess = 7,863,868.4932 - 7,000,000 - 670,264.5546 = 193,603.9385, which is
0.2888 x pref — above the 100% tier ratio of 0.25 and below the 80% ratio of
0.3333.

- 100% catch-up: C = 670,264.5546 x 0.2/0.8 = 167,566.1387. excess > C, so the
  tier CLOSES: 167,566.1387 + 0.2 x (193,603.9385 - 167,566.1387) =
  167,566.1387 + 5,207.5600 = 172,773.6986 -> **172,773.70**. Cross-check
  against the closed-tier identity: 0.2 x (670,264.5546 + 193,603.9385) =
  0.2 x 863,868.4932 = 172,773.6986.
- 80% catch-up: C = 670,264.5546 x 0.2/0.6 = 223,421.5182. excess < C, so the
  tier is still OPEN: carry = 0.8 x 193,603.9385 = 154,883.1508 ->
  **154,883.15**.
- So the partial catch-up pays the GP LESS than the full one here
  (154,883.15 against 172,773.70) even though its tier is still open: 80% has
  not finished catching up while 100% already has. This is the only checkpoint
  that shows that asymmetry.
- Before the fix the 80% case returned 0.2 x 193,603.9385 = 38,720.79, short by
  116,162.36. Under the 100%-only tier width it would return 139,260.47, short
  by 15,622.68 — the regression neither other checkpoint's 80% leg can see at
  2025-03-31.

NAV = 4,863,868.4932 - 172,773.6986 = **4,691,094.79** at 100% and
4,863,868.4932 - 154,883.1508 = **4,708,985.34** at 80%.

Carry allocates 50/25/25: 86,386.85 / 43,193.42 / 43,193.42 at 100% and
77,441.58 / 38,720.79 / 38,720.79 at 80%. Gains allocate 576,000 / 288,000 /
288,000 / 48,000. Windrow ending at 80% = 3,360,000 - 1,440,000 - 168,065.75 +
576,000 - 77,441.58 = 2,250,492.67 (and 2,241,547.40 at 100%). SCV Principals
nets 280,000 - 120,000 + 48,000 = 208,000 at BOTH rates, the control line that
moves if carry ever leaks onto the GP commit.

DPI = 3,000,000/7,000,000 = 0.4286 at both rates; TVPI = 1.0987 / 1.1013 and
RVPI = 0.6702 / 0.6727 at 100% / 80%.

### 2025-12-31 (tier closes)

Halyard is fully exited (cost 0, mark 0), Pentwater marks at 4,500,000 against
2,500,000 cost, Grayling flat at 1,500,000: realized 1,000,000 plus unrealized
2,000,000 = 3,000,000 P&L. NAV before carry = 7,000,000 - 3,000,000 -
384,526.0274 + 3,000,000 = 6,615,473.9726 and TV = 9,615,473.9726.

Hurdle legs at d = 716, 534, 350 for the calls and 184 for the distribution:
3,488,885.8362 + 2,238,357.2762 + 2,153,179.1818 - 3,118,677.6676 =
4,761,744.6267, less contributed net 4,000,000, so pref = 761,744.6267.

excess = 9,615,473.9726 - 7,000,000 - 761,744.6267 = 1,853,729.3459.

- 100% catch-up: C = 190,436.1567, below the excess, so the tier closes:
  190,436.1567 + 0.2 x 1,663,293.1892 = 523,094.7945 -> **523,094.79**.
- 80% catch-up: C = 253,914.8756, also below the excess: 0.8 x 253,914.8756 +
  0.2 x 1,599,814.4703 = 203,131.9005 + 319,962.8941 = 523,094.7945 ->
  **523,094.79**. Identical, as it must be: once the tier closes the GP holds
  c x (pref + excess) = 0.2 x 2,615,473.9726 whatever the catch-up rate was.
- Before the fix the 80% case returned 0.2 x 1,853,729.3459 = 370,745.87,
  short by 152,348.93.

Carry allocates 261,547.40 / 130,773.70 / 130,773.70; gains 1,440,000 /
720,000 / 720,000 / 120,000. Windrow ending = 3,360,000 - 1,440,000 -
192,263.01 + 1,440,000 - 261,547.40 = 2,906,189.59. The GP commit nets back to
its 280,000 contributed (120,000 distributed against 120,000 of allocated gain,
no fee, no carry).

### Net IRR

Future-value XIRR per the conventions doc: solve sum amt x (1+r)^(+d/365) = 0,
calls negative, distributions positive, post-carry NAV positive at d = 0,
bisection on [-0.9999, 10].

| Period end | 100% | 80% |
|---|---|---|
| 2025-03-31 | 8.0000% | 8.2699% |
| 2025-09-30 | 8.2436% | 8.4526% |
| 2025-12-31 | 20.9096% | 20.9096% |

2025-03-31 at 100% is exactly 8.000000%, and that is a free double-check rather
than a coincidence: inside the tier the GP takes the entire excess, so NAV falls
back to calls + pref, which is by definition the calls compounded forward at the
8% hurdle. It ties the pref schedule, the fee schedule and the IRR solver
together in one number. Wherever the two rates differ the LP nets more under the
partial catch-up, the direction a smaller catch-up rate must push.

### Identities asserted at all six checkpoints

NAV = paid in - distributions - fees - carry + portfolio P&L held to the cent;
implied fund cash stayed positive at 760,131.51, 663,868.49 and 615,473.97; the
fee schedule is a single contiguous window; every position with remaining cost
carries a mark; and the monthly-bucketed IRR cross-check agrees with the
bisection solver to 0 bps (a single sign change, so the polynomial has one
positive real root).

### Coverage summary

| Period end | excess vs tier | what it pins |
|---|---|---|
| 2025-03-31 | inside both | the `p x excess` branch and the rate itself; tier width cancels |
| 2025-09-30 | between the two | which branch each rate takes, and C for the partial rate |
| 2025-12-31 | beyond both | C via `p x C + c x (excess - C)`, plus rate-independence once closed |

Against the two regressions this fixture exists to hold down: the pre-fix bug (a
partial catch-up falling through to the plain `c x excess` split) is caught at
every 80% checkpoint, reporting 14,731.00 / 38,720.79 / 370,745.87 instead of
58,924.01 / 154,883.15 / 523,094.79. A wrong tier width (the 100%-only
`pref x c/(1 - c)` reused for every rate, a plausible edit since the conventions
doc only writes out the 100% form) is invisible at 2025-03-31 and is caught only
by 2025-09-30 (139,260.47 against 154,883.15) and 2025-12-31 (485,007.56 against
523,094.79). Dropping either of those two leaves the tier width unasserted.
