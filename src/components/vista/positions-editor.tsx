"use client";

// The portfolio side of the fund record. Each position is a company the fund
// holds; its invested / cost basis / realized figures are DERIVED from an
// append-only event ledger (investment, follow-on, proceeds, write-off). A new
// position is born with its first investment; later events are added per row.
// This mirrors the LP roster editor's density and the marks table's facts rail.

import { ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { addPositionEvent, createPosition, linkPositionToPulse } from "@/lib/quarter/actions";
import type { PositionRow } from "@/lib/quarter/queries";

const INPUT =
  "h-7 w-full border border-dashed border-black/25 bg-transparent px-2 text-xs text-black outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const today = () => new Date().toISOString().slice(0, 10);

// "$1,000,000", "1,000,000", "1000000" all read as 1000000.
function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, "");
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

type EventKind = "investment" | "follow_on" | "proceeds" | "write_off";

const EVENT_KIND_OPTIONS: { value: EventKind; label: string }[] = [
  { value: "follow_on", label: "Follow-on" },
  { value: "investment", label: "Investment" },
  { value: "proceeds", label: "Proceeds" },
  { value: "write_off", label: "Write-off" },
];

const STATUS_LABELS: Record<PositionRow["status"], string> = {
  active: "Active",
  exited: "Exited",
  written_off: "Written off",
};

// The standing facts for a row: invested, cost basis, realized. On file, not
// suggestions (same treatment as the marks table).
function FactsRail({ position }: { position: PositionRow }) {
  const chips = [
    { label: "invested", value: fmtUsd(position.totalInvested) },
    { label: "cost basis", value: fmtUsd(position.costBasis) },
    { label: "realized", value: fmtUsd(position.realized) },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <span
          key={chip.label}
          className="inline-flex items-center gap-1.5 border border-dashed border-black/25 px-2 py-1 text-[10px] text-black/55 tabular-nums"
          style={monoFont}
        >
          <span className="uppercase tracking-[0.15em] text-black/35">{chip.label}</span>
          {chip.value}
        </span>
      ))}
    </div>
  );
}

// Dense inline select for the event kind (the full SelectField is too tall here).
function KindSelect({
  value,
  onChange,
  disabled,
  onKeyDown,
}: {
  value: EventKind;
  onChange: (k: EventKind) => void;
  disabled?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}) {
  return (
    <div className="relative">
      <select
        aria-label="Event kind"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as EventKind)}
        onKeyDown={onKeyDown}
        className="h-7 w-full appearance-none border border-dashed border-black/25 bg-transparent pr-7 pl-2 text-xs text-black outline-none transition-colors focus:border-black/40 disabled:opacity-50"
      >
        {EVENT_KIND_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={12}
        strokeWidth={1.5}
        aria-hidden="true"
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-2 text-black/40"
      />
    </div>
  );
}

