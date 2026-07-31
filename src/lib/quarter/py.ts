// The Quarter Close fund-math python source (the ledger-math contract: a
// PY_LIB of pure functions, base64-JSON INPUTS, one printed JSON line).
// Fees, carry accrual, capital-account roll-forwards, XIRR, TVPI/DPI/RVPI —
// every number a pack may show is computed HERE, never by a model.
// Semantics: fixtures/quarter/MATH_CONVENTIONS.md (inclusive day counts,
// step-down boundary pins, hurdle formula, recallable-distribution rules).

export const FUND_MATH_PY = `
import json
from datetime import date, timedelta

def _d(s):
    y, m, dd = [int(x) for x in s.split("-")]
    return date(y, m, dd)

def _days_incl(a, b):
    return (b - a).days + 1

def _q_start(dt):
    return date(dt.year, 3 * ((dt.month - 1) // 3) + 1, 1)

def _q_end(dt):
    qs = _q_start(dt)
    if qs.month == 10:
        return date(qs.year, 12, 31)
    return date(qs.year, qs.month + 3, 1) - timedelta(days=1)

def _iter_quarters(start, end):
    cur = _q_start(start)
    while cur <= end:
        qe = _q_end(cur)
        yield (max(cur, start), min(qe, end))
        cur = qe + timedelta(days=1)

def _r2(v):
    return round(float(v) + 0.0, 2)

def _position_cost_at(pos, asof):
    cost = 0.0
    for ev in pos["events"]:
        if _d(ev["date"]) > asof:
            continue
        k = ev["kind"]
        if k in ("investment", "follow_on"):
            cost += ev["amountUsd"]
        elif k == "proceeds":
            cost -= ev.get("costRelievedUsd") or 0.0
        elif k == "write_off":
            cost -= ev["amountUsd"]
    return cost

def _fees_for_lp(lp, fund, positions, first_close, period_end, total_committed):
    if lp.get("feeExempt"):
        return (0.0, 0.0)
    override = lp.get("feePctOverride")
    cum = 0.0
    this_q = 0.0
    this_q_start = _q_start(period_end)
    for (qs, qe) in _iter_quarters(first_close, period_end):
        for w in fund["feeWindows"]:
            ws = max(qs, _d(w["start"]))
            we = min(qe, _d(w["end"]) if w["end"] else period_end)
            if ws > we:
                continue
            rate = (override if override is not None else w["annualPct"]) / 100.0
            days = _days_incl(ws, we)
            if w["basis"] == "committed":
                amt = lp["committedUsd"] * rate * days / 365.0
            else:
                # invested / net_invested: identical under explicit cost relief
                # (write-offs already removed). Sampled at the quarter START.
                basis_amt = sum(_position_cost_at(p, _q_start(qs)) for p in positions)
                amt = (lp["committedUsd"] / total_committed) * basis_amt * rate * days / 365.0
            cum += amt
            if _q_start(qs) == this_q_start:
                this_q += amt
    return (cum, this_q)

def _pref_balance(flows, hurdle_pct, compounding, period_end):
    if not hurdle_pct:
        return 0.0
    r = hurdle_pct / 100.0
    acc = 0.0
    net = 0.0
    for f in flows:
        dd = (period_end - _d(f["date"])).days
        sign = 1.0 if f["kind"] == "call" else -1.0
        amt = f["amountUsd"]
        g = (1.0 + r) ** (dd / 365.0) if compounding == "annual" else 1.0 + r * dd / 365.0
        acc += sign * amt * g
        net += sign * amt
    return max(0.0, acc - net)

def _xirr(flows_dated, period_end):
    # flows_dated: [(date, amount)] with calls negative, dists + terminal NAV
    # positive. FUTURE-VALUE form: each flow compounds FORWARD to the period
    # end (d days), algebraically identical to the standard NPV-form XIRR.
    # (The discounted-backward form with d measured from the period end
    # INVERTS the rate: a -100 call one year before a +110 terminal NAV must
    # read +10%, not -9.09%. The double-blind fixture verification pinned
    # this; see fixtures/quarter/fund/01-meridian/NOTES.md.)
    def npv(rate):
        s = 0.0
        for (fd, amt) in flows_dated:
            dd = (period_end - fd).days
            s += amt * ((1.0 + rate) ** (dd / 365.0))
        return s
    lo, hi = -0.9999, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2.0
        f_mid = npv(mid)
        if abs(f_mid) < 1e-9:
            return mid
        if f_lo * f_mid < 0:
            hi = mid
            f_hi = f_mid
        else:
            lo = mid
            f_lo = f_mid
    return (lo + hi) / 2.0

def _monthly_buckets(flows_dated, period_end):
    first = min(fd for (fd, _) in flows_dated)
    def midx(fd):
        return (fd.year - first.year) * 12 + (fd.month - first.month)
    last = midx(period_end)
    arr = [0.0] * (last + 1)
    for (fd, amt) in flows_dated:
        arr[min(midx(fd), last)] += amt
    return arr

def _bisect_poly_irr(arr):
    # Periodic IRR of a bucketed flow array by bisection (future-value form):
    # f(r) = sum arr[i] * (1+r)^(n-i). Independent of numpy's eigen solver.
    n = len(arr) - 1
    def f(rate):
        return sum(a * ((1.0 + rate) ** (n - i)) for i, a in enumerate(arr))
    lo, hi = -0.9999, 10.0
    f_lo, f_hi = f(lo), f(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2.0
        fm = f(mid)
        if abs(fm) < 1e-9:
            return mid
        if f_lo * fm < 0:
            hi = mid
            f_hi = fm
        else:
            lo = mid
            f_lo = fm
    return (lo + hi) / 2.0

def _irr_solver_crosscheck(flows_dated, period_end):
    # Two INDEPENDENT solvers (our bisection vs numpy-financial's eigenvalue
    # method) on IDENTICAL monthly-bucketed inputs must agree. Date-granularity
    # correctness is pinned separately by the hand-computed golden fixtures, so
    # this check isolates sign conventions and solver bugs.
    try:
        import numpy_financial as npf
    except Exception:
        return None
    if not flows_dated:
        return None
    arr = _monthly_buckets(flows_dated, period_end)
    r_npf = npf.irr(arr)
    if r_npf is None or (isinstance(r_npf, float) and (r_npf != r_npf)):
        return None
    r_ours = _bisect_poly_irr(arr)
    if r_ours is None:
        return None
    a_npf = (1.0 + float(r_npf)) ** 12 - 1.0
    a_ours = (1.0 + r_ours) ** 12 - 1.0
    return (a_ours, a_npf)

def _fmt_usd(v):
    sign = "-" if v < 0 else ""
    return f"{sign}\\u0024{abs(v):,.2f}"

def compute(inputs):
    fund = inputs["fund"]
    period_end = _d(inputs["periodEnd"])
    first_close = _d(fund["firstCloseDate"])
    lps = inputs["lps"]
    flows = inputs["flows"]
    positions = inputs["positions"]
    checks = []
    total_committed = sum(l["committedUsd"] for l in lps)

    # ---- fee windows sanity: contiguous, dated, no gaps ----
    ws = fund["feeWindows"]
    sched_ok = len(ws) > 0 and _d(ws[0]["start"]) <= first_close
    for i in range(1, len(ws)):
        prev_end = ws[i - 1]["end"]
        if prev_end is None or _d(ws[i]["start"]) != _d(prev_end) + timedelta(days=1):
            sched_ok = False
    if ws and ws[-1]["end"] is not None and _d(ws[-1]["end"]) < period_end:
        sched_ok = False
    checks.append({"key": "fee_schedule_contiguous", "pass": bool(sched_ok),
                   "detail": "fee windows are dated, contiguous, and cover the period" if sched_ok
                   else "fee windows have a gap, overlap, or end before the period"})

    # ---- per-LP flows ----
    by_lp = {l["lpId"]: {"calls": 0.0, "dists": 0.0, "recallable": 0.0} for l in lps}
    for f in flows:
        b = by_lp.get(f["lpId"])
        if b is None:
            continue
        if _d(f["date"]) > period_end:
            continue
        if f["kind"] == "call":
            b["calls"] += f["amountUsd"]
        elif f["kind"] == "distribution":
            b["dists"] += f["amountUsd"]
        else:
            b["recallable"] += f["amountUsd"]

    paid_in = sum(b["calls"] for b in by_lp.values())
    dists_ordinary = sum(b["dists"] for b in by_lp.values())
    dists_recallable = sum(b["recallable"] for b in by_lp.values())
    dists_all = dists_ordinary + dists_recallable

    # ---- portfolio P&L ----
    realized = 0.0
    invested_total_all = 0.0
    proceeds_total = 0.0
    per_position = []
    unmarked = []
    unrealized = 0.0
    for p in positions:
        cost_now = _position_cost_at(p, period_end)
        invested = sum(e["amountUsd"] for e in p["events"]
                       if e["kind"] in ("investment", "follow_on") and _d(e["date"]) <= period_end)
        pos_realized = 0.0
        for e in p["events"]:
            if _d(e["date"]) > period_end:
                continue
            if e["kind"] == "proceeds":
                pos_realized += e["amountUsd"] - (e.get("costRelievedUsd") or 0.0)
                proceeds_total += e["amountUsd"]
            elif e["kind"] == "write_off":
                pos_realized -= e["amountUsd"]
        realized += pos_realized
        mark = p.get("markUsd")
        if cost_now > 0.005 and mark is None:
            unmarked.append(p["name"])
        fmv = float(mark) if mark is not None else 0.0
        unrealized += fmv - cost_now
        invested_total_all += invested
        gross_proceeds = sum(e["amountUsd"] for e in p["events"]
                             if e["kind"] == "proceeds" and _d(e["date"]) <= period_end)
        per_position.append({
            "positionId": p["positionId"], "name": p["name"],
            "totalInvested": _r2(invested), "cost": _r2(cost_now),
            "realized": _r2(gross_proceeds), "fmv": _r2(fmv),
            "moic": round((gross_proceeds + fmv) / invested, 4) if invested > 0 else None,
        })
    pnl = realized + unrealized
    checks.append({"key": "positions_marked", "pass": len(unmarked) == 0,
                   "detail": "every held position carries a mark" if not unmarked
                   else "unmarked positions: " + ", ".join(unmarked)})

    # ---- fees ----
    lp_fees = {}
    fee_cum_total = 0.0
    fee_q_total = 0.0
    for l in lps:
        cum, this_q = _fees_for_lp(l, fund, positions, first_close, period_end, total_committed)
        lp_fees[l["lpId"]] = (cum, this_q)
        fee_cum_total += cum
        fee_q_total += this_q

    # ---- carry accrual (european, whole-fund) ----
    carry_cfg = fund["carry"]
    pref = _pref_balance([f for f in flows if _d(f["date"]) <= period_end],
                         carry_cfg.get("hurdlePct"), carry_cfg.get("compounding", "annual"), period_end)
    nav_before_carry = paid_in - dists_all - fee_cum_total + pnl
    tv = nav_before_carry + dists_all
    excess = max(0.0, tv - paid_in - pref)
    cpct = carry_cfg["pct"] / 100.0
    cupct = (carry_cfg.get("catchUpPct") or 0.0) / 100.0
    if excess <= 0:
        carry_total = 0.0
    elif cupct > cpct and pref > 0:
        # The catch-up tier pays the GP cupct of every dollar until the GP holds
        # cpct of (pref + tier), so the tier width C solves cupct*C = cpct*(pref
        # + C), i.e. C = pref*cpct/(cupct - cpct). At cupct = 1.0 this is the
        # 100% form, unchanged to the cent. A PARTIAL catch-up used to fall
        # through to the plain split below, silently understating carry.
        catchup_full = pref * cpct / (cupct - cpct)
        carry_total = cupct * min(excess, catchup_full) + cpct * max(0.0, excess - catchup_full)
    else:
        # No catch-up, or one that can never catch up: cupct <= cpct leaves the
        # GP short of its carry share for every dollar of the tier, so there is
        # no tier to model. That covers cpct == 1.0 (100% carry, the GP already
        # takes the whole excess) and the cupct - cpct division by zero.
        carry_total = cpct * excess

    # ---- allocations + roll-forward ----
    non_exempt_committed = sum(l["committedUsd"] for l in lps if not l.get("carryExempt"))
    per_lp = []
    nav = 0.0
    for l in lps:
        b = by_lp[l["lpId"]]
        share_all = l["committedUsd"] / total_committed if total_committed > 0 else 0.0
        gain = pnl * share_all
        carry_lp = 0.0
        if not l.get("carryExempt") and non_exempt_committed > 0:
            carry_lp = carry_total * (l["committedUsd"] / non_exempt_committed)
        fees_lp = lp_fees[l["lpId"]][0]
        ending = b["calls"] - (b["dists"] + b["recallable"]) - fees_lp + gain - carry_lp
        nav += ending
        per_lp.append({
            "lpId": l["lpId"], "name": l["name"],
            "contributions": _r2(b["calls"]),
            "distributions": _r2(b["dists"] + b["recallable"]),
            "distributionsRecallable": _r2(b["recallable"]),
            "feesCum": _r2(fees_lp),
            "gainLossAllocated": _r2(gain),
            "carryAllocated": _r2(carry_lp),
            "ending": _r2(ending),
            "unfundedCommitment": _r2(l["committedUsd"] - b["calls"] + b["recallable"]),
        })

    # ---- metrics ----
    dpi = round(dists_ordinary / paid_in, 4) if paid_in > 0 else None
    tvpi = round((dists_all + nav) / paid_in, 4) if paid_in > 0 else None
    rvpi = round(nav / paid_in, 4) if paid_in > 0 else None

    flows_dated = []
    for f in flows:
        fd = _d(f["date"])
        if fd > period_end:
            continue
        amt = -f["amountUsd"] if f["kind"] == "call" else f["amountUsd"]
        flows_dated.append((fd, amt))
    flows_dated.append((period_end, nav))
    irr = _xirr(flows_dated, period_end)
    irr_pct = round(irr * 100.0, 2) if irr is not None else None

    xc = _irr_solver_crosscheck(flows_dated, period_end)
    if irr is not None and xc is not None:
        a_ours, a_npf = xc
        agree = abs(a_ours - a_npf) <= 0.0025
        checks.append({"key": "irr_crosscheck", "pass": bool(agree),
                       "detail": f"bisection {a_ours*100:.2f}% vs numpy-financial {a_npf*100:.2f}% on identical buckets (25 bps tolerance)"})
    else:
        checks.append({"key": "irr_crosscheck", "pass": False,
                       "detail": "IRR could not be cross-checked (no sign change or numpy-financial missing)"})

    # ---- identities ----
    ident = paid_in - dists_all - fee_cum_total + pnl - carry_total
    checks.append({"key": "nav_identity", "pass": abs(nav - ident) <= 0.01,
                   "detail": f"sum of LP endings {nav:.2f} vs identity {ident:.2f}"})
    if tvpi is not None and paid_in > 0:
        tvpi_ident = (dists_all + nav) / paid_in
        checks.append({"key": "tvpi_identity", "pass": abs(tvpi - tvpi_ident) <= 0.0001,
                       "detail": "TVPI equals (all distributions + NAV) / paid-in"})
        wedge = dists_recallable / paid_in
        if wedge > 0:
            checks.append({"key": "recallable_wedge", "pass": True,
                           "detail": f"TVPI exceeds DPI + RVPI by the recallable wedge ({wedge:.4f}x)"})
    cash = paid_in - dists_all - fee_cum_total - invested_total_all + proceeds_total
    checks.append({"key": "cash_nonnegative", "pass": cash >= -0.01,
                   "detail": f"implied fund cash at period end {cash:.2f}"})

    # ---- recycling ----
    cap_pct = fund.get("recyclingCapPct")
    cap_usd = _r2(total_committed * cap_pct / 100.0) if cap_pct is not None else None
    warning = None
    if cap_usd is not None and dists_recallable > cap_usd:
        warning = f"recallable distributions {_fmt_usd(dists_recallable)} exceed the recycling cap {_fmt_usd(cap_usd)}"

    # ---- audit (display-rounded beside the math) ----
    audit = {
        "paid_in": _fmt_usd(_r2(paid_in)),
        "distributions": _fmt_usd(_r2(dists_all)),
        "nav": _fmt_usd(_r2(nav)),
        "fee_quarter": _fmt_usd(_r2(fee_q_total)),
        "fee_cum": _fmt_usd(_r2(fee_cum_total)),
        "carry_accrual": _fmt_usd(_r2(carry_total)),
    }
    if dpi is not None:
        audit["dpi"] = f"{dpi:.2f}x"
    if tvpi is not None:
        audit["tvpi"] = f"{tvpi:.2f}x"
    if rvpi is not None:
        audit["rvpi"] = f"{rvpi:.2f}x"
    if irr_pct is not None:
        audit["net_irr"] = f"{irr_pct:.1f}%"
    for lp in per_lp:
        audit["lp_ending:" + lp["name"]] = _fmt_usd(lp["ending"])

    return {
        "fund": {
            "paidIn": _r2(paid_in),
            "distributions": _r2(dists_all),
            "distributionsRecallable": _r2(dists_recallable),
            "feeCum": _r2(fee_cum_total),
            "feeQuarter": _r2(fee_q_total),
            "carryAccrual": _r2(carry_total),
            "portfolioPnl": _r2(pnl),
            "nav": _r2(nav),
            "cashBalance": _r2(cash),
            "dpi": dpi, "tvpi": tvpi, "rvpi": rvpi, "netIrrPct": irr_pct,
        },
        "perLp": per_lp,
        "perPosition": per_position,
        "checks": checks,
        "recycling": {"usedUsd": _r2(dists_recallable), "capUsd": cap_usd, "warning": warning},
        "audit": audit,
    }
`.trim();
