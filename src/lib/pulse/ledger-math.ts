// Deterministic ledger math in E2B (the valuation-templates contract: a PY_LIB
// of pure functions, base64-JSON INPUTS, one printed JSON line). Everything a
// brief or table may show — deltas, run rates, derived burn, implied runway —
// is computed HERE, never by a model. The same job emits brief_audit_ref: the
// display-rounded value set the numeral audit checks generated prose against.

import { runPythonJson } from "@/lib/clarity/e2b";

export interface LedgerSeriesInput {
  unit: "usd" | "pct" | "count" | "months";
  kind: "point_in_time" | "flow";
  direction: "up" | "down";
  label: string;
  points: { as_of: string; value: number }[]; // oldest -> newest
}

export interface LedgerMathInput {
  metrics: Record<string, LedgerSeriesInput>;
  today: string; // ISO date
}

export interface MetricComputed {
  label: string;
  unit: string;
  latest: { as_of: string; value: number } | null;
  prior: { as_of: string; value: number } | null;
  delta_abs: number | null;
  delta_pct: number | null; // percent, latest vs prior
  points: number;
  stale_days: number | null; // age of the latest point vs today
}

export interface DerivedComputed {
  key: string;
  label: string;
  unit: string;
  value: number | null;
  basis: string; // code-built provenance line ("cash ÷ net burn", "MRR × 12")
  as_of: string | null;
}

export interface LedgerMathOutput {
  metrics: Record<string, MetricComputed>;
  derived: DerivedComputed[];
  net_burn: {
    value: number | null;
    source: "reported" | "derived_from_cash" | "none";
    as_of: string | null;
  };
  runway_months: number | null; // implied: cash / net burn
  data_quality: string[];
  audit: Record<string, string>; // display-rounded values, keyed for the numeral audit
}

