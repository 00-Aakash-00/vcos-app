"use client";

import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  Pencil,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import {
  generateDocument,
  getGeneratedDocumentUrl,
  iterateDocument,
} from "@/lib/clarity/docgen/actions";
import type { DocKind } from "@/lib/clarity/docgen/author";
import type { GeneratedDocView } from "@/lib/clarity/docgen/queries";
import { GeneratedDocPreview } from "./generated-doc-preview";

const KINDS: { key: DocKind; label: string; hint: string }[] = [
  { key: "memo", label: "Investment Memo", hint: "A full IC memo grounded in the diligence." },
  { key: "mou", label: "MOU", hint: "A non-binding memorandum of understanding." },
  { key: "loi", label: "Letter of Intent", hint: "A non-binding letter of intent." },
];

function StatusChip({ status }: { status: GeneratedDocView["status"] }) {
  if (status === "ready")
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] text-black/45 uppercase tracking-[0.15em]"
        style={monoFont}
      >
        <CheckCircle2 size={12} strokeWidth={1.5} aria-hidden="true" /> Ready
      </span>
    );
  if (status === "failed")
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] text-black/45 uppercase tracking-[0.15em]"
        style={monoFont}
      >
        <TriangleAlert size={12} strokeWidth={1.5} aria-hidden="true" /> Failed
      </span>
    );
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] text-black/45 uppercase tracking-[0.15em]"
      style={monoFont}
    >
      <Loader2 size={12} strokeWidth={1.5} className="animate-spin" aria-hidden="true" /> Writing
    </span>
  );
}

export function DocgenPanel({
  companyProfileId,
  documents,
}: {
  companyProfileId: string;
  documents: GeneratedDocView[];
}) {
  const router = useRouter();
  const [kind, setKind] = useState<DocKind>("memo");
  const [notes, setNotes] = useState("");
  const [generating, setGenerating] = useState(false);
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [preview, setPreview] = useState<GeneratedDocView | null>(null);

  const anyGenerating = documents.some((d) => d.status === "generating");
  useEffect(() => {
    if (!anyGenerating) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [anyGenerating, router]);

  async function generate() {
    setGenerating(true);
    try {
      const res = await generateDocument(companyProfileId, kind, notes);
      if (res.ok) {
        toast(`Writing the ${KINDS.find((k) => k.key === kind)?.label}`);
        setNotes("");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setGenerating(false);
    }
  }

  async function download(id: string) {
    const res = await getGeneratedDocumentUrl(id);
    if (res.ok) window.open(res.data, "_blank", "noopener,noreferrer");
    else toast.error(res.error);
  }

  async function submitFeedback(id: string) {
    if (!feedback.trim()) return;
    const res = await iterateDocument(companyProfileId, id, feedback);
    if (res.ok) {
      toast("Revising");
      setFeedbackFor(null);
      setFeedback("");
      router.refresh();
    } else {
      toast.error(res.error);
    }
  }

  const active = KINDS.find((k) => k.key === kind);

  return (
    <div className="flex flex-col gap-4">
      {/* Generator */}
      <div className="border border-black/25 border-dashed p-4">
        <p className="mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
          Generate a document
        </p>
        <div className="mb-3 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              onClick={() => setKind(k.key)}
              className={`rounded-md border px-3 py-1.5 font-medium text-xs transition-colors ${
                k.key === kind
                  ? "border-black/40 bg-black text-white"
                  : "border-black/15 text-black/60 hover:bg-black/5"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <p className="mb-2 text-black/55 text-sm">
          {active?.hint} It is grounded in this investment's diligence.
        </p>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="Notes and terms to include (round size, instrument, valuation, ownership, exclusivity, governing law, anything specific)..."
          className="w-full resize-y border border-black/25 border-dashed bg-transparent px-3 py-2.5 text-sm leading-relaxed outline-none transition-colors focus:border-black/40"
        />
        <button
          type="button"
          disabled={generating}
          onClick={generate}
          className="mt-3 inline-flex h-11 items-center gap-2 rounded-md bg-black px-5 font-medium text-sm text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-45"
        >
          {generating ? (
            <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          ) : (
            <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
          {generating ? "Starting" : "Generate"}
        </button>
      </div>

      {/* List */}
      {documents.length === 0 ? (
        <div className="border border-black/25 border-dashed px-5 py-10 text-center">
          <FileText
            size={28}
            strokeWidth={1.5}
            aria-hidden="true"
            className="mx-auto text-black/30"
          />
          <p className="mt-3 text-black/60 text-sm">
            No documents yet. Generate a memo or MOU above.
          </p>
        </div>
      ) : (
        <ul className="border border-black/25 border-dashed">
          {documents.map((d) => (
            <li
              key={d.id}
              className="border-black/15 border-b border-dashed px-4 py-3 last:border-b-0"
            >
              <div className="flex items-center gap-3">
                <FileText
                  size={16}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className="shrink-0 text-black/45"
                />
                <div className="min-w-0 flex-1">
                  {d.status === "ready" ? (
                    <button
                      type="button"
                      onClick={() => setPreview(d)}
                      className="block max-w-full truncate text-left text-black text-sm hover:underline"
                    >
                      {d.title ?? d.kind}
                    </button>
                  ) : (
                    <span className="text-black text-sm">{d.title ?? d.kind}</span>
                  )}
                  <div
                    className="text-[10px] text-black/40 uppercase tracking-[0.15em]"
                    style={monoFont}
                  >
                    v{d.version}
                  </div>
                </div>
                <StatusChip status={d.status} />
                {d.status === "ready" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreview(d)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 px-2.5 font-medium text-black text-xs transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
                    >
                      <Eye size={13} strokeWidth={1.5} aria-hidden="true" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => download(d.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 px-2.5 font-medium text-black text-xs transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
                    >
                      <Download size={13} strokeWidth={1.5} aria-hidden="true" /> Download
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedbackFor(feedbackFor === d.id ? null : d.id)}
                      aria-label="Request changes"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
                    >
                      <Pencil size={14} strokeWidth={1.5} />
                    </button>
                  </>
                ) : null}
              </div>
              {feedbackFor === d.id ? (
                <div className="mt-2 flex flex-col gap-2">
                  <textarea
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    rows={2}
                    placeholder="What should change? The document's structure is preserved."
                    className="w-full resize-y border border-black/25 border-dashed bg-transparent px-3 py-2 text-sm outline-none transition-colors focus:border-black/40"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => submitFeedback(d.id)}
                      className="inline-flex h-9 items-center rounded-md bg-black px-4 font-medium text-sm text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
                    >
                      Submit revision
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedbackFor(null)}
                      className="inline-flex h-9 items-center rounded-md border border-black/25 px-4 font-medium text-black text-sm transition-colors hover:bg-black/5"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <GeneratedDocPreview doc={preview} open={!!preview} onClose={() => setPreview(null)} />
    </div>
  );
}
