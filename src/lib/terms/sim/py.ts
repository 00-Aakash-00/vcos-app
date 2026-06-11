// The deterministic economics engine, run in E2B (valuation/run.ts pattern:
// base64-JSON in, one JSON line out). ALL arithmetic lives here; TypeScript only
// validates inputs and renders outputs. Self-checks (payout conservation,
// monotonicity) assert inside Python so a logic regression fails loudly instead
// of shipping a wrong number to a partner.
//
// Model: one new preferred series (the sheet's) + common (founders, employees/
// existing, option pool), with an optional standardized down round before exit
// to expose anti-dilution mechanics (BBWA vs full ratchet) and an optional
// pre-money pool top-up (founders absorb it). Fractions, not share counts:
// equivalent math, fewer moving parts.

export const SIM_PY = `
import base64, json, sys

def waterfall(exit_usd, inv_usd, pref_mult, participating, cap_x,
              f_inv, f_new, new_inv_usd, new_pref_mult, f_founders, f_employees):
    """Payouts for one exit. New-round preferred (down-round scenario) is senior
    to the analyzed series (last money in, standard assumption); both senior to
    common. Each preferred takes the better of its preference path or full
    conversion; capped participation takes preference + share until the cap,
    never less than conversion."""
    E = float(exit_usd)
    payouts = {"investor": 0.0, "new_investor": 0.0, "founders": 0.0, "employees": 0.0}

    # --- New (senior) preferred first: plain 1x non-participating assumption.
    remaining = E
    if new_inv_usd > 0:
        pref_new = new_inv_usd * new_pref_mult
        convert_new = f_new * E
        take_new = max(min(pref_new, remaining), 0.0)
        if convert_new > take_new:
            take_new = min(convert_new, remaining)
        payouts["new_investor"] = take_new
        remaining -= take_new

    # --- Analyzed series.
    pref = inv_usd * pref_mult
    convert = f_inv * E  # full as-converted share of the whole pie
    if not participating:
        take = min(max(pref, 0.0), remaining)
        if convert > take:
            take = min(convert, remaining)
    else:
        # Preference + pro-rata share of what's left after both preferences.
        residual = max(remaining - min(pref, remaining), 0.0)
        common_base = f_inv + f_founders + f_employees
        share = (f_inv / common_base) * residual if common_base > 0 else 0.0
        take = min(pref, remaining) + share
        if cap_x is not None:
            take = min(take, cap_x * inv_usd)
        # A capped participant converts instead when conversion beats the cap.
        if convert > take:
            take = min(convert, remaining)
        take = min(take, remaining)
    payouts["investor"] = take
    remaining -= take

    # --- Common splits the rest pro-rata (pool counts with employees).
    common_base = f_founders + f_employees
    if common_base > 0 and remaining > 0:
        payouts["founders"] = remaining * (f_founders / common_base)
        payouts["employees"] = remaining * (f_employees / common_base)
        remaining = 0.0

    total = sum(payouts.values())
    assert abs(total - E) <= max(1e-6 * E, 0.01), f"conservation broke: {total} vs {E}"
    return payouts

def ownership_after_down_round(f_inv0, f_founders0, f_employees0, inv_usd, post0,
                               raise2, drop_pct, full_ratchet):
    """Apply a standardized down round: new money raise2 at a price drop_pct
    below the current round's effective price. Anti-dilution repriced shares for
    the analyzed series via BBWA or full ratchet, then everyone dilutes by the
    new investor's stake. Fraction algebra over a notional share count."""
    S = 1_000_000.0                      # notional fully-diluted shares today
    p1 = post0 / S                       # current effective price per share
    p2 = p1 * (1.0 - drop_pct)           # down-round price
    inv_shares = f_inv0 * S
    founder_shares = f_founders0 * S
    employee_shares = f_employees0 * S

    if full_ratchet:
        # Conversion price resets to p2 entirely.
        new_conv = p2
    else:
        # Broad-based weighted average: NCP = OCP * (A + B) / (A + C)
        # A = fully diluted before, B = shares the new money would buy at OCP,
        # C = shares actually issued at the new price.
        A = S
        B = raise2 / p1
        C = raise2 / p2
        new_conv = p1 * (A + B) / (A + C)
    # Extra shares the protected series receives on conversion.
    inv_shares_adj = inv_shares * (p1 / new_conv)

    new_shares = raise2 / p2
    total = founder_shares + employee_shares + inv_shares_adj + new_shares
    return {
        "f_inv": inv_shares_adj / total,
        "f_new": new_shares / total,
        "f_founders": founder_shares / total,
        "f_employees": employee_shares / total,
    }

def crossover(inv_usd, pref_mult, f_inv):
    """Exit value above which a non-participating preference stops mattering."""
    if f_inv <= 0:
        return None
    return inv_usd * pref_mult / f_inv

def main():
    cfg = json.loads(base64.b64decode(sys.argv[1]).decode("utf-8"))
    round_usd = float(cfg["roundUsd"]); post = float(cfg["postUsd"])
    pref_mult = float(cfg["prefMultiple"])
    cap_x = cfg["participationCapX"]
    cap_x = float(cap_x) if cap_x is not None else None
    pool_pct = float(cfg["poolPct"]) / 100.0
    exits = [float(x) for x in cfg["exits"]]
    dr = cfg["downRound"]

    f_inv_raw = round_usd / post

    def fractions(pool_pre):
        """Cap-table fractions under the two pool conventions. Founders hold 75%
        of the non-investor, non-pool equity; existing employees 25% (a fixed,
        documented modeling assumption). The pool bucket rides with employees.
        pool_pre: pool carved from the pre-money, existing holders absorb it and
        the investor keeps round/post. pool_post: the pool dilutes everyone."""
        x = pool_pct
        if pool_pre:
            fi = f_inv_raw
            rest = max(1.0 - fi - x, 0.0)
        else:
            fi = f_inv_raw * (1.0 - x)
            rest = max((1.0 - f_inv_raw) * (1.0 - x), 0.0)
        ff = rest * 0.75
        fe = rest * 0.25 + x
        return fi, ff, fe

    combos = []
    for combo in range(16):
        participating = bool(combo & 1)
        full_ratchet = bool(combo & 2)
        down_round = bool(combo & 4)
        pool_pre = bool(combo & 8)

        fi, ff, fe = fractions(pool_pre)
        f_new = 0.0; new_inv = 0.0
        if down_round:
            o = ownership_after_down_round(fi, ff, fe, round_usd, post,
                                           float(dr["raiseUsd"]),
                                           float(dr["priceDropPct"]) / 100.0,
                                           full_ratchet)
            fi, f_new, ff, fe = o["f_inv"], o["f_new"], o["f_founders"], o["f_employees"]
            new_inv = float(dr["raiseUsd"])

        slices = []
        prev_founders = -1.0
        for E in exits:
            p = waterfall(E, round_usd, pref_mult, participating, cap_x,
                          fi, f_new, new_inv, 1.0, ff, fe)
            assert p["founders"] >= prev_founders - 0.01, "founder payout not monotone"
            prev_founders = p["founders"]
            slices.append({
                "exitUsd": E,
                "founders": round(p["founders"], 2),
                "employees": round(p["employees"], 2),
                "investor": round(p["investor"], 2),
                "newInvestor": round(p["new_investor"], 2),
            })

        combos.append({
            "combo": combo,
            "slices": slices,
            "crossoverUsd": (None if participating else
                             round(crossover(round_usd, pref_mult, fi), 2)),
            "ownership": {
                "founders": round(ff, 6), "employees": round(fe, 6),
                "investor": round(fi, 6), "newInvestor": round(f_new, 6),
            },
        })

    print(json.dumps({"combos": combos}))

main()
`.trim();