// Display rounding + the audit reference live in Python beside the math so the
// rounded values can never drift from the computed ones.
const PY_LIB = `
import json

def _iso_days(a, b):
    from datetime import date
    ya, ma, da = [int(x) for x in a.split("-")]
    yb, mb, db = [int(x) for x in b.split("-")]
    return (date(yb, mb, db) - date(ya, ma, da)).days

def fmt_usd(v):
    v = float(v)
    sign = "-" if v < 0 else ""
    a = abs(v)
    if a >= 1_000_000:
        return f"{sign}\\u0024{round(a / 100_000) / 10:g}M"
    if a >= 1_000:
        return f"{sign}\\u0024{round(a / 10_000) * 10:g}k"
    return f"{sign}\\u0024{a:g}"

def fmt_value(v, unit):
    if v is None:
        return None
    if unit == "usd":
        return fmt_usd(v)
    if unit == "pct":
        return f"{round(float(v))}%"
    if unit == "months":
        return f"{round(float(v))} months"
    return f"{round(float(v))}"

def series_stats(key, m, today):
    pts = sorted(m.get("points", []), key=lambda p: p["as_of"])
    latest = pts[-1] if pts else None
    prior = pts[-2] if len(pts) > 1 else None
    delta_abs = (latest["value"] - prior["value"]) if latest and prior else None
    delta_pct = None
    if latest and prior and prior["value"] not in (0, None):
        delta_pct = round(100.0 * (latest["value"] - prior["value"]) / abs(prior["value"]), 1)
    stale = _iso_days(latest["as_of"], today) if latest else None
    return {
        "label": m.get("label", key),
        "unit": m.get("unit", "usd"),
        "latest": latest,
        "prior": prior,
        "delta_abs": delta_abs,
        "delta_pct": delta_pct,
        "points": len(pts),
        "stale_days": stale,
    }

def compute(inputs):
    metrics = {k: series_stats(k, m, inputs["today"]) for k, m in inputs["metrics"].items()}
    quality = []
    audit = {}
    derived = []

    def latest_of(key):
        s = metrics.get(key)
        return s["latest"] if s and s["latest"] else None

    # Net burn: the reported figure wins; else the trailing cash delta rate.
    burn = latest_of("burn")
    net_burn = {"value": None, "source": "none", "as_of": None}
    if burn:
        net_burn = {"value": float(burn["value"]), "source": "reported", "as_of": burn["as_of"]}
    else:
        cash_series = sorted(inputs["metrics"].get("cash", {}).get("points", []), key=lambda p: p["as_of"])
        if len(cash_series) >= 2:
            a, b = cash_series[-2], cash_series[-1]
            days = _iso_days(a["as_of"], b["as_of"])
            if days > 0 and a["value"] > b["value"]:
                monthly = (a["value"] - b["value"]) * 30.0 / days
                net_burn = {"value": round(monthly, 2), "source": "derived_from_cash", "as_of": b["as_of"]}
                quality.append("Net burn is computed from the change in cash, not a reported figure.")
            elif days > 0:
                net_burn = {"value": 0.0, "source": "derived_from_cash", "as_of": b["as_of"]}
                quality.append("Cash grew over the last two points; net burn reads as zero.")

    # Implied runway: cash / net burn (independent of any founder-stated runway).
    runway = None
    cash = latest_of("cash")
    if cash and net_burn["value"] and net_burn["value"] > 0:
        runway = round(float(cash["value"]) / net_burn["value"], 1)
        derived.append({
            "key": "implied_runway", "label": "Implied runway", "unit": "months",
            "value": runway, "basis": "cash \\u00f7 net burn", "as_of": cash["as_of"],
        })

    # ARR run rate from MRR — derived and labeled, never a ledger metric.
    mrr = latest_of("mrr")
    if mrr and not latest_of("arr"):
        derived.append({
            "key": "arr_run_rate", "label": "ARR run rate", "unit": "usd",
            "value": round(float(mrr["value"]) * 12, 2), "basis": "MRR \\u00d7 12", "as_of": mrr["as_of"],
        })

    # Annualized revenue from the latest monthly flow point.
    rev = inputs["metrics"].get("revenue")
    if rev:
        pts = sorted(rev.get("points", []), key=lambda p: p["as_of"])
        if pts and rev.get("kind") == "flow":
            derived.append({
                "key": "revenue_run_rate", "label": "Revenue run rate", "unit": "usd",
                "value": round(float(pts[-1]["value"]) * 12, 2),
                "basis": "latest monthly revenue \\u00d7 12", "as_of": pts[-1]["as_of"],
            })

    for k, s in metrics.items():
        if s["points"] == 1:
            quality.append(f"{s['label']} has a single confirmed point; no trend yet.")
        if s["latest"] and s["stale_days"] is not None and s["stale_days"] > 75:
            quality.append(f"{s['label']} is {s['stale_days']} days old.")
        if s["latest"]:
            audit[k] = fmt_value(s["latest"]["value"], s["unit"])
        if s["delta_pct"] is not None:
            audit[k + "_delta_pct"] = f"{round(s['delta_pct']):g}%"
    if net_burn["value"] is not None:
        audit["net_burn"] = fmt_value(net_burn["value"], "usd")
    if runway is not None:
        audit["implied_runway"] = fmt_value(runway, "months")
    for d in derived:
        audit[d["key"]] = fmt_value(d["value"], d["unit"])
    if not latest_of("cash"):
        quality.append("No confirmed cash balance yet.")

    return {
        "metrics": metrics,
        "derived": derived,
        "net_burn": net_burn,
        "runway_months": runway,
        "data_quality": quality,
        "audit": {k: v for k, v in audit.items() if v is not None},
    }
`.trim();

const CALL = `print(json.dumps(compute(INPUTS)))`;

export async function runLedgerMath(input: LedgerMathInput): Promise<LedgerMathOutput> {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  const code = `import json, base64\nINPUTS = json.loads(base64.b64decode("${payload}").decode())\n${PY_LIB}\n${CALL}`;
  return runPythonJson<LedgerMathOutput>(code);
}
