"use client";

// The one-sitting fund setup: a vertical progress rail on the left, one step
// at a time on the right. Steps are server-data-driven; the rail jumps
// anywhere, and the initial step is the first thing still missing.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/ui/text-field";
import { CashflowBackfill } from "@/components/vista/cashflow-backfill";
import { DocStatus, FundDocsIntake } from "@/components/vista/fund-docs-intake";
import { LpRosterEditor } from "@/components/vista/lp-roster-editor";
import { PositionsEditor } from "@/components/vista/positions-editor";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { createVehicle, updateVehicle, uploadFundDocuments } from "@/lib/quarter/actions";
import type {
  FlowRow,
  LpWithTotals,
  PositionRow,
  QcDocumentRow,
  VehicleOverview,
} from "@/lib/quarter/queries";

type Scope = { kind: "personal" } | { kind: "fund"; fundId: string };

interface SetupWizardProps {
  scope: Scope;
  vehicle: VehicleOverview | null;
  roster: LpWithTotals[];
  flows: FlowRow[];
  docs: QcDocumentRow[];
  positions: PositionRow[];
  pulseCompanies: { id: string; name: string }[];
}

const STEPS = [
  { n: 1, label: "The fund" },
  { n: 2, label: "The documents" },
  { n: 3, label: "The LPs" },
  { n: 4, label: "The history" },
  { n: 5, label: "The positions" },
  { n: 6, label: "The terms" },
];