// The manual deal-identity seam: link a position to a Pulse company so the pack
// can cite its live metrics. A MANUAL picker, never a classifier. Empty value
// unlinks. Renders nothing when there are no Pulse companies in scope.
function PulseLinkSelect({
  position,
  pulseCompanies,
}: {
  position: PositionRow;
  pulseCompanies: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  if (pulseCompanies.length === 0) return null;

  async function onChange(value: string) {
    if (pending) return;
    setPending(true);
    try {
      const result = await linkPositionToPulse(position.id, value || null);
      if (result.ok) {
        toast(value ? "Linked." : "Unlinked.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative">
      <select
        aria-label="Link to Pulse company"
        value={position.pulseCompanyId ?? ""}
        disabled={pending}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-44 appearance-none border border-dashed border-black/25 bg-transparent pr-7 pl-2 text-xs text-black outline-none transition-colors focus:border-black/40 disabled:opacity-50"
        style={monoFont}
      >
        <option value="">Link Pulse company</option>
        {pulseCompanies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <ChevronDown
        size={12}
        strokeWidth={1.5}
        aria-hidden="true"
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-2 text-black/40"
      />
    </div>
  );
}

// The add-event form, mounted only while open so its state starts fresh each
// time. Proceeds need the cost relieved (the basis sold), so realized gains
// stay data. The field appears only for that kind. Esc abandons the form.
function EventForm({ positionId, onClose }: { positionId: string; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<EventKind>("follow_on");
  const [amount, setAmount] = useState("");
  const [cost, setCost] = useState("");
  const [date, setDate] = useState(today());
  const [pending, setPending] = useState(false);

  const amt = parseAmount(amount);
  const costAmt = parseAmount(cost);
  const isProceeds = kind === "proceeds";
  const ready =
    Number.isFinite(amt) &&
    amt > 0 &&
    isDate(date) &&
    (!isProceeds || (Number.isFinite(costAmt) && costAmt >= 0));

  function cancelOnEscape(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  }

  async function save() {
    if (!ready || pending) return;
    setPending(true);
    try {
      const result = await addPositionEvent(positionId, {
        kind,
        amountUsd: amt,
        costRelievedUsd: isProceeds ? costAmt : null,
        eventDate: date,
      });
      if (result.ok) {
        toast("Event recorded.");
        onClose();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2.5 border-t border-dashed border-black/15 pt-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(120px,1fr)_minmax(110px,1fr)_minmax(120px,1fr)] sm:items-center">
        <KindSelect value={kind} onChange={setKind} disabled={pending} onKeyDown={cancelOnEscape} />
        <input
          aria-label="Event amount"
          placeholder="1,000,000"
          inputMode="decimal"
          value={amount}
          disabled={pending}
          onChange={(e) => setAmount(e.target.value)}
          onKeyDown={cancelOnEscape}
          className={`${INPUT} text-right tabular-nums`}
          style={monoFont}
        />
        <input
          aria-label="Event date"
          placeholder="YYYY-MM-DD"
          value={date}
          disabled={pending}
          onChange={(e) => setDate(e.target.value)}
          onKeyDown={cancelOnEscape}
          className={`${INPUT} tabular-nums`}
          style={monoFont}
        />
      </div>
      {isProceeds ? (
        <input
          aria-label="Cost relieved"
          placeholder="Cost relieved (the basis sold)"
          inputMode="decimal"
          value={cost}
          disabled={pending}
          onChange={(e) => setCost(e.target.value)}
          onKeyDown={cancelOnEscape}
          className={`${INPUT} text-right tabular-nums`}
          style={monoFont}
        />
      ) : null}
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={pending}
          onClick={onClose}
          className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!ready || pending}
          onClick={save}
          className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending ? "Recording" : "Record event"}
        </button>
      </div>
    </div>
  );
}

// One position: name / security / status, its facts rail, and a compact
// add-event affordance that expands in place.
function PositionItem({
  position,
  pulseCompanies,
}: {
  position: PositionRow;
  pulseCompanies: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2.5 border-b border-dashed border-black/15 px-4 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <span className="font-medium text-black text-sm">{position.name}</span>
          {position.security ? (
            <span className="text-[11px] text-black/45" style={monoFont}>
              {position.security}
            </span>
          ) : null}
          <span className="text-[10px] text-black/40 uppercase tracking-[0.15em]" style={monoFont}>
            {STATUS_LABELS[position.status]}
          </span>
          <PulseLinkSelect position={position} pulseCompanies={pulseCompanies} />
        </div>
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-8 items-center rounded-md border border-black/25 bg-transparent px-3 font-medium text-black text-xs transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            Add event
          </button>
        ) : null}
      </div>
      <FactsRail position={position} />
      {open ? <EventForm positionId={position.id} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

// The positions editor: existing positions read back with their facts, a new
// position is born with its first investment, and later events are added per
// row. createPosition then addPositionEvent are the two writes behind "Add".
export function PositionsEditor({
  qcFundId,
  positions,
  pulseCompanies,
}: {
  qcFundId: string;
  positions: PositionRow[];
  pulseCompanies: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [security, setSecurity] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [pending, setPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // Default the date client-side after mount so the server-rendered field
  // stays empty (no hydration mismatch across timezones).
  useEffect(() => {
    setDate((d) => d || today());
  }, []);

  const amt = parseAmount(amount);
  const ready = name.trim() !== "" && Number.isFinite(amt) && amt > 0 && isDate(date);

  const totalInvested = positions.reduce((s, p) => s + p.totalInvested, 0);

  async function addPosition() {
    if (!ready || pending) return;
    setPending(true);
    try {
      const created = await createPosition(qcFundId, {
        name: name.trim(),
        security: security.trim() || null,
      });
      if (!created.ok) {
        toast.error(created.error);
        return;
      }
      const ev = await addPositionEvent(created.data, {
        kind: "investment",
        amountUsd: amt,
        eventDate: date,
      });
      if (ev.ok) toast("Position added.");
      else toast.error(ev.error);
      setName("");
      setSecurity("");
      setAmount("");
      router.refresh();
      nameRef.current?.focus();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="overflow-x-auto border border-dashed border-black/25 bg-background">
      <div className="min-w-[640px]">
        {positions.map((p) => (
          <PositionItem key={p.id} position={p} pulseCompanies={pulseCompanies} />
        ))}

        {positions.length === 0 ? (
          <p className="border-black/15 border-b border-dashed px-4 py-3 text-black/45 text-xs">
            No positions yet. Add the first below.
          </p>
        ) : null}

        {/* Add a position: name + first investment in one write. */}
        <div className="px-4 py-3">
          <p className="text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
            Add a position
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(140px,2fr)_minmax(120px,1.5fr)_minmax(110px,1fr)_minmax(120px,1fr)_auto] sm:items-center">
            <input
              ref={nameRef}
              aria-label="Company name"
              placeholder="Company name"
              value={name}
              disabled={pending}
              onChange={(e) => setName(e.target.value)}
              className={INPUT}
            />
            <input
              aria-label="Security"
              placeholder="Series A Preferred"
              value={security}
              disabled={pending}
              onChange={(e) => setSecurity(e.target.value)}
              className={INPUT}
            />
            <input
              aria-label="Initial investment"
              placeholder="1,000,000"
              inputMode="decimal"
              value={amount}
              disabled={pending}
              onChange={(e) => setAmount(e.target.value)}
              className={`${INPUT} text-right tabular-nums`}
              style={monoFont}
            />
            <input
              aria-label="Investment date"
              placeholder="YYYY-MM-DD"
              value={date}
              disabled={pending}
              onChange={(e) => setDate(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addPosition();
                }
              }}
              className={`${INPUT} tabular-nums`}
              style={monoFont}
            />
            <button
              type="button"
              disabled={!ready || pending}
              onClick={addPosition}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-black px-3 font-medium text-white text-xs transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
              {pending ? "Adding" : "Add"}
            </button>
          </div>
          <p className="mt-2 text-[10px] text-black/40" style={monoFont}>
            A position starts with its first investment. Add follow-ons, proceeds, and write-offs
            per row.
          </p>
        </div>

        {/* Footer readback, always live */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-black/25 border-t border-dashed px-4 py-2.5">
          <p className="text-[11px] text-black/60 tabular-nums" style={monoFont}>
            {positions.length} {positions.length === 1 ? "position" : "positions"}.{" "}
            {fmtUsd(totalInvested)} invested.
          </p>
        </div>
      </div>
    </div>
  );
}
