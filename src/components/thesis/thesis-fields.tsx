"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { formatPctRange, formatUsdRange } from "@/lib/thesis/format";
import { ADVANCED_FIELDS, CORE_FIELDS, type FieldDef, NOTES_FIELDS } from "@/lib/thesis/schema";
import type { ThesisFields } from "@/lib/thesis/types";

const INPUT_CLASS =
  "h-11 w-full border border-dashed border-black/25 bg-transparent px-3 text-sm text-black outline-none transition-colors tabular-nums placeholder:text-black/35 focus:border-black/40 disabled:opacity-50";

function setField<K extends keyof ThesisFields>(
  fields: ThesisFields,
  key: K,
  value: ThesisFields[K],
): ThesisFields {
  return { ...fields, [key]: value };
}

function toNumberOrNull(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// ---- One selectable tag --------------------------------------------------

function Chip({
  label,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex items-center rounded-md border px-3 py-1.5 text-sm transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
        selected
          ? "border-black bg-black text-white"
          : "border-dashed border-black/25 text-black/70 hover:border-black/40 hover:text-black"
      }`}
    >
      {label}
    </button>
  );
}

// ---- Per-field control (the shared atom) ---------------------------------

export function FieldControl({
  def,
  fields,
  onChange,
  uncertain = false,
  disabled = false,
}: {
  def: FieldDef;
  fields: ThesisFields;
  onChange: (next: ThesisFields) => void;
  uncertain?: boolean;
  disabled?: boolean;
}) {
  const labelId = useId();

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <span
          id={labelId}
          className="text-[10px] uppercase tracking-[0.25em] text-black/45"
          style={monoFont}
        >
          {def.label}
        </span>
        {uncertain ? (
          <span
            className="rounded-full border border-[#ffaa40] px-1.5 py-px text-[9px] uppercase tracking-[0.15em] text-[#b9740f]"
            style={monoFont}
            title="We inferred this. Double-check it."
          >
            Double-check
          </span>
        ) : null}
      </div>
      <Control
        def={def}
        fields={fields}
        onChange={onChange}
        disabled={disabled}
        labelId={labelId}
      />
      {def.hint ? <p className="text-xs leading-snug text-black/40">{def.hint}</p> : null}
    </div>
  );
}

function Control({
  def,
  fields,
  onChange,
  disabled,
  labelId,
}: {
  def: FieldDef;
  fields: ThesisFields;
  onChange: (next: ThesisFields) => void;
  disabled: boolean;
  labelId: string;
}) {
  switch (def.kind) {
    case "enumSingle": {
      const key = def.key as keyof ThesisFields;
      const current = fields[key] as string | null;
      return (
        <fieldset aria-labelledby={labelId} className="m-0 flex flex-wrap gap-2 border-0 p-0">
          {def.options?.map((o) => (
            <Chip
              key={o.value}
              label={o.label}
              selected={current === o.value}
              disabled={disabled}
              onClick={() =>
                onChange(setField(fields, key, (current === o.value ? null : o.value) as never))
              }
            />
          ))}
        </fieldset>
      );
    }
    case "enumMulti": {
      const key = def.key as keyof ThesisFields;
      const current = (fields[key] as string[]) ?? [];
      return (
        <fieldset aria-labelledby={labelId} className="m-0 flex flex-wrap gap-2 border-0 p-0">
          {def.options?.map((o) => {
            const selected = current.includes(o.value);
            return (
              <Chip
                key={o.value}
                label={o.label}
                selected={selected}
                disabled={disabled}
                onClick={() => {
                  const next = selected
                    ? current.filter((v) => v !== o.value)
                    : [...current, o.value];
                  onChange(setField(fields, key, next as never));
                }}
              />
            );
          })}
        </fieldset>
      );
    }
    case "usdRange":
    case "pctRange": {
      const minKey = def.minKey as keyof ThesisFields;
      const maxKey = def.maxKey as keyof ThesisFields;
      const min = fields[minKey] as number | null;
      const max = fields[maxKey] as number | null;
      const preview = def.kind === "usdRange" ? formatUsdRange(min, max) : formatPctRange(min, max);
      const suffix = def.kind === "usdRange" ? "USD" : "%";
      return (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3">
            <input
              type="number"
              inputMode="numeric"
              aria-label={`Minimum (${suffix})`}
              placeholder="Min"
              disabled={disabled}
              value={min ?? ""}
              onChange={(e) =>
                onChange(setField(fields, minKey, toNumberOrNull(e.target.value) as never))
              }
              className={INPUT_CLASS}
            />
            <span className="text-sm text-black/35">to</span>
            <input
              type="number"
              inputMode="numeric"
              aria-label={`Maximum (${suffix})`}
              placeholder="Max"
              disabled={disabled}
              value={max ?? ""}
              onChange={(e) =>
                onChange(setField(fields, maxKey, toNumberOrNull(e.target.value) as never))
              }
              className={INPUT_CLASS}
            />
          </div>
          {preview ? (
            <p className="text-xs text-black/45" style={monoFont}>
              {preview}
            </p>
          ) : null}
        </div>
      );
    }
    case "usd": {
      const key = def.key as keyof ThesisFields;
      const value = fields[key] as number | null;
      const preview = value != null ? formatUsdRange(value, value)?.replace(/ –.*/, "") : null;
      return (
        <div className="flex flex-col gap-1.5">
          <input
            type="number"
            inputMode="numeric"
            aria-labelledby={labelId}
            placeholder={def.placeholder}
            disabled={disabled}
            value={value ?? ""}
            onChange={(e) =>
              onChange(setField(fields, key, toNumberOrNull(e.target.value) as never))
            }
            className={INPUT_CLASS}
          />
          {preview ? (
            <p className="text-xs text-black/45" style={monoFont}>
              {preview}
            </p>
          ) : null}
        </div>
      );
    }
    case "year": {
      const key = def.key as keyof ThesisFields;
      const value = fields[key] as number | null;
      return (
        <input
          type="number"
          inputMode="numeric"
          aria-labelledby={labelId}
          placeholder={def.placeholder}
          disabled={disabled}
          value={value ?? ""}
          onChange={(e) => onChange(setField(fields, key, toNumberOrNull(e.target.value) as never))}
          className={`${INPUT_CLASS} max-w-[140px]`}
        />
      );
    }
    case "text": {
      const key = def.key as keyof ThesisFields;
      const value = (fields[key] as string | null) ?? "";
      return (
        <TextField
          label=""
          aria-labelledby={labelId}
          placeholder={def.placeholder}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(setField(fields, key, (e.target.value || null) as never))}
        />
      );
    }
    case "longtext": {
      const key = def.key as keyof ThesisFields;
      const value = (fields[key] as string | null) ?? "";
      return (
        <Textarea
          aria-labelledby={labelId}
          rows={3}
          placeholder={def.placeholder}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(setField(fields, key, (e.target.value || null) as never))}
        />
      );
    }
    default:
      return null;
  }
}

// ---- Full form (used by the settings editor) -----------------------------

export function ThesisFieldsForm({
  fields,
  onChange,
  uncertainFields = [],
  disabled = false,
  defaultAdvancedOpen,
}: {
  fields: ThesisFields;
  onChange: (next: ThesisFields) => void;
  uncertainFields?: string[];
  disabled?: boolean;
  defaultAdvancedOpen?: boolean;
}) {
  const uncertain = new Set(uncertainFields);
  const isUncertain = (def: FieldDef) =>
    (def.key && uncertain.has(def.key)) || (def.minKey && uncertain.has(def.minKey)) || false;

  return (
    <div className="flex flex-col gap-7">
      {CORE_FIELDS.map((def) => (
        <FieldControl
          key={def.id}
          def={def}
          fields={fields}
          onChange={onChange}
          uncertain={Boolean(isUncertain(def))}
          disabled={disabled}
        />
      ))}

      <AdvancedDisclosure defaultOpen={defaultAdvancedOpen}>
        <div className="flex flex-col gap-7 pt-6">
          {ADVANCED_FIELDS.map((def) => (
            <FieldControl
              key={def.id}
              def={def}
              fields={fields}
              onChange={onChange}
              uncertain={Boolean(isUncertain(def))}
              disabled={disabled}
            />
          ))}
        </div>
      </AdvancedDisclosure>

      <div className="flex flex-col gap-7 border-black/10 border-t border-dashed pt-6">
        {NOTES_FIELDS.map((def) => (
          <FieldControl
            key={def.id}
            def={def}
            fields={fields}
            onChange={onChange}
            disabled={disabled}
          />
        ))}
      </div>
    </div>
  );
}

export function AdvancedDisclosure({
  children,
  defaultOpen = false,
}: {
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-black/10 border-t border-dashed pt-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-left"
        aria-expanded={open}
      >
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          Add more detail
        </span>
        <ChevronDown
          size={16}
          strokeWidth={1.5}
          aria-hidden="true"
          className={`text-black/40 transition-transform duration-200 ease-out ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? <div className="vcos-rise-tight">{children}</div> : null}
    </div>
  );
}
