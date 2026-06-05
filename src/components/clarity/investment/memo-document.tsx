"use client";

import { ExternalLink, ShieldCheck, TriangleAlert } from "lucide-react";
import { monoFont } from "@/lib/brand-styles";
import type { DdStepView } from "@/lib/clarity/dd/queries";
import type { Claim, StoredReport } from "@/lib/clarity/dd/schemas";
import { WORKSTREAMS } from "@/lib/clarity/dd/workstreams";
import { cleanDeep } from "@/lib/clarity/text";
import { Markdown } from "./markdown";

const REC_LABEL: Record<string, string> = {
  proceed: "Proceed",
  pass: "Pass",
  more_diligence: "More diligence",
};

const ASSESS_LABEL: Record<string, string> = {
  strong: "Strong",
  adequate: "Adequate",
  weak: "Weak",
  concerning: "Concerning",
  unknown: "Unknown",
};

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
      {children}
    </p>
  );
}

function Source({ source }: { source: string }) {
  const isUrl =
    /^https?:\/\//.test(source) || (/\.[a-z]{2,}/i.test(source) && !source.includes(" "));
  if (isUrl) {
    const href = source.startsWith("http") ? source : `https://${source}`;
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-0.5 text-black/45 underline decoration-black/20 underline-offset-2 transition-colors hover:text-black"
      >
        {source.replace(/^https?:\/\//, "").slice(0, 40)}
        <ExternalLink size={10} strokeWidth={1.5} aria-hidden="true" />
      </a>
    );
  }
  return <span className="text-black/45">{source}</span>;
}

function ClaimList({ claims }: { claims: Claim[] }) {
  if (claims.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-col gap-2">
      {claims.map((c) => (
        <li key={c.claim} className="border-black/15 border-l-2 pl-3">
          <p className="text-sm text-black/80">{c.claim}</p>
          <p className="mt-0.5 text-xs text-black/45">
            <span className="uppercase tracking-[0.1em]" style={monoFont}>
              {c.confidence}
            </span>{" "}
            . <Source source={c.source} />
          </p>
        </li>
      ))}
    </ul>
  );
}

function WorkstreamSection({ step }: { step: DdStepView }) {
  return (
    <section className="border-black/15 border-t border-dashed pt-5 first:border-t-0 first:pt-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="font-medium text-base text-black tracking-tight">{step.title}</h3>
        {step.findings?.assessment ? (
          <span
            className="inline-flex h-4 items-center rounded-full border border-black/15 px-2 text-[9px] text-black/50 uppercase tracking-[0.15em]"
            style={monoFont}
          >
            {ASSESS_LABEL[step.findings.assessment] ?? step.findings.assessment}
          </span>
        ) : null}
      </div>

      {step.analysis ? (
        <Markdown>{step.analysis}</Markdown>
      ) : step.summary ? (
        <p className="text-sm leading-relaxed text-black/75">{step.summary}</p>
      ) : null}

      {step.findings?.claims?.length ? (
        <>
          <Eyebrow>Key findings</Eyebrow>
          <ClaimList claims={step.findings.claims} />
        </>
      ) : null}

      {step.findings?.redFlags?.length ? (
        <div className="mt-3">
          <Eyebrow>Red flags</Eyebrow>
          <ul className="flex flex-col gap-1">
            {step.findings.redFlags.map((f) => (
              <li key={f} className="text-sm text-black/70">
                . {f}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export function MemoDocument({
  report: rawReport,
  steps: rawSteps,
}: {
  report: StoredReport;
  steps: DdStepView[];
}) {
  // Render-time scrub of every string (defends rows stored before the sanitizer
  // landed): strips any leaked tool-call / transcript artifact across the whole memo.
  const report = cleanDeep(rawReport);
  const steps = cleanDeep(rawSteps);
  const succeeded = steps.filter((s) => s.status === "succeeded");
  const byKey = new Map(succeeded.map((s) => [s.workstream, s]));
  const ordered = WORKSTREAMS.map((w) => byKey.get(w.key)).filter((s): s is DdStepView =>
    Boolean(s),
  );

  return (
    <article className="flex flex-col gap-7 border border-black/25 border-dashed p-5 sm:p-7">
      {/* Recommendation header */}
      <header>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <span
            className="inline-flex h-7 items-center rounded-full border border-black/30 px-3.5 font-medium text-[11px] text-black uppercase tracking-[0.15em]"
            style={monoFont}
          >
            {REC_LABEL[report.recommendation] ?? report.recommendation}
          </span>
          <span className="text-[10px] text-black/40 uppercase tracking-[0.25em]" style={monoFont}>
            Investment Committee memo
          </span>
        </div>
        {report.oneLiner ? (
          <p className="text-lg text-black leading-snug">{report.oneLiner}</p>
        ) : null}
      </header>

      {/* Thesis */}
      {report.thesis ? (
        <section>
          <Eyebrow>Investment thesis</Eyebrow>
          <Markdown>{report.thesis}</Markdown>
        </section>
      ) : null}

      {/* Executive summary (synthesized narrative) */}
      {report.sections?.length ? (
        <section>
          <Eyebrow>Executive summary</Eyebrow>
          <div className="flex flex-col gap-4">
            {report.sections.map((s) => (
              <div key={s.heading}>
                <h3 className="mb-1 font-medium text-black text-sm">{s.heading}</h3>
                <Markdown>{s.body}</Markdown>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Detailed findings by workstream */}
      {ordered.length ? (
        <section>
          <Eyebrow>Diligence findings</Eyebrow>
          <div className="flex flex-col gap-5">
            {ordered.map((step) => (
              <WorkstreamSection key={step.id} step={step} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Independent adversarial review */}
      {report.verification ? (
        <section className="border border-black/25 border-dashed bg-black/[0.015] p-4">
          <p
            className="mb-2 flex items-center gap-2 text-[10px] text-black/50 uppercase tracking-[0.25em]"
            style={monoFont}
          >
            <ShieldCheck size={13} strokeWidth={1.5} aria-hidden="true" />
            Independent review . confidence {report.verification.overallConfidence}
          </p>
          {report.verification.concerns?.length ? (
            <ul className="mb-2 flex flex-col gap-1.5">
              {report.verification.concerns.map((c) => (
                <li key={c.issue} className="text-sm text-black/75">
                  {c.issue}
                  <span
                    className="ml-2 text-[9px] text-black/40 uppercase tracking-[0.15em]"
                    style={monoFont}
                  >
                    {c.severity}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {report.verification.contradictions?.length ? (
            <div className="mb-2">
              <span
                className="text-[10px] text-black/40 uppercase tracking-[0.15em]"
                style={monoFont}
              >
                Contradictions
              </span>
              <ul className="mt-1 flex flex-col gap-1">
                {report.verification.contradictions.map((c) => (
                  <li key={c} className="text-black/65 text-sm">
                    . {c}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {report.verification.unsupportedClaims?.length ? (
            <div>
              <span
                className="text-[10px] text-black/40 uppercase tracking-[0.15em]"
                style={monoFont}
              >
                Unsupported claims
              </span>
              <ul className="mt-1 flex flex-col gap-1">
                {report.verification.unsupportedClaims.map((c) => (
                  <li key={c} className="text-black/65 text-sm">
                    . {c}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Risks & mitigants */}
      {report.risks?.length ? (
        <section>
          <Eyebrow>Risks & mitigants</Eyebrow>
          <ul className="flex flex-col gap-3">
            {report.risks.map((r) => (
              <li key={r.risk} className="border-black/15 border-l-2 pl-3">
                <p className="text-sm text-black">
                  {r.risk}
                  <span
                    className="ml-2 text-[9px] text-black/40 uppercase tracking-[0.15em]"
                    style={monoFont}
                  >
                    {r.severity}
                  </span>
                </p>
                <p className="text-black/55 text-xs leading-snug">Mitigant: {r.mitigant}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Information still needed */}
      {report.missingInputs?.length ? (
        <section className="border border-black/40 border-dashed p-4">
          <p
            className="mb-1 flex items-center gap-2 text-[10px] text-black/50 uppercase tracking-[0.25em]"
            style={monoFont}
          >
            <TriangleAlert size={13} strokeWidth={1.5} aria-hidden="true" />
            Still needed from the company ({report.missingInputs.length})
          </p>
          <p className="mb-3 text-black/60 text-sm">
            These could not be verified from the documents or the web. Upload them to the data room,
            then re-run.
          </p>
          <ul className="flex flex-col gap-2">
            {report.missingInputs.map((m) => (
              <li key={m.item} className="text-sm text-black">
                <span className="font-medium">{m.item}</span>
                <span className="text-black/55"> . {m.reason}</span>
                <span
                  className="ml-1 text-[10px] text-black/35 uppercase tracking-[0.15em]"
                  style={monoFont}
                >
                  {m.workstream}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
