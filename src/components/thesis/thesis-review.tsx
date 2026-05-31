"use client";

import { useState } from "react";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { formatPctRange, formatUsdFull, formatUsdRange, labelOf } from "@/lib/thesis/format";
import { FIELD_DEFS, type FieldDef } from "@/lib/thesis/schema";
import type { ThesisFields } from "@/lib/thesis/types";

function compactValue(def: FieldDef, fields: ThesisFields): string | null {
  switch (def.kind) {
    case "enumSingle": {
      const v = fields[def.key as keyof ThesisFields] as string | null;
      return v ? labelOf(def.key as keyof ThesisFields, v) : null;
    }
    case "enumMulti": {
      const v = (fields[def.key as keyof ThesisFields] as string[]) ?? [];
      return v.length ? v.map((x) => labelOf(def.key as keyof ThesisFields, x)).join(", ") : null;
    }
    case "usdRange":
      return formatUsdRange(
        fields[def.minKey as keyof ThesisFields] as number | null,
        fields[def.maxKey as keyof ThesisFields] as number | null,
      );
    case "pctRange":
      return formatPctRange(
        fields[def.minKey as keyof ThesisFields] as number | null,
        fields[def.maxKey as keyof ThesisFields] as number | null,
      );
    case "usd": {
      const v = fields[def.key as keyof ThesisFields] as number | null;
      return v != null ? formatUsdFull(v) : null;
    }
    case "year": {
      const v = fields[def.key as keyof ThesisFields] as number | null;
      return v != null ? String(v) : null;
    }
    default:
      return null;
  }
}

export function ThesisReview({
  fields,
  rawThesis,
  uncertainFields = [],
}: {
  fields: ThesisFields;
  rawThesis?: string;
  uncertainFields?: string[];
}) {
  const [showText, setShowText] = useState(false);
  const uncertain = new Set(uncertainFields);

  const compactRows = FIELD_DEFS.filter((d) => d.kind !== "longtext" && d.id !== "thesis_summary")
    .map((d) => ({ def: d, value: compactValue(d, fields) }))
    .filter((r) => r.value);

  const proseRows = FIELD_DEFS.filter((d) => d.kind === "longtext")
    .map((d) => ({ def: d, value: (fields[d.key as keyof ThesisFields] as string | null) ?? null }))
    .filter((r) => r.value);

  const isEmpty = compactRows.length === 0 && proseRows.length === 0 && !fields.thesis_summary;

  if (isEmpty) {
    return (
      <p className="text-sm leading-snug text-black/55">
        Nothing captured yet. Add your thesis above and we'll structure it here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {fields.thesis_summary ? (
        <p className="text-pretty text-lg leading-snug text-black/85">
          <span className="font-medium italic" style={serifFont}>
            {fields.thesis_summary}
          </span>
        </p>
      ) : null}

      {compactRows.length ? (
        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
          {compactRows.map(({ def, value }) => {
            const flagged =
              (def.key && uncertain.has(def.key)) || (def.minKey && uncertain.has(def.minKey));
            return (
              <div key={def.id} className="flex flex-col gap-1">
                <dt
                  className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.25em] text-black/45"
                  style={monoFont}
                >
                  {def.label}
                  {flagged ? <span className="text-[#b9740f]">•</span> : null}
                </dt>
                <dd className="text-sm text-black/80">{value}</dd>
              </div>
            );
          })}
        </dl>
      ) : null}

      {proseRows.length ? (
        <div className="flex flex-col gap-4 border-black/10 border-t border-dashed pt-5">
          {proseRows.map(({ def, value }) => (
            <div key={def.id} className="flex flex-col gap-1">
              <span
                className="text-[10px] uppercase tracking-[0.25em] text-black/45"
                style={monoFont}
              >
                {def.label}
              </span>
              <p className="whitespace-pre-line text-sm leading-snug text-black/75">{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {rawThesis?.trim() ? (
        <div className="border-black/10 border-t border-dashed pt-4">
          <button
            type="button"
            onClick={() => setShowText((v) => !v)}
            className="text-[10px] uppercase tracking-[0.25em] text-black/45 transition-colors hover:text-black/70"
            style={monoFont}
            aria-expanded={showText}
          >
            {showText ? "Hide thesis text" : "Show thesis text"}
          </button>
          {showText ? (
            <p className="vcos-rise-tight mt-3 whitespace-pre-line text-sm leading-relaxed text-black/60">
              {rawThesis}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
