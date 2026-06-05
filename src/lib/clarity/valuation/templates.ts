// Python valuation templates run in E2B. Each method is a pure function in the
// shared PY_LIB; runValuation injects `INPUTS = {...}` and appends the method's
// CALL line, which prints exactly one JSON line we parse back. Formulas follow the
// research brief (Venture Deals + Damodaran + standard VC method references) and
// are covered by worked-example tests. Libraries: numpy, numpy-financial, scipy.

export const PY_LIB = `
import json, math
import numpy as np
try:
    import numpy_financial as npf
except Exception:
    npf = None

def _round(x, n=4):
    try:
        return round(float(x), n)
    except Exception:
        return x

# ---- 1. round math (pre/post, ownership, dilution, option pool shuffle) ----
def round_math(pre_money, investment, pre_fd_shares, pool_pct=0.0):
    post_money = pre_money + investment
    investor_pct = investment / post_money
    if pool_pct and pool_pct > 0:
        # Pool created pre-money as pool_pct of POST-money FD shares (founder-dilutive).
        total_post_fd = pre_fd_shares / (1 - investor_pct - pool_pct)
        new_investor_shares = investor_pct * total_post_fd
        new_pool_shares = pool_pct * total_post_fd
        pps = investment / new_investor_shares
    else:
        pps = pre_money / pre_fd_shares
        new_investor_shares = investment / pps
        new_pool_shares = 0.0
        total_post_fd = pre_fd_shares + new_investor_shares
    founder_pct = pre_fd_shares / total_post_fd
    return {
        "post_money": _round(post_money, 2),
        "price_per_share": _round(pps, 6),
        "new_investor_shares": _round(new_investor_shares, 0),
        "new_pool_shares": _round(new_pool_shares, 0),
        "post_round_fd_shares": _round(total_post_fd, 0),
        "investor_pct": _round(investor_pct, 4),
        "founder_pct": _round(founder_pct, 4),
    }

# ---- 2. SAFE / convertible note conversion ----
def safe_conversion(investment, cap=None, discount=None, round_pps=None,
                    cap_denominator_shares=None, post_money=True):
    candidates = []
    if cap and cap_denominator_shares:
        candidates.append(cap / cap_denominator_shares)  # cap price
    if discount and round_pps:
        candidates.append(round_pps * (1 - discount))     # discount price
    if round_pps:
        candidates.append(round_pps)                      # no better than the round
    conversion_pps = min(candidates) if candidates else None
    shares = investment / conversion_pps if conversion_pps else None
    ownership = None
    if post_money and cap:
        ownership = investment / cap                      # locked at signing (post-money SAFE)
    return {
        "conversion_pps": _round(conversion_pps, 6) if conversion_pps else None,
        "shares_issued": _round(shares, 0) if shares else None,
        "ownership_pct_at_cap": _round(ownership, 4) if ownership is not None else None,
    }

def note_accrued(principal, rate, years, compound=False):
    amt = principal * ((1 + rate) ** years if compound else (1 + rate * years))
    return {"conversion_amount": _round(amt, 2)}

# ---- 3. VC method ----
def vc_method(investment, exit_value=None, exit_metric=None, exit_multiple=None,
              roi=None, irr=None, years=None, retention=1.0):
    if exit_value is None:
        exit_value = exit_metric * exit_multiple
    if roi is None:
        roi = (1 + irr) ** years
    post_money = exit_value / roi
    pre_money = post_money - investment
    investor_pct_now = investment / post_money
    required_pct_now = (investor_pct_now / retention) if retention else investor_pct_now
    return {
        "exit_value": _round(exit_value, 2),
        "post_money": _round(post_money, 2),
        "pre_money": _round(pre_money, 2),
        "investor_pct_now": _round(investor_pct_now, 4),
        "required_pct_now": _round(required_pct_now, 4),
    }

# ---- 4. Berkus (pre-revenue, 5 factors) ----
def berkus(factors, cap_per_factor=500000):
    total = 0.0
    capped = {}
    for k, v in factors.items():
        c = min(float(v), cap_per_factor)
        capped[k] = c
        total += c
    return {"pre_money": _round(total, 0), "factors": capped}

# ---- 5. Scorecard / Bill Payne ----
def scorecard(regional_avg, comparisons, weights):
    assert abs(sum(weights.values()) - 1.0) < 1e-6, "weights must sum to 1.0"
    multiplier = sum(weights[k] * comparisons[k] for k in weights)
    return {"multiplier": _round(multiplier, 4), "pre_money": _round(multiplier * regional_avg, 0)}

# ---- 6. Risk Factor Summation (12 factors, +/- increments) ----
def risk_factor_summation(base_value, scores, increment=250000):
    adjustment = sum(int(s) for s in scores.values()) * increment
    return {"adjustment": _round(adjustment, 0), "pre_money": _round(base_value + adjustment, 0)}

# ---- 7. First Chicago (scenario-weighted) ----
def first_chicago(scenarios):
    total_p = sum(p for _, p in scenarios)
    assert abs(total_p - 1.0) < 1e-6, "probabilities must sum to 1.0"
    val = sum(v * p for v, p in scenarios)
    return {"valuation": _round(val, 2)}

# ---- 8. Market multiples / comparables ----
def multiple_valuation(metric, multiple, net_debt=0.0):
    ev = metric * multiple
    return {"enterprise_value": _round(ev, 2), "equity_value": _round(ev - net_debt, 2)}

# ---- 9. Discounted Cash Flow ----
def dcf(fcfs, wacc, terminal_growth=None, exit_multiple=None, terminal_metric=None,
        net_debt=0.0, shares=None, mid_year=False):
    assert wacc is not None, "wacc required"
    pv_fcf = 0.0
    for t, cf in enumerate(fcfs, 1):
        period = (t - 0.5) if mid_year else t
        pv_fcf += cf / ((1 + wacc) ** period)
    n = len(fcfs)
    if terminal_growth is not None:
        assert wacc > terminal_growth, "wacc must exceed terminal growth"
        tv = fcfs[-1] * (1 + terminal_growth) / (wacc - terminal_growth)
    elif exit_multiple is not None and terminal_metric is not None:
        tv = terminal_metric * exit_multiple
    else:
        tv = 0.0
    pv_tv = tv / ((1 + wacc) ** n)
    ev = pv_fcf + pv_tv
    equity = ev - net_debt
    out = {
        "pv_fcf": _round(pv_fcf, 2),
        "terminal_value": _round(tv, 2),
        "pv_terminal_value": _round(pv_tv, 2),
        "enterprise_value": _round(ev, 2),
        "equity_value": _round(equity, 2),
    }
    if shares:
        out["value_per_share"] = _round(equity / shares, 4)
    return out

# ---- 10. Liquidation waterfall (1x non-participating vs participating) ----
def cap_table_waterfall(exit_value, series, common_shares):
    # series: [{name, investment, pref_mult, participating, cap(optional), as_conv_shares}]
    total_as_conv = common_shares + sum(s["as_conv_shares"] for s in series)
    # 1) decide each preferred: take pref, participate (pref + residual), or convert.
    decisions = {}
    prefs_taken = 0.0
    for s in series:
        name = s["name"]
        pref = s.get("pref_mult", 1.0) * s["investment"]
        as_conv_value = (s["as_conv_shares"] / total_as_conv) * exit_value
        if s.get("participating"):
            decisions[name] = {"mode": "participate", "pref": pref}
            prefs_taken += pref
        elif as_conv_value > pref:  # non-participating converts if as-converted is better
            decisions[name] = {"mode": "convert", "pref": 0.0}
        else:
            decisions[name] = {"mode": "pref", "pref": pref}
            prefs_taken += pref
    # 2) residual goes to common + (converted + participating) preferred, by as-converted shares.
    residual = max(float(exit_value) - prefs_taken, 0.0)
    residual_shares = common_shares + sum(
        s["as_conv_shares"] for s in series if decisions[s["name"]]["mode"] in ("participate", "convert")
    )
    payouts = {}
    for s in series:
        name = s["name"]
        d = decisions[name]
        share = (s["as_conv_shares"] / residual_shares) * residual if residual_shares else 0.0
        if d["mode"] == "pref":
            payouts[name] = {"converted": False, "payout": _round(d["pref"], 2)}
        elif d["mode"] == "convert":
            payouts[name] = {"converted": True, "payout": _round(share, 2)}
        else:  # participate, with optional cap
            total = d["pref"] + share
            cap = s.get("cap")
            if cap and total > cap * s["investment"]:
                total = cap * s["investment"]
            payouts[name] = {
                "participating": True,
                "pref": _round(d["pref"], 2),
                "participation": _round(share, 2),
                "payout": _round(total, 2),
            }
    common_payout = (common_shares / residual_shares) * residual if residual_shares else 0.0
    return {"common_payout": _round(common_payout, 2), "series": payouts}
`.trim();

// The CALL line per method: reads INPUTS (a dict) and prints the JSON result.
export const CALLS: Record<string, string> = {
  round_math: "print(json.dumps(round_math(**INPUTS)))",
  safe_conversion: "print(json.dumps(safe_conversion(**INPUTS)))",
  note_accrued: "print(json.dumps(note_accrued(**INPUTS)))",
  vc_method: "print(json.dumps(vc_method(**INPUTS)))",
  berkus: "print(json.dumps(berkus(**INPUTS)))",
  scorecard: "print(json.dumps(scorecard(**INPUTS)))",
  risk_factor_summation: "print(json.dumps(risk_factor_summation(**INPUTS)))",
  first_chicago: "print(json.dumps(first_chicago(INPUTS['scenarios'])))",
  multiple_valuation: "print(json.dumps(multiple_valuation(**INPUTS)))",
  dcf: "print(json.dumps(dcf(**INPUTS)))",
  cap_table_waterfall:
    "print(json.dumps(cap_table_waterfall(INPUTS['exit_value'], INPUTS['series'], INPUTS['common_shares'])))",
};
