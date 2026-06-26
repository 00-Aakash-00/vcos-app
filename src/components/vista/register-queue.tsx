"use client";

import { HelpCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EvidenceReveal } from "@/components/ui/evidence-reveal";
import { Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import type { TermKey } from "@/lib/quarter/lpa-norms";
import type { RegisterEntry } from "@/lib/quarter/queries";
import {
  confirmTerm,
  confirmTermAbsent,
  editAndConfirmTerm,
  rejectTerm,
} from "@/lib/quarter/register-actions";

const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: "J / K", does: "Move between terms" },
  { keys: "Enter", does: "Confirm this term" },
];

// Deterministic severity -> a quiet ink pill. red_flag/caution read as filled
// black pills (the partner should pause); ok/info stay silent (no pill).
function severityPill(severity: RegisterEntry["severity"]): { label: string } | null {
  if (severity === "red_flag") return { label: "needs a look" };
  if (severity === "caution") return { label: "worth a look" };
  return null;
}

// Build the editor's raw value in the normalized shape the term expects, so
// editAndConfirmTerm -> def.normalize reads it back cleanly. KEEP SIMPLE: a
// percent for fee/carry/hurdle/offset, a select for the waterfall, a yes/no for
// present-style terms, free text otherwise.
type EditorKind = "percent" | "waterfall" | "yesno" | "years" | "usd" | "valuation" | "text";

function editorKind(termKey: TermKey): EditorKind {
  switch (termKey) {
    case "management_fee_rate":
    case "carried_interest_rate":
    case "preferred_return_hurdle":
    case "fee_offset":
    case "gp_commitment":
    case "no_fault_divorce":
      return "percent";
    case "investment_period":
    case "fund_term":
      return "years";
    case "organizational_expense_cap":
      return "usd";
    case "valuation_policy":
      return "valuation";
    case "waterfall_type":
      return "waterfall";
    case "gp_catch_up":
    case "clawback":
    case "recycling":
    case "successor_fund_restriction":
    case "key_man_provision":
    case "lpac":
    case "mfn_clause":
    case "excuse_rights":
    case "co_investment_rights":
      return "yesno";
    default:
      return "text";
  }
}

const WATERFALL_OPTIONS = [
  { value: "european", label: "Whole-fund (European)" },
  { value: "american", label: "Deal-by-deal (American)" },
  { value: "hybrid", label: "Hybrid" },
];

const YESNO_OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const VALUATION_OPTIONS = [
  { value: "asc_820", label: "ASC 820 (US GAAP)" },
  { value: "ipev", label: "IPEV" },
  { value: "other", label: "Other" },
];

// Map the editor inputs to the raw value editAndConfirmTerm normalizes. Returns
// null when the entry is not yet a valid setting (the action also re-validates).
function buildRawValue(termKey: TermKey, kind: EditorKind, text: string): unknown {
  if (kind === "percent") {
    const pct = Number(text);
    if (!Number.isFinite(pct)) return null;
    if (termKey === "management_fee_rate") return { pct, basis: "committed" };
    if (termKey === "preferred_return_hurdle") return { pct, compounding: "annual" };
    if (termKey === "gp_commitment") return { pct, usd: null };
    if (termKey === "no_fault_divorce") return { thresholdPct: pct };
    return { pct };
  }
  if (kind === "years") {
    const years = Number(text);
    if (!Number.isFinite(years)) return null;
    return { years, extensions: null };
  }
  if (kind === "usd") {
    const usd = Number(text.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(usd)) return null;
    return { usd };
  }
  if (kind === "valuation") {
    const t = text.trim();
    if (!t) return null;
    return { standard: t };
  }
  if (kind === "waterfall") return { kind: text };
  if (kind === "yesno") {
    const present = text === "yes";
    if (termKey === "recycling") return { permitted: present };
    return { present };
  }
  const trimmed = text.trim();
  if (!trimmed) return null;
  // Free-text terms carry their value on a single descriptive field.
  if (termKey === "indemnification_standard") return { text: trimmed };
  return { text: trimmed };
}

interface RegisterCardProps {
  entry: RegisterEntry;
  focused: boolean;
  registerEnter: (run: () => void) => void;
}

