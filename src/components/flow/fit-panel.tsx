"use client";

import { Copy, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { assignDeal, generatePassNote, rescoreDeal } from "@/lib/flow/score/actions";
import type { DimensionAssessment, FitVerdict } from "@/lib/flow/score/types";
import type { InboundDeal } from "@/lib/inbound/deals";
import { formatReceived } from "./inbound-format";
import { ScoreMeter } from "./score-meter";

export interface AssignableMember {
  userId: string;
  name: string;
}

interface FitPanelProps {
  deal: InboundDeal;
  thesisReady: boolean;
  members: AssignableMember[];
}

// One verdict chip per dimension. Ink only (the frame's single orange is the
// meter fill; the single purple is the meter's verdict word).
const VERDICT_CHIP: Record<FitVerdict, { label: string; className: string }> = {
  fit: { label: "Fit", className: "border-transparent bg-black text-white" },
  partial: { label: "Partial", className: "border-black/30 text-black/65" },
  mismatch: { label: "Miss", className: "border-black/15 text-black/40" },
  unknown: { label: "Unknown", className: "border-black/15 border-dashed text-black/35" },
};

const DIMENSION_LABELS: Record<DimensionAssessment["key"], string> = {
  stage: "Stage",
  sector: "Sector",
  narrative: "Narrative",
  check_size: "Check size",
  geography: "Geography",
  traction: "Traction",
  business_model: "Business model",
  founders: "Founders",
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// A dimension row: label + chip + one-line note, with the dual evidence
// revealed on hover/focus (the FieldCell grid-rows pattern: no overlay, no JS).
function DimensionRow({ dim }: { dim: DimensionAssessment }) {
  const chip = VERDICT_CHIP[dim.verdict];
  const hasReveal = !!(dim.dealEvidence || dim.thesisBasis);
  return (
    <div className="group/dim flex flex-col gap-1 border-black/15 border-b border-dashed px-5 py-2.5 last:border-b-0">
      <div className="flex items-center gap-2">
        <span
          className="w-28 shrink-0 text-[10px] uppercase tracking-[0.2em] text-black/45"
          style={monoFont}
        >
          {DIMENSION_LABELS[dim.key]}
        </span>
        <span
          className={`inline-flex h-4 shrink-0 items-center rounded-full border px-1.5 text-[9px] uppercase tracking-[0.15em] ${chip.className} ${dim.needsReview ? "opacity-60" : ""}`}
          style={monoFont}
        >
          {chip.label}
        </span>
        {dim.needsReview ? (
          <span className="text-[10px] text-black/40" style={monoFont}>
            second look suggested
          </span>
        ) : null}
      </div>
      {hasReveal ? (
        <button
          type="button"
          aria-label={`Show the evidence behind the ${DIMENSION_LABELS[dim.key]} reading`}
          title={dim.dealEvidence ? `The pitch: ${dim.dealEvidence.quote}` : undefined}
          className="cursor-help rounded-sm text-left"
        >
          <span className="text-xs leading-snug text-black/65">{dim.note}</span>
          <span className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-hover/dim:grid-rows-[1fr] group-focus-within/dim:grid-rows-[1fr] motion-reduce:transition-none">
            <span className="block overflow-hidden">
              <span className="mt-1.5 block border-black/15 border-l-2 pl-2.5">
                {dim.dealEvidence ? (
                  <span className="block">
                    <span
                      className="block text-[9px] uppercase tracking-[0.25em] text-black/40"
                      style={monoFont}
                    >
                      The pitch
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-black/55">
                      “{dim.dealEvidence.quote}”
                    </span>
                  </span>
                ) : null}
                {dim.thesisBasis ? (
                  <span className="mt-1.5 block">
                    <span
                      className="block text-[9px] uppercase tracking-[0.25em] text-black/40"
                      style={monoFont}
                    >
                      Your thesis
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-black/55">
                      {dim.thesisBasis}
                    </span>
                  </span>
                ) : null}
              </span>
            </span>
          </span>
        </button>
      ) : (
        <span className="text-xs leading-snug text-black/65">{dim.note}</span>
      )}
    </div>
  );
}

export function FitPanel({ deal, thesisReady, members }: FitPanelProps) {
  const router = useRouter();
  const fit = deal.fit;
  const [rescoring, setRescoring] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);

  // Local note state resets whenever the open deal changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset keyed on deal identity
  useEffect(() => setNote(null), [deal.id]);

  async function onRescore() {
    setRescoring(true);
    try {
      const result = await rescoreDeal(deal.id);
      if (result.ok) {
        toast("Rescoring against your thesis");
        router.refresh();
      } else toast.error(result.error);
    } finally {
      setRescoring(false);
    }
  }

  async function onDraftNote() {
    setDrafting(true);
    try {
      const result = await generatePassNote(deal.id);
      if (result.ok) setNote(result.data);
      else toast.error(result.error);
    } finally {
      setDrafting(false);
    }
  }

  async function onAssign(userId: string) {
    setAssigning(true);
    try {
      const result = await assignDeal(deal.id, userId || null);
      if (result.ok) {
        toast(userId ? "Deal assigned" : "Assignment cleared");
        router.refresh();
      } else toast.error(result.error);
    } finally {
      setAssigning(false);
    }
  }

  async function copyNote(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Note copied");
    } catch {
      toast.error("Could not copy. Select the text instead.");
    }
  }

  // ---- No thesis: the panel becomes a pointer to Settings. ----
  if (!thesisReady) {
    return (
      <div className="border-b border-dashed border-black/25 px-5 py-5">
        <SectionLabel>Thesis fit</SectionLabel>
        <p className="text-sm leading-snug text-black/60">
          Add your investment thesis in Settings and every pitch gets read against it.
        </p>
      </div>
    );
  }

  // ---- Pending / unscored / failed states. ----
  if (!fit || fit.status === "queued" || fit.status === "running") {
    return (
      <div className="border-b border-dashed border-black/25 px-5 py-5">
        <SectionLabel>Thesis fit</SectionLabel>
        <div className="flex items-center gap-2.5">
          <span className="h-1 w-24 overflow-hidden bg-black/10">
            <span className="block h-full w-1/3 animate-[fit-scan_1.2s_ease-in-out_infinite] bg-black/30" />
          </span>
          <span className="text-xs text-black/50">Scoring against your thesis</span>
        </div>
      </div>
    );
  }

  if (fit.status === "failed") {
    return (
      <div className="border-b border-dashed border-black/25 px-5 py-5">
        <SectionLabel>Thesis fit</SectionLabel>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-black/60">The last scoring run did not finish.</p>
          <button
            type="button"
            disabled={rescoring}
            onClick={onRescore}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:opacity-45"
          >
            <RefreshCw size={12} strokeWidth={1.5} aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const stale = fit.status === "stale";
  const insufficient = fit.status === "insufficient";
  const missingNotes = fit.dimensions
    .filter((d) => d.verdict === "unknown" && d.reason === "deal_missing")
    .map((d) => d.note)
    .slice(0, 3);
  const assessable = fit.dimensions.filter((d) => d.verdict !== "unknown").length;

  return (
    <div className="border-b border-dashed border-black/25">
      {/* Meter / insufficient header */}
      <div className={`px-5 pt-5 pb-4 ${stale ? "opacity-55" : ""}`}>
        {insufficient ? (
          <>
            <SectionLabel>Thesis fit</SectionLabel>
            <p className="text-base text-black">Not enough to score yet.</p>
            {missingNotes.length ? (
              <p className="mt-1 text-xs leading-snug text-black/55">{missingNotes.join(" ")}</p>
            ) : null}
            <p className="mt-1.5 text-xs text-black/45">
              Edit the profile to fill the gaps, then rescore.
            </p>
          </>
        ) : (
          <>
            <ScoreMeter score={fit.score ?? 0} verdict={fit.summaryLine ?? ""} />
            {stale ? (
              <p
                className="mt-1.5 text-[10px] uppercase tracking-[0.2em] text-black/45"
                style={monoFont}
              >
                Rescoring against your updated thesis
              </p>
            ) : null}
          </>
        )}
      </div>

      {/* Anti-thesis conflicts: the most prominent block in the frame. */}
      {fit.antiThesis.conflicts.length > 0 ? (
        <div className="mx-5 mb-4 border border-dashed border-black/40 px-4 py-3.5">
          <p className="text-[10px] uppercase tracking-[0.25em] text-black" style={monoFont}>
            Anti-thesis conflict
          </p>
          {fit.antiThesis.conflicts.map((c) => (
            <div key={`${c.thesisQuote}-${c.field}`} className="mt-2 flex flex-col gap-1">
              <p className="text-xs leading-snug text-black/70">
                <span className="font-medium text-black">Your thesis:</span> “{c.thesisQuote}”
              </p>
              <p className="text-xs leading-snug text-black/70">
                <span className="font-medium text-black">This pitch:</span> “{c.dealQuote}”
              </p>
            </div>
          ))}
          <p className="mt-2 text-[10px] text-black/45" style={monoFont}>
            Second read agreed · you decide
          </p>
        </div>
      ) : null}
      {fit.antiThesis.possible.length > 0 ? (
        <div className="mx-5 mb-4 border-black/15 border-l-2 pl-3">
          <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Worth checking by hand
          </p>
          {fit.antiThesis.possible.map((p) => (
            <p key={p.note} className="mt-1 text-xs leading-snug text-black/55">
              {p.note}
            </p>
          ))}
        </div>
      ) : null}

      {/* Dimension grid */}
      {fit.dimensions.length > 0 ? (
        <div className="border-t border-dashed border-black/25">
          {fit.dimensions.map((dim) => (
            <DimensionRow key={dim.key} dim={dim} />
          ))}
          <p
            className="px-5 py-2 text-right text-[10px] uppercase tracking-[0.2em] text-black/35 tabular-nums"
            style={monoFont}
          >
            {assessable} of {fit.dimensions.length} dimensions assessable
          </p>
        </div>
      ) : null}

      {/* Rationale */}
      {fit.rationale && !insufficient ? (
        <div className="border-t border-dashed border-black/25 px-5 py-4">
          <SectionLabel>Why this fit</SectionLabel>
          <div className="flex flex-col gap-2">
            {fit.rationale.split(/\n{2,}/).map((para) => (
              <p key={para.slice(0, 40)} className="text-xs leading-relaxed text-black/65">
                {para}
              </p>
            ))}
          </div>
        </div>
      ) : null}

      {/* Assign to (fund context only) */}
      {members.length > 0 ? (
        <div className="border-t border-dashed border-black/25 px-5 py-4">
          <SectionLabel>Assigned to</SectionLabel>
          <select
            value={deal.assignedTo ?? ""}
            disabled={assigning}
            onChange={(e) => onAssign(e.target.value)}
            className="h-9 w-full rounded-md border border-black/25 bg-transparent px-2.5 text-sm text-black outline-none transition-colors focus-visible:border-black disabled:opacity-45"
          >
            <option value="">Nobody yet</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* Pass note */}
      <div className="border-t border-dashed border-black/25 px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <SectionLabel>Pass note</SectionLabel>
          {!drafting ? (
            <button
              type="button"
              onClick={onDraftNote}
              className="mb-2 inline-flex h-7 items-center rounded-md border border-black/25 px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
            >
              {note || fit.passNote ? "Redraft" : "Draft a pass note"}
            </button>
          ) : null}
        </div>
        {drafting ? (
          <div className="flex items-center gap-2.5 py-1">
            <span className="h-1 w-24 overflow-hidden bg-black/10">
              <span className="block h-full w-1/3 animate-[fit-scan_1.2s_ease-in-out_infinite] bg-black/30" />
            </span>
            <span className="text-xs text-black/50">Drafting in your fund's voice</span>
          </div>
        ) : note || fit.passNote ? (
          <>
            <textarea
              key={note ?? fit.passNote ?? ""}
              defaultValue={note ?? fit.passNote ?? ""}
              rows={7}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-y rounded-md border border-black/25 bg-transparent px-3 py-2.5 text-sm leading-snug text-black outline-none transition-colors focus-visible:border-black"
            />
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <p className="text-[10px] text-black/45">
                A draft for you to edit and send yourself. VCOS never sends it.
              </p>
              <button
                type="button"
                onClick={() => copyNote(note ?? fit.passNote ?? "")}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-black/25 px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
              >
                <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
                Copy
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-black/45">
            A polite decline grounded in your stated focus, ready to edit and send yourself.
          </p>
        )}
      </div>

      {/* Footer: rescore + the principle caption */}
      <div className="flex items-center justify-between gap-3 border-t border-dashed border-black/25 px-5 py-3">
        <p className="text-[10px] leading-snug text-black/40">
          Fit measures alignment with your stated thesis, not company quality. You decide.
        </p>
        <button
          type="button"
          disabled={rescoring || stale}
          onClick={onRescore}
          title={fit.scoredAt ? `Scored ${formatReceived(fit.scoredAt)}` : undefined}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-black/55 transition-[transform,color] hover:text-black active:scale-[0.98] disabled:opacity-45"
        >
          <RefreshCw
            size={11}
            strokeWidth={1.5}
            aria-hidden="true"
            className={rescoring || stale ? "animate-spin" : ""}
          />
          Rescore
        </button>
      </div>
    </div>
  );
}
