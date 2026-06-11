"use client";

// The Pulse metric list: what extraction may record, nothing else. Built-ins
// + fund customs with retire toggles and an add-a-metric form. Editorial
// table, dashed frames, mono labels (the SettingCard conventions).

import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { savePulseMetric, setPulseMetricStatus } from "@/lib/pulse/metric-actions";

export interface MetricRowView {
  key: string;
  label: string;
  unit: "usd" | "pct" | "count" | "months";
  kind: "point_in_time" | "flow";
  aliases: string[];
  source: "built_in" | "custom";
  retired: boolean;
}

const UNIT_LABELS = { usd: "$", pct: "%", count: "#", months: "months" } as const;
const KIND_LABELS = { point_in_time: "Point in time", flow: "Per period" } as const;

export function MetricsCard({ rows }: { rows: MetricRowView[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [unit, setUnit] = useState<MetricRowView["unit"]>("usd");
  const [kind, setKind] = useState<MetricRowView["kind"]>("flow");
  const [aliases, setAliases] = useState("");
  const [saving, setSaving] = useState(false);

  const toggle = async (row: MetricRowView) => {
    setBusyKey(row.key);
    const res = await setPulseMetricStatus(row.key, row.retired ? "active" : "retired");
    setBusyKey(null);
    if (res.ok) {
      toast.success(row.retired ? `${row.label} is back on the list.` : `${row.label} retired.`);
      router.refresh();
    } else toast.error(res.error);
  };

  const add = async () => {
    setSaving(true);
    const res = await savePulseMetric({
      label,
      unit,
      kind,
      direction: "up",
      aliases: aliases
        .split(/[\n,]/)
        .map((a) => a.trim())
        .filter(Boolean),
    });
    setSaving(false);
    if (res.ok) {
      toast.success("Metric added. Pulse will record it from the next update.");
      setLabel("");
      setAliases("");
      setAdding(false);
      router.refresh();
    } else toast.error(res.error);
  };

  return (
    <div className="px-4 py-6 md:px-6">
      <Link
        href="/pulse"
        className="mb-4 inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-black/45 transition-colors hover:text-black"
        style={monoFont}
      >
        <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
        Pulse
      </Link>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-dashed border-black/25 pb-5">
        <div>
          <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            VCOS / Pulse / Metrics
          </p>
          <h1 className="mt-1 text-2xl font-medium tracking-tight text-black">The metric list</h1>
          <p className="mt-1 max-w-xl text-sm leading-snug text-black/55">
            Pulse only records metrics on this list. Everything else an update mentions waits for
            you in review.
          </p>
        </div>
        <Button
          variant="secondary"
          className="h-9 px-4 text-xs"
          onClick={() => setAdding((v) => !v)}
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          Add a metric
        </Button>
      </div>

      {adding ? (
        <div className="mb-6 border border-dashed border-black/25 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Name"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="GMV"
            />
            <div className="grid grid-cols-2 gap-4">
              <SelectField
                label="Unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as MetricRowView["unit"])}
                options={[
                  { value: "usd", label: "$ dollars" },
                  { value: "pct", label: "% percent" },
                  { value: "count", label: "# count" },
                  { value: "months", label: "months" },
                ]}
              />
              <SelectField
                label="Shape"
                value={kind}
                onChange={(e) => setKind(e.target.value as MetricRowView["kind"])}
                options={[
                  { value: "flow", label: "Per period" },
                  { value: "point_in_time", label: "Point in time" },
                ]}
              />
            </div>
            <div className="sm:col-span-2">
              <TextField
                label="Other names founders use (comma separated)"
                value={aliases}
                onChange={(e) => setAliases(e.target.value)}
                placeholder="gross merchandise value, merch volume"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" className="h-9 px-4 text-xs" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button className="h-9 px-4 text-xs" loading={saving} onClick={add}>
              Add metric
            </Button>
          </div>
        </div>
      ) : null}

      <div className="border border-dashed border-black/25">
        <div
          className="grid grid-cols-[1fr_5rem_7rem_1fr_6rem] gap-3 border-b border-dashed border-black/25 px-5 py-2 text-[10px] uppercase tracking-[0.2em] text-black/45 max-sm:grid-cols-[1fr_5rem_6rem]"
          style={monoFont}
        >
          <span>Metric</span>
          <span>Unit</span>
          <span className="max-sm:hidden">Shape</span>
          <span className="max-sm:hidden">Also answers to</span>
          <span className="text-right">On the list</span>
        </div>
        {rows.map((row) => (
          <div
            key={row.key}
            className={`grid grid-cols-[1fr_5rem_7rem_1fr_6rem] items-center gap-3 border-b border-dashed border-black/15 px-5 py-2.5 last:border-b-0 max-sm:grid-cols-[1fr_5rem_6rem] ${row.retired ? "opacity-50" : ""}`}
          >
            <span className="flex items-center gap-2 text-sm font-medium text-black">
              {row.label}
              {row.source === "custom" ? (
                <span
                  className="inline-flex h-4 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55"
                  style={monoFont}
                >
                  Yours
                </span>
              ) : null}
            </span>
            <span className="text-xs tabular-nums text-black/55" style={monoFont}>
              {UNIT_LABELS[row.unit]}
            </span>
            <span className="text-xs text-black/55 max-sm:hidden" style={monoFont}>
              {KIND_LABELS[row.kind]}
            </span>
            <span className="truncate text-xs text-black/45 max-sm:hidden">
              {row.aliases.slice(0, 4).join(", ")}
            </span>
            <span className="text-right">
              <button
                type="button"
                disabled={busyKey === row.key}
                onClick={() => toggle(row)}
                className="rounded-md border border-black/15 px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] text-black/55 transition-[transform,background-color,color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
                style={monoFont}
              >
                {row.retired ? "Restore" : "Retire"}
              </button>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] uppercase tracking-[0.2em] text-black/40" style={monoFont}>
        Retiring a metric keeps its history. It just stops being read from new updates.
      </p>
    </div>
  );
}