// One proposed term: label + plain-English value, deterministic severity, a
// side-letter chip when LP-scoped, the review reason, the market norm behind a
// reveal, and the verbatim evidence. Confirm is primary; Change opens the
// inline editor; absent terms offer "Not in the document" instead of Reject.
function RegisterCard({ entry, focused, registerEnter }: RegisterCardProps) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [text, setText] = useState("");

  const kind = editorKind(entry.termKey);
  const pill = severityPill(entry.severity);

  useEffect(() => {
    if (focused) rootRef.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);

  async function run(
    tag: string,
    fn: () => Promise<{ ok: boolean; error?: string }>,
    done: string,
  ) {
    if (pending) return;
    setPending(tag);
    try {
      const result = await fn();
      if (result.ok) {
        toast(done);
        setEditOpen(false);
        router.refresh();
      } else {
        toast.error(result.error ?? "Something went wrong.");
      }
    } finally {
      setPending(null);
    }
  }

  function confirm() {
    void run("confirm", () => confirmTerm(entry.id), "Confirmed into the register.");
  }

  function save() {
    const raw = buildRawValue(entry.termKey, kind, text);
    if (raw === null) {
      toast.error("Set the value first.");
      return;
    }
    void run("save", () => editAndConfirmTerm(entry.id, raw), "Confirmed into the register.");
  }

  function absentOrReject() {
    if (entry.isAbsent) {
      void run("absent", () => confirmTermAbsent(entry.id), "Recorded as not in the document.");
    } else {
      void run("reject", () => rejectTerm(entry.id), "Rejected. It will not enter the register.");
    }
  }

  // The queue's Enter lands on the focused card and confirms it.
  useEffect(() => {
    if (!focused) return;
    registerEnter(confirm);
  });

  return (
    <div
      ref={rootRef}
      className={`border border-dashed border-black/25 bg-background ${focused ? "ring-1 ring-black/30" : ""}`}
    >
      <div className="flex flex-col gap-2 px-4 py-3.5">
        {/* Header: label, value, severity, side-letter chip */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="text-sm font-medium text-black">{entry.label}</span>
          {pill ? (
            <span
              className="inline-flex h-4 shrink-0 items-center rounded-full bg-black px-2 text-[9px] uppercase tracking-[0.15em] text-white"
              style={monoFont}
            >
              {pill.label}
            </span>
          ) : null}
          {entry.lpId ? (
            <span
              className="inline-flex h-4 shrink-0 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55"
              style={monoFont}
            >
              Side letter{entry.lpName ? `: ${entry.lpName}` : ""}
            </span>
          ) : null}
        </div>

        <p className="text-sm text-black tabular-nums" style={monoFont}>
          {entry.display}
        </p>

        {entry.reviewReason ? (
          <p className="text-[11px] leading-snug text-black/45" style={monoFont}>
            {entry.reviewReason}
          </p>
        ) : null}

        {/* What is market: the norm + the book reference behind a reveal */}
        <details className="group/norm">
          <summary className="inline-flex w-fit cursor-pointer list-none items-center text-[9px] uppercase tracking-[0.25em] text-black/40 outline-none transition-colors hover:text-black/70 focus-visible:text-black/70 [&::-webkit-details-marker]:hidden">
            What is market
          </summary>
          <div className="mt-1 border-l-2 border-dashed border-black/25 pl-2.5">
            <p className="text-xs leading-snug text-black/60">{entry.norm}</p>
            <p className="mt-0.5 text-[10px] text-black/35" style={monoFont}>
              {entry.bookRef}
            </p>
          </div>
        </details>

        {entry.evidence ? <EvidenceReveal quote={entry.evidence} /> : null}

        {/* Actions */}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={pending != null}
            onClick={confirm}
            className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {pending === "confirm" ? "Confirming" : "Confirm this term"}
          </button>
          <button
            type="button"
            disabled={pending != null}
            onClick={() => setEditOpen((o) => !o)}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
          >
            Change
          </button>
          <span className="flex-1" />
          <button
            type="button"
            disabled={pending != null}
            onClick={absentOrReject}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
          >
            {entry.isAbsent
              ? pending === "absent"
                ? "Recording"
                : "Not in the document"
              : pending === "reject"
                ? "Rejecting"
                : "Reject"}
          </button>
        </div>
      </div>

      {/* Inline editor: a single input whose parse depends on the term */}
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
          editOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden" inert={!editOpen}>
          <div className="border-t border-dashed border-black/15 px-4 py-3">
            {kind === "percent" ? (
              <TextField
                label="Rate (%)"
                type="number"
                step="any"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : kind === "years" ? (
              <TextField
                label="Years"
                type="number"
                step="any"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : kind === "usd" ? (
              <TextField
                label="Amount ($)"
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : kind === "valuation" ? (
              <SelectField
                label="Valuation standard"
                options={[{ value: "", label: "Select" }, ...VALUATION_OPTIONS]}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : kind === "waterfall" ? (
              <SelectField
                label="Waterfall"
                options={[{ value: "", label: "Select" }, ...WATERFALL_OPTIONS]}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : kind === "yesno" ? (
              <SelectField
                label="Present"
                options={[{ value: "", label: "Select" }, ...YESNO_OPTIONS]}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            ) : (
              <TextField
                label="Value"
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
            <div className="mt-3 flex items-center justify-end gap-1.5">
              <button
                type="button"
                disabled={pending != null}
                onClick={() => setEditOpen(false)}
                className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pending != null}
                onClick={save}
                className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {pending === "save" ? "Saving" : "Save and confirm"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// The proposed-terms review queue: one card per term, keyboard-first (J/K to
// move, Enter to confirm the focused term). Empty state when the register is
// current.
export function RegisterQueue({ entries }: { entries: RegisterEntry[] }) {
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  // The focused card registers its confirm() here so Enter can fire it.
  const enterRef = useRef<(() => void) | null>(null);

  // Keep focus valid as confirmed cards leave the queue.
  useEffect(() => {
    setFocusedIndex((i) => Math.min(i, Math.max(0, entries.length - 1)));
  }, [entries.length]);

  useEffect(() => {
    if (entries.length === 0) return;

    function move(delta: number) {
      setFocusedIndex((i) => {
        const next = Math.max(0, Math.min(entries.length - 1, i + delta));
        itemRefs.current[next]?.scrollIntoView({ block: "nearest" });
        return next;
      });
    }

    function onKey(e: KeyboardEvent) {
      if (helpOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        el?.isContentEditable
      ) {
        return;
      }
      // Enter on a focused button/link stays a click, not a shortcut.
      if (e.key === "Enter" && el?.closest("button, a, [role='button']")) return;

      const key = e.key === "Enter" ? "enter" : e.key.toLowerCase();
      switch (key) {
        case "j":
          e.preventDefault();
          move(1);
          break;
        case "k":
          e.preventDefault();
          move(-1);
          break;
        case "enter":
          e.preventDefault();
          enterRef.current?.();
          break;
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entries.length, helpOpen]);

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1.5 border border-dashed border-black/25 px-6 py-10 text-center">
        <p className="text-sm font-medium text-black">The register is current.</p>
        <p className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Nothing waiting on your confirmation
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-end">
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          title="Keyboard shortcuts"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-black/40 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.98]"
        >
          <HelpCircle size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">Keyboard shortcuts</span>
        </button>
      </div>

      <div className="flex flex-col gap-3">
        {entries.map((entry, i) => (
          <div
            key={entry.id}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
          >
            <RegisterCard
              entry={entry}
              focused={i === focusedIndex}
              registerEnter={(fn) => {
                enterRef.current = fn;
              }}
            />
          </div>
        ))}
      </div>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Keyboard shortcuts"
        eyebrow="VCOS / Vista"
      >
        <table className="w-full text-xs" style={monoFont}>
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.keys} className="border-b border-dashed border-black/15 last:border-b-0">
                <td className="w-24 py-2 pr-4 uppercase tracking-[0.15em] text-black">{s.keys}</td>
                <td className="py-2 text-black/60">{s.does}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-[10px] uppercase tracking-[0.2em] text-black/40" style={monoFont}>
          Shortcuts pause while you type in a field
        </p>
      </Modal>
    </div>
  );
}