const KIND_LABELS: Record<QcDocumentRow["kind"], string> = {
  lpa: "Partnership agreement",
  side_letter: "Side letter",
  admin_statement: "Administrator statement",
  prior_letter: "Quarterly letter",
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

const primaryBtn =
  "inline-flex h-10 items-center justify-center rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45";
const ghostBtn =
  "inline-flex h-10 items-center justify-center rounded-md px-3 text-sm font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45";

// The first thing still missing decides where the wizard opens.
function firstIncomplete(
  vehicle: VehicleOverview | null,
  roster: LpWithTotals[],
  flows: FlowRow[],
  docs: QcDocumentRow[],
  positions: PositionRow[],
): number {
  if (!vehicle) return 1;
  if (docs.length === 0) return 2;
  if (roster.length === 0) return 3;
  if (flows.length === 0) return 4;
  if (positions.length === 0) return 5;
  return 6;
}

// Step 01: the five facts everything downstream hangs on.
function StepFund({
  scope,
  vehicle,
  onSaved,
}: {
  scope: Scope;
  vehicle: VehicleOverview | null;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(vehicle?.name ?? "");
  const [vintage, setVintage] = useState(vehicle?.vintageYear ? String(vehicle.vintageYear) : "");
  const [firstClose, setFirstClose] = useState(vehicle?.firstCloseDate ?? "");
  const [admin, setAdmin] = useState(vehicle?.adminName ?? "");
  const [gp, setGp] = useState(vehicle?.gpEntityName ?? "");
  const [pending, setPending] = useState(false);

  const ready =
    name.trim().length > 0 && (vehicle != null || /^\d{4}-\d{2}-\d{2}$/.test(firstClose));

  async function save() {
    if (!ready || pending) return;
    setPending(true);
    try {
      const vintageYear =
        vintage.trim() && Number.isFinite(Number(vintage)) ? Number(vintage) : null;
      const result = vehicle
        ? await updateVehicle(vehicle.id, {
            name,
            vintageYear,
            adminName: admin || null,
            gpEntityName: gp || null,
          })
        : await createVehicle({
            scope,
            name,
            vintageYear,
            firstCloseDate: firstClose,
            gpEntityName: gp || null,
            adminName: admin || null,
          });
      if (result.ok) {
        toast(vehicle ? "Saved." : "The fund is on file.");
        onSaved();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <h2 className="text-xl font-medium tracking-tight text-black">The fund</h2>
      <p className="mt-1 text-sm leading-snug text-black/60">
        Five facts. Everything downstream hangs on them.
      </p>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <TextField
            label="Fund name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Harbourline Ventures I"
          />
        </div>
        <TextField
          label="Vintage year"
          type="number"
          inputMode="numeric"
          value={vintage}
          onChange={(e) => setVintage(e.target.value)}
          placeholder="2022"
          hint="The year the fund started writing checks."
        />
        <TextField
          label="First close date"
          type="date"
          value={firstClose}
          onChange={(e) => setFirstClose(e.target.value)}
          disabled={vehicle != null}
          hint="First close: the day the fund legally began. Fees accrue from here."
        />
        <TextField
          label="Fund administrator"
          value={admin}
          onChange={(e) => setAdmin(e.target.value)}
          hint="The firm that keeps the official books. Statements come from them."
        />
        <TextField
          label="GP entity"
          value={gp}
          onChange={(e) => setGp(e.target.value)}
          hint="The legal entity that runs the fund and signs for it."
        />
      </div>
      <div className="mt-8 flex items-center justify-end border-t border-dashed border-black/15 pt-4">
        <button type="button" disabled={!ready || pending} onClick={save} className={primaryBtn}>
          {pending ? "Saving" : "Continue"}
        </button>
      </div>
    </div>
  );
}

// A quiet per-LP row on step 03: one side letter per LP, chip once it is filed.
function SideLetterRow({
  qcFundId,
  lp,
  doc,
}: {
  qcFundId: string;
  lp: LpWithTotals;
  doc: QcDocumentRow | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  const submit = (file: File) =>
    startTransition(async () => {
      const fd = new FormData();
      fd.append("files", file);
      const res = await uploadFundDocuments(qcFundId, "side_letter", fd, { lpId: lp.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.data.alreadyOnFile > 0) toast("Already on file.");
      if (res.data.uploaded > 0) toast(`Side letter on file for ${lp.name}.`);
      router.refresh();
    });

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-dashed border-black/15 px-3 py-2">
      <span className="min-w-0 truncate text-sm text-black">{lp.name}</span>
      {doc ? (
        <span className="inline-flex max-w-full items-center gap-2 border border-dashed border-black/25 px-2 py-1">
          <span className="max-w-52 truncate text-[11px] text-black/70" style={monoFont}>
            {doc.filename ?? "Side letter"}
          </span>
          <DocStatus status={doc.parseStatus} />
        </span>
      ) : (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
          >
            {pending ? "Storing..." : "Attach a side letter"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx,.txt,.md,.rtf"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) submit(file);
              e.target.value = "";
            }}
          />
        </>
      )}
    </div>
  );
}

export function SetupWizard({
  scope,
  vehicle,
  roster,
  flows,
  docs,
  positions,
  pulseCompanies,
}: SetupWizardProps) {
  const [step, setStep] = useState(() => firstIncomplete(vehicle, roster, flows, docs, positions));

  const done: Record<number, boolean> = {
    1: vehicle != null,
    2: docs.length > 0,
    3: roster.length > 0,
    4: flows.length > 0,
    5: positions.length > 0,
    6: false,
  };

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <SectionLabel>VCOS / Vista. Fund setup</SectionLabel>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-black md:text-4xl">
            Set up the{" "}
            <span className="font-semibold italic" style={serifFont}>
              fund.
            </span>
          </h1>
        </div>
        <span className="text-[10px] text-black/45" style={monoFont}>
          about 25 minutes, one sitting
        </span>
      </div>

      <div className="border border-dashed border-black/25 md:flex">
        {/* The progress rail */}
        <nav
          aria-label="Setup steps"
          className="flex shrink-0 overflow-x-auto border-b border-dashed border-black/25 md:w-60 md:flex-col md:overflow-visible md:border-r md:border-b-0 md:py-4"
        >
          {STEPS.map((s) => {
            const current = step === s.n;
            return (
              <button
                key={s.n}
                type="button"
                onClick={() => setStep(s.n)}
                disabled={s.n > 1 && !vehicle}
                aria-current={current ? "step" : undefined}
                className={`flex shrink-0 items-center gap-3 border-l-2 px-4 py-3 text-left transition-[transform,color,background-color] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 md:w-full ${
                  current ? "border-[#ffaa40]" : "border-transparent hover:bg-black/[0.03]"
                }`}
              >
                <span
                  className={`text-[11px] tabular-nums ${current ? "text-black" : "text-black/40"}`}
                  style={monoFont}
                >
                  {String(s.n).padStart(2, "0")}
                </span>
                <span
                  className={`text-[10px] uppercase tracking-[0.25em] ${current ? "text-black" : "text-black/40"}`}
                  style={monoFont}
                >
                  {s.label}
                </span>
                {done[s.n] ? (
                  <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 rounded-full bg-black" />
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* The current step */}
        <div className="min-w-0 flex-1 p-5 md:p-8">
          <div className="max-w-2xl">
            {step === 1 ? (
              <StepFund scope={scope} vehicle={vehicle} onSaved={() => setStep(2)} />
            ) : null}

            {step === 2 && vehicle ? (
              <div>
                <h2 className="text-xl font-medium tracking-tight text-black">The documents</h2>
                <p className="mt-1 text-sm leading-snug text-black/60">
                  VCOS reads these. You confirm every term it finds.
                </p>
                <div className="mt-6">
                  <FundDocsIntake
                    qcFundId={vehicle.id}
                    docs={docs}
                    slots={[
                      {
                        kind: "lpa",
                        title: "The Limited Partnership Agreement",
                        hint: "The rulebook. Fees, carry, and the waterfall live here.",
                      },
                      {
                        kind: "admin_statement",
                        title: "The latest capital-account statement from your administrator",
                        hint: "The numbers the fund reconciles against.",
                        needsPeriodEnd: true,
                      },
                      {
                        kind: "prior_letter",
                        title: "A past quarterly letter (so the draft sounds like you)",
                        hint: "Optional. It teaches the letter your voice.",
                      },
                    ]}
                  />
                </div>
                <div className="mt-8 flex items-center justify-between border-t border-dashed border-black/15 pt-4">
                  <button type="button" onClick={() => setStep(1)} className={ghostBtn}>
                    Back
                  </button>
                  <button type="button" onClick={() => setStep(3)} className={primaryBtn}>
                    Continue
                  </button>
                </div>
              </div>
            ) : null}

            {step === 3 && vehicle ? (
              <div>
                <h2 className="text-xl font-medium tracking-tight text-black">The LPs</h2>
                <p className="mt-1 text-sm leading-snug text-black/60">
                  The roster the quarter's math runs on.
                </p>
                <div className="mt-6">
                  <LpRosterEditor qcFundId={vehicle.id} roster={roster} />
                </div>
                {roster.length > 0 ? (
                  <div className="mt-8">
                    <SectionLabel>Side letters</SectionLabel>
                    <p className="mt-1 text-sm leading-snug text-black/60">
                      Side letters change the math for one LP. VCOS reads them; you confirm every
                      term.
                    </p>
                    <div className="mt-3 flex flex-col gap-2">
                      {roster.map((lp) => (
                        <SideLetterRow
                          key={lp.id}
                          qcFundId={vehicle.id}
                          lp={lp}
                          doc={
                            docs.find((d) => d.kind === "side_letter" && d.lpId === lp.id) ?? null
                          }
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="mt-8 flex items-center justify-between border-t border-dashed border-black/15 pt-4">
                  <button type="button" onClick={() => setStep(2)} className={ghostBtn}>
                    Back
                  </button>
                  <button type="button" onClick={() => setStep(4)} className={primaryBtn}>
                    Continue
                  </button>
                </div>
              </div>
            ) : null}

            {step === 4 && vehicle ? (
              <div>
                <h2 className="text-xl font-medium tracking-tight text-black">The history</h2>
                <p className="mt-1 text-sm leading-snug text-black/60">
                  Every capital call and distribution to date, on the record.
                </p>
                <div className="mt-6">
                  <CashflowBackfill
                    qcFundId={vehicle.id}
                    lps={roster.map((l) => ({
                      id: l.id,
                      name: l.name,
                      committedUsd: l.committedUsd,
                    }))}
                    flows={flows}
                  />
                </div>
                <div className="mt-8 flex items-center justify-between border-t border-dashed border-black/15 pt-4">
                  <button type="button" onClick={() => setStep(3)} className={ghostBtn}>
                    Back
                  </button>
                  <button type="button" onClick={() => setStep(5)} className={primaryBtn}>
                    That is the history
                  </button>
                </div>
              </div>
            ) : null}

            {step === 5 && vehicle ? (
              <div>
                <h2 className="text-xl font-medium tracking-tight text-black">The positions</h2>
                <p className="mt-1 text-sm leading-snug text-black/60">
                  The companies the fund holds. Each one carries the invested cost and the realized
                  proceeds the quarter's NAV runs on.
                </p>
                <div className="mt-6">
                  <PositionsEditor
                    qcFundId={vehicle.id}
                    positions={positions}
                    pulseCompanies={pulseCompanies}
                  />
                </div>
                <div className="mt-8 flex items-center justify-between border-t border-dashed border-black/15 pt-4">
                  <button type="button" onClick={() => setStep(4)} className={ghostBtn}>
                    Back
                  </button>
                  <button type="button" onClick={() => setStep(6)} className={primaryBtn}>
                    Continue
                  </button>
                </div>
              </div>
            ) : null}

            {step === 6 && vehicle ? (
              <div>
                <h2 className="text-xl font-medium tracking-tight text-black">The terms</h2>
                <p className="mt-1 text-sm leading-snug text-black/60">
                  Every term VCOS finds will wait here for your confirmation. You can finish this
                  later. The register keeps your place.
                </p>
                <div className="mt-6 flex flex-col gap-2">
                  {docs.length > 0 ? (
                    docs.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-dashed border-black/15 px-3 py-2.5"
                      >
                        <span className="min-w-0 flex-1 truncate text-sm text-black">
                          {d.filename ?? "Document"}
                        </span>
                        <span className="shrink-0 text-xs text-black/45">
                          {KIND_LABELS[d.kind]}
                        </span>
                        <DocStatus status={d.parseStatus} />
                      </div>
                    ))
                  ) : (
                    <p className="border border-dashed border-black/15 px-3 py-2.5 text-sm text-black/60">
                      Nothing on file yet. Step 02 takes the documents.
                    </p>
                  )}
                </div>
                <div className="mt-8 flex items-center justify-between border-t border-dashed border-black/15 pt-4">
                  <button type="button" onClick={() => setStep(5)} className={ghostBtn}>
                    Back
                  </button>
                  <Link href="/vista" className={primaryBtn}>
                    Open the quarter board
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
