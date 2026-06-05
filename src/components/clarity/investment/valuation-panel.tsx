"use client";

import { Calculator, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { runValuationAction } from "@/lib/clarity/valuation/actions";
import {
  getMethod,
  type InputField,
  methodsForStage,
  SCORE_OPTIONS,
  VALUATION_METHODS,
} from "@/lib/clarity/valuation/methods";
import type { ValuationView } from "@/lib/clarity/valuation/queries";

function humanize(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Format a numeric output for non-technical readers (never JSON).
function formatNumber(key: string, v: number): string {
  const k = key.toLowerCase();
  if (k.includes("shares")) return Math.round(v).toLocaleString("en-US");
  if (k.includes("pct") || k.includes("percent")) return `${(v * 100).toFixed(1)}%`;
  if (k.includes("pps") || k.includes("per_share")) return `$${v.toFixed(4)}`;
  if (k.includes("multiplier")) return v.toFixed(3);
  if (Math.abs(v) >= 1000) return `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return String(v);
}

// Render any output value as labeled, human-readable content (recurses into the
// breakdown objects some methods return, e.g. the waterfall per-series payouts).
function ResultValue({ k, value }: { k: string; value: unknown }) {
  if (typeof value === "number") {
    return (
      <span className="text-black text-sm tabular-nums" style={monoFont}>
        {formatNumber(k, value)}
      </span>
    );
  }
  if (typeof value === "boolean")
    return <span className="text-black/70 text-sm">{value ? "Yes" : "No"}</span>;
  if (value && typeof value === "object") {
    return (
      <div className="mt-1 flex flex-col gap-1 border-black/10 border-l pl-3">
        {Object.entries(value as Record<string, unknown>).map(([ck, cv]) => (
          <div key={ck} className="flex items-baseline justify-between gap-3">
            <span className="text-[10px] text-black/40 uppercase tracking-[0.1em]" style={monoFont}>
              {humanize(ck)}
            </span>
            <ResultValue k={ck} value={cv} />
          </div>
        ))}
      </div>
    );
  }
  return <span className="text-black/70 text-sm">{String(value ?? "")}</span>;
}

function FieldInput({
  field,
  value,
  invalid,
  onChange,
}: {
  field: InputField;
  value: string;
  invalid: boolean;
  onChange: (v: string) => void;
}) {
  const border = invalid ? "border-black/50" : "border-black/25";
  if (field.unit === "score") {
    return (
      <select
        id={field.key}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-10 w-full appearance-none border border-dashed bg-transparent px-3 text-sm outline-none transition-colors focus:border-black/40 ${border}`}
      >
        <option value="">Select</option>
        {SCORE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const prefix = field.unit === "dollars" ? "$" : null;
  const suffix = field.unit === "percent" ? "%" : field.unit === "multiple" ? "x" : null;
  return (
    <div className="relative">
      {prefix ? (
        <span
          className="-translate-y-1/2 absolute top-1/2 left-3 text-black/40 text-sm"
          style={monoFont}
        >
          {prefix}
        </span>
      ) : null}
      <input
        id={field.key}
        type="text"
        inputMode="decimal"
        value={value}
        placeholder={field.hint}
        onChange={(e) => onChange(e.target.value)}
        className={`h-10 w-full border border-dashed bg-transparent text-sm outline-none transition-colors focus:border-black/40 ${border} ${prefix ? "pl-6" : "pl-3"} ${suffix ? "pr-7" : "pr-3"}`}
      />
      {suffix ? (
        <span
          className="-translate-y-1/2 absolute top-1/2 right-3 text-black/40 text-sm"
          style={monoFont}
        >
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

export function ValuationPanel({
  companyProfileId,
  stage,
  valuations,
}: {
  companyProfileId: string;
  stage: string | null;
  valuations: ValuationView[];
}) {
  const router = useRouter();
  const suggested = useMemo(() => methodsForStage(stage), [stage]);
  const [methodKey, setMethodKey] = useState(suggested[0]?.key ?? VALUATION_METHODS[0].key);
  const [values, setValues] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  const method = getMethod(methodKey);

  function selectMethod(key: string) {
    setMethodKey(key);
    setValues({});
    setMissing([]);
    setResult(null);
  }

  async function run() {
    if (!method) return;
    setRunning(true);
    setResult(null);
    try {
      const res = await runValuationAction(companyProfileId, methodKey, values);
      if (res.ok) {
        setResult(res.data.outputs);
        setMissing([]);
        toast("Valuation computed");
        router.refresh();
      } else {
        setMissing(res.missing ?? []);
        toast.error(res.error);
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
          Method {stage ? `. suggested for ${stage}` : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          {VALUATION_METHODS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => selectMethod(m.key)}
              className={`rounded-md border px-3 py-1.5 font-medium text-xs transition-colors ${
                m.key === methodKey
                  ? "border-black/40 bg-black text-white"
                  : suggested.some((s) => s.key === m.key)
                    ? "border-black/25 text-black hover:bg-black/5"
                    : "border-black/15 text-black/55 hover:bg-black/5"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {method ? (
        <div className="border border-black/25 border-dashed p-4">
          <p className="mb-3 text-black/60 text-sm">{method.blurb}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {method.inputs.map((inp) => (
              <label key={inp.key} htmlFor={inp.key} className="flex flex-col gap-1">
                <span
                  className="text-[10px] text-black/45 uppercase tracking-[0.15em]"
                  style={monoFont}
                >
                  {inp.label}
                  {inp.required ? <span className="text-black/30"> . required</span> : null}
                </span>
                <FieldInput
                  field={inp}
                  value={values[inp.key] ?? ""}
                  invalid={missing.includes(inp.key)}
                  onChange={(v) => setValues((prev) => ({ ...prev, [inp.key]: v }))}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={running}
            onClick={run}
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-md bg-black px-5 font-medium text-sm text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-45"
          >
            {running ? (
              <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
            ) : (
              <Calculator size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
            {running ? "Computing" : "Compute"}
          </button>

          {result ? (
            <dl className="mt-4 flex flex-col gap-2 border-black/15 border-t border-dashed pt-4">
              {Object.entries(result).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3">
                  <dt
                    className="text-[10px] text-black/40 uppercase tracking-[0.15em]"
                    style={monoFont}
                  >
                    {humanize(k)}
                  </dt>
                  <dd className="text-right">
                    <ResultValue k={k} value={v} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}

      {valuations.length > 0 ? (
        <div>
          <p
            className="mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]"
            style={monoFont}
          >
            Saved valuations
          </p>
          <ul className="divide-y divide-black/15 divide-dashed border border-black/25 border-dashed">
            {valuations.map((val) => {
              const headline = Object.entries(val.outputs).find(([, v]) => typeof v === "number");
              return (
                <li key={val.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="font-medium text-black text-sm">
                    {getMethod(val.method)?.label ?? val.method}
                  </span>
                  {headline ? (
                    <span className="text-black/55 text-xs tabular-nums" style={monoFont}>
                      {humanize(headline[0])}: {formatNumber(headline[0], headline[1] as number)}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
