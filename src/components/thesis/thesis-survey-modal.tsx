"use client";

import { ArrowRight, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { extractThesisAction, saveThesis } from "@/lib/thesis/actions";
import {
  ADVANCED_FIELDS,
  advancedHasValues,
  CORE_FIELDS,
  emptyThesisFields,
  isFieldDefEmpty,
  NOTES_FIELDS,
} from "@/lib/thesis/schema";
import type { ThesisFields, ThesisRecord, ThesisScope } from "@/lib/thesis/types";
import { AdvancedDisclosure, FieldControl } from "./thesis-fields";
import { ThesisReview } from "./thesis-review";

type Step = "choose" | "thesis" | "analyzing" | "fill" | "review";
export type SurveyOutcome = "completed" | "skipped" | "dismissed";

interface Props {
  open: boolean;
  scope: ThesisScope;
  fundId?: string | null;
  fundName?: string | null;
  personalPrefill?: ThesisRecord | null;
  onClose: (outcome: SurveyOutcome) => void;
}

const ANALYZING_LINES = [
  "Reading your thesis",
  "Extracting stages, sectors, and check size",
  "Mapping geographies and focus",
  "Structuring the details",
];

const PROGRESS_STEPS: Step[] = ["thesis", "fill", "review"];

function hasContent(record: ThesisRecord | null | undefined): boolean {
  if (!record) return false;
  if (record.rawThesis.trim()) return true;
  return Object.values(record.fields).some((v) =>
    Array.isArray(v) ? v.length > 0 : v != null && v !== "",
  );
}

export function ThesisSurveyModal({
  open,
  scope,
  fundId,
  fundName,
  personalPrefill,
  onClose,
}: Props) {
  const canReuse = scope === "fund" && hasContent(personalPrefill);

  const [step, setStep] = useState<Step>("thesis");
  const [rawThesis, setRawThesis] = useState("");
  const [fields, setFields] = useState<ThesisFields>(emptyThesisFields);
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Holds the latest close handler so the Escape listener never goes stale
  // without re-binding on every render.
  const escapeRef = useRef<() => void>(() => {});
  const bodyRef = useRef<HTMLDivElement>(null);

  // (Re)initialize whenever the modal opens.
  useEffect(() => {
    if (!open) return;
    setStep(canReuse ? "choose" : "thesis");
    setRawThesis("");
    setFields(emptyThesisFields());
    setUncertain([]);
    setQuestionIds([]);
    setError(null);
  }, [open, canReuse]);

  // Lock body scroll + Escape to close.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") escapeRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  // Each step starts at the top of the scroll area.
  // biome-ignore lint/correctness/useExhaustiveDependencies: step is the scroll-reset trigger
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  // Cycle the analyzing status lines.
  const [lineIndex, setLineIndex] = useState(0);
  useEffect(() => {
    if (step !== "analyzing") return;
    setLineIndex(0);
    const id = setInterval(() => setLineIndex((i) => (i + 1) % ANALYZING_LINES.length), 1300);
    return () => clearInterval(id);
  }, [step]);

  if (!open || typeof document === "undefined") return null;

  function enterFill(nextFields: ThesisFields, nextUncertain: string[]) {
    const empties = CORE_FIELDS.filter((d) => isFieldDefEmpty(d, nextFields)).map((d) => d.id);
    setFields(nextFields);
    setUncertain(nextUncertain);
    setQuestionIds(empties);
    setStep("fill");
  }

  function analyze() {
    if (rawThesis.trim().length < 12) {
      setError("Add a little more so we have something to work with, or fill it in by hand.");
      return;
    }
    setError(null);
    setStep("analyzing");
    startTransition(async () => {
      const result = await extractThesisAction(rawThesis);
      if (result.ok && result.data) {
        enterFill(result.data.fields, result.data.uncertainFields);
      } else {
        setStep("thesis");
        setError(result.ok ? null : result.error);
        if (!result.ok) toast(result.error);
      }
    });
  }

  function persist(status: "completed" | "skipped", outcome: SurveyOutcome) {
    startTransition(async () => {
      const result = await saveThesis({
        scope,
        fundId,
        rawThesis,
        fields,
        uncertainFields: uncertain,
        status,
      });
      if (result.ok) {
        if (status === "completed") toast("Thesis saved");
        onClose(outcome);
      } else {
        setError(result.error);
        toast(result.error);
      }
    });
  }

  function requestClose() {
    if (pending) return;
    // Personal onboarding auto-opens once; record a skip so it doesn't reappear.
    if (scope === "personal") persist("skipped", "skipped");
    else onClose("dismissed");
  }
  escapeRef.current = requestClose;

  const progressIndex = PROGRESS_STEPS.indexOf(step === "analyzing" ? "thesis" : step);
  const eyebrow = scope === "fund" ? `VCOS / ${fundName ?? "New fund"}` : "VCOS / Your thesis";

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 cursor-default bg-black/40"
        onClick={requestClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Investment thesis"
        className="vcos-rise-tight relative flex h-full w-full flex-col bg-background sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:border sm:border-black/25 sm:border-dashed"
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-black/10 border-b border-dashed px-6 pt-6 pb-5 sm:px-8">
          <div className="flex flex-col gap-3">
            <span
              className="text-[10px] uppercase tracking-[0.25em] text-black/45"
              style={monoFont}
            >
              {eyebrow}
            </span>
            {step !== "choose" ? (
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {PROGRESS_STEPS.map((s, i) => (
                  <span
                    key={s}
                    className={`h-1 w-7 rounded-full transition-colors duration-300 ease-out ${
                      i <= progressIndex ? "bg-black" : "bg-black/15"
                    }`}
                  />
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={requestClose}
            disabled={pending}
            className="-mt-1 -mr-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black disabled:opacity-40"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
          {step === "choose" ? (
            <ChooseStep onReuse={reuse} onFresh={() => setStep("thesis")} />
          ) : null}
          {step === "thesis" ? (
            <ThesisStep
              scope={scope}
              value={rawThesis}
              onChange={setRawThesis}
              error={error}
              disabled={pending}
            />
          ) : null}
          {step === "analyzing" ? <AnalyzingStep line={ANALYZING_LINES[lineIndex]} /> : null}
          {step === "fill" ? (
            <FillStep
              fields={fields}
              onChange={setFields}
              uncertain={uncertain}
              questionIds={questionIds}
            />
          ) : null}
          {step === "review" ? (
            <ReviewStep fields={fields} rawThesis={rawThesis} uncertain={uncertain} error={error} />
          ) : null}
        </div>

        {/* Footer */}
        {step !== "analyzing" && step !== "choose" ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 gap-y-3 border-black/10 border-t border-dashed bg-black/[0.015] px-6 py-4 sm:px-8">
            <FooterLeft
              step={step}
              pending={pending}
              onSkip={() => persist("skipped", "skipped")}
              onBack={() => setStep(step === "review" ? "fill" : canReuse ? "choose" : "thesis")}
            />
            <FooterRight
              step={step}
              pending={pending}
              onAnalyze={analyze}
              onManual={() => enterFill(fields, [])}
              onContinue={() => setStep("review")}
              onSave={() => persist("completed", "completed")}
            />
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );

  function reuse() {
    if (!personalPrefill) return;
    setRawThesis(personalPrefill.rawThesis);
    enterFill(personalPrefill.fields, personalPrefill.uncertainFields);
  }
}

// ---- Steps ---------------------------------------------------------------

function ChooseStep({ onReuse, onFresh }: { onReuse: () => void; onFresh: () => void }) {
  return (
    <div className="vcos-rise-tight flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-medium tracking-tight text-black">Reuse your thesis?</h2>
        <p className="text-sm leading-snug text-black/60">
          You already wrote a personal thesis. Start this fund from it, or from a blank page.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <ChoiceCard
          title="Use my personal thesis"
          body="Carry over what you already wrote. You can edit anything before saving."
          onClick={onReuse}
        />
        <ChoiceCard
          title="Start fresh"
          body="Write this fund's thesis from scratch."
          onClick={onFresh}
        />
      </div>
    </div>
  );
}

function ChoiceCard({
  title,
  body,
  onClick,
}: {
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center justify-between gap-4 border border-black/25 border-dashed bg-background px-5 py-4 text-left transition-[border-color,background-color,transform] duration-150 ease-out hover:border-black/40 hover:bg-black/[0.02] active:scale-[0.99]"
    >
      <span className="flex flex-col gap-1">
        <span className="text-sm font-medium text-black">{title}</span>
        <span className="text-sm leading-snug text-black/55">{body}</span>
      </span>
      <ArrowRight
        size={18}
        strokeWidth={1.5}
        aria-hidden="true"
        className="shrink-0 text-black/30 transition-[color,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-black/60"
      />
    </button>
  );
}

function ThesisStep({
  scope,
  value,
  onChange,
  error,
  disabled,
}: {
  scope: ThesisScope;
  value: string;
  onChange: (v: string) => void;
  error: string | null;
  disabled: boolean;
}) {
  return (
    <div className="vcos-rise-tight flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-medium tracking-tight text-black">
          {scope === "fund" ? "Tell us about this fund" : "Tell us about your investing"}
        </h2>
        <p className="text-sm leading-snug text-black/60">
          Paste your investment thesis in your own words. A sentence or a few paragraphs, whatever
          you've got. We'll structure it for you. None of this is mandatory.
        </p>
      </div>
      <Textarea
        label="Your thesis"
        autoFocus
        rows={9}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. We're a seed-stage fund writing $500K to $1.5M first checks into B2B SaaS and developer tools across North America. We lead rounds, target 8 to 12 percent ownership, and back technical founders. We don't do crypto or hardware."
      />
      {error ? <FormError>{error}</FormError> : null}
    </div>
  );
}

function AnalyzingStep({ line }: { line: string }) {
  return (
    <div className="flex min-h-[280px] flex-col items-center justify-center gap-5 text-center">
      <Loader2
        size={22}
        strokeWidth={1.5}
        className="animate-spin text-black/70"
        aria-hidden="true"
      />
      <div className="flex flex-col gap-2">
        <p className="text-base font-medium text-black">Analyzing your thesis</p>
        <p
          key={line}
          className="vcos-rise-tight text-xs uppercase tracking-[0.2em] text-black/45"
          style={monoFont}
          aria-live="polite"
        >
          {line}
        </p>
      </div>
    </div>
  );
}

function FillStep({
  fields,
  onChange,
  uncertain,
  questionIds,
}: {
  fields: ThesisFields;
  onChange: (next: ThesisFields) => void;
  uncertain: string[];
  questionIds: string[];
}) {
  const uncertainSet = new Set(uncertain);
  const questions = CORE_FIELDS.filter((d) => questionIds.includes(d.id));
  const confirmed = CORE_FIELDS.filter((d) => !questionIds.includes(d.id));
  const isUncertain = (key?: keyof ThesisFields, minKey?: keyof ThesisFields) =>
    Boolean((key && uncertainSet.has(key)) || (minKey && uncertainSet.has(minKey)));

  return (
    <div className="vcos-rise-tight flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-medium tracking-tight text-black">A few details</h2>
        <p className="text-sm leading-snug text-black/60">
          We pulled out what we could. Confirm what's right, answer anything missing, and add more
          if you want. Everything here is optional.
        </p>
      </div>

      {questions.length ? (
        <Section title={confirmed.length ? "A few questions" : "Tell us a little more"}>
          {questions.map((def) => (
            <FieldControl
              key={def.id}
              def={def}
              fields={fields}
              onChange={onChange}
              uncertain={isUncertain(def.key, def.minKey)}
            />
          ))}
        </Section>
      ) : null}

      {confirmed.length ? (
        <Section title="What we picked up">
          {confirmed.map((def) => (
            <FieldControl
              key={def.id}
              def={def}
              fields={fields}
              onChange={onChange}
              uncertain={isUncertain(def.key, def.minKey)}
            />
          ))}
        </Section>
      ) : null}

      <AdvancedDisclosure defaultOpen={advancedHasValues(fields)}>
        <div className="flex flex-col gap-7 pt-6">
          {ADVANCED_FIELDS.map((def) => (
            <FieldControl
              key={def.id}
              def={def}
              fields={fields}
              onChange={onChange}
              uncertain={isUncertain(def.key, def.minKey)}
            />
          ))}
        </div>
      </AdvancedDisclosure>

      <div className="flex flex-col gap-7 border-black/10 border-t border-dashed pt-6">
        {NOTES_FIELDS.map((def) => (
          <FieldControl key={def.id} def={def} fields={fields} onChange={onChange} />
        ))}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
        {title}
      </span>
      {children}
    </div>
  );
}

function ReviewStep({
  fields,
  rawThesis,
  uncertain,
  error,
}: {
  fields: ThesisFields;
  rawThesis: string;
  uncertain: string[];
  error: string | null;
}) {
  return (
    <div className="vcos-rise-tight flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-medium tracking-tight text-black">Review</h2>
        <p className="text-sm leading-snug text-black/60">
          Here's your thesis as we'll save it. You can change any of this anytime in Settings.
        </p>
      </div>
      <ThesisReview fields={fields} rawThesis={rawThesis} uncertainFields={uncertain} />
      {error ? <FormError>{error}</FormError> : null}
    </div>
  );
}

// ---- Footer actions ------------------------------------------------------

function FooterLeft({
  step,
  pending,
  onSkip,
  onBack,
}: {
  step: Step;
  pending: boolean;
  onSkip: () => void;
  onBack: () => void;
}) {
  if (step === "thesis") {
    return (
      <Button type="button" variant="ghost" onClick={onSkip} disabled={pending}>
        Skip for now
      </Button>
    );
  }
  if (step === "fill" || step === "review") {
    return (
      <Button type="button" variant="ghost" onClick={onBack} disabled={pending}>
        Back
      </Button>
    );
  }
  return <span />;
}

function FooterRight({
  step,
  pending,
  onAnalyze,
  onManual,
  onContinue,
  onSave,
}: {
  step: Step;
  pending: boolean;
  onAnalyze: () => void;
  onManual: () => void;
  onContinue: () => void;
  onSave: () => void;
}) {
  if (step === "thesis") {
    return (
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" onClick={onManual} disabled={pending}>
          Fill in manually
        </Button>
        <Button type="button" onClick={onAnalyze} loading={pending}>
          Analyze
        </Button>
      </div>
    );
  }
  if (step === "fill") {
    return (
      <Button type="button" onClick={onContinue} disabled={pending}>
        Continue
      </Button>
    );
  }
  if (step === "review") {
    return (
      <Button type="button" onClick={onSave} loading={pending}>
        Save thesis
      </Button>
    );
  }
  return <span />;
}
