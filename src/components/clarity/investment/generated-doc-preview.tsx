"use client";

import { Download, FileText, Loader2, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import {
  type GeneratedDocPreviewData,
  getGeneratedDocumentPreview,
} from "@/lib/clarity/docgen/actions";
import type { GeneratedDocView } from "@/lib/clarity/docgen/queries";
import { Markdown } from "./markdown";

const EXIT_MS = 160;

const KIND_LABEL: Record<string, string> = {
  memo: "Investment Memo",
  mou: "MOU",
  loi: "Letter of Intent",
  valuation_model: "Valuation Model",
  other: "Document",
};

const FORMAT_LABEL: Record<string, string> = {
  docx: ".docx",
  pdf: ".pdf",
  xlsx: ".xlsx",
};

// In-app preview for a generated document (memo / MOU / LOI / etc). Renders the authored
// Markdown the file was produced from, in an editorial document column, so a partner can
// read the whole memo without downloading. Centered modal with an emil-correct enter/exit
// (scale + opacity, strong ease-out, animated close), Escape + backdrop close, scroll lock.
export function GeneratedDocPreview({
  doc,
  open,
  onClose,
}: {
  doc: GeneratedDocView | null;
  open: boolean;
  onClose: () => void;
}) {
  // The doc currently on screen (retained through the exit animation after `doc` clears).
  const [active, setActive] = useState<GeneratedDocView | null>(null);
  const [shown, setShown] = useState(false);
  const [data, setData] = useState<GeneratedDocPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // Mount + enter on open; play the exit then unmount on close.
  useEffect(() => {
    if (open && doc) {
      setActive(doc);
      const frame = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    const t = setTimeout(() => setActive(null), EXIT_MS);
    return () => clearTimeout(t);
  }, [open, doc]);

  // Escape + scroll lock while a doc is on screen.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [active, onClose]);

  // Lazily fetch the authored Markdown + signed file URL when the modal opens.
  useEffect(() => {
    if (!open || !doc) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    setData(null);
    getGeneratedDocumentPreview(doc.id).then((res) => {
      if (!live) return;
      setLoading(false);
      if (res.ok) setData(res.data);
      else {
        setFailed(true);
        toast.error(res.error);
      }
    });
    return () => {
      live = false;
    };
  }, [open, doc]);

  if (!active) return null;

  const title = active.title ?? KIND_LABEL[active.kind] ?? "Document";
  const downloadLabel = `Download ${FORMAT_LABEL[data?.format ?? "docx"] ?? ""}`.trim();
  const download = () => {
    if (data?.url) window.open(data.url, "_blank", "noopener,noreferrer");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${title}`}
      onClick={onClose}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3 transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity sm:p-6 ${
        shown ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: stops backdrop close from firing on inner clicks */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ transformOrigin: "center" }}
        className={`flex max-h-[88dvh] w-full max-w-5xl flex-col border border-dashed border-black/25 bg-background transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transform-none motion-reduce:transition-opacity ${
          shown ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-dashed border-black/25 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileText
              size={15}
              strokeWidth={1.5}
              aria-hidden="true"
              className="shrink-0 text-black/45"
            />
            <span className="truncate text-black/80 text-sm">{title}</span>
            <span
              className="hidden shrink-0 rounded border border-black/20 border-dashed px-1.5 py-0.5 text-[10px] text-black/45 uppercase tracking-[0.15em] sm:inline"
              style={monoFont}
            >
              {KIND_LABEL[active.kind] ?? active.kind} . v{active.version}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {data?.url ? (
              <button
                type="button"
                onClick={download}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 font-medium text-black text-xs transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
              >
                <Download size={14} strokeWidth={1.5} aria-hidden="true" />
                <span className="hidden sm:inline">{downloadLabel}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/50 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="relative min-h-0 flex-1 bg-black/[0.015]">
          <PreviewBody data={data} loading={loading} failed={failed} onDownload={download} />
        </div>
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[42dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      {children}
    </div>
  );
}

function PreviewBody({
  data,
  loading,
  failed,
  onDownload,
}: {
  data: GeneratedDocPreviewData | null;
  loading: boolean;
  failed: boolean;
  onDownload: () => void;
}) {
  if (loading) {
    return (
      <Centered>
        <Loader2
          size={22}
          strokeWidth={1.5}
          className="animate-spin text-black/40"
          aria-hidden="true"
        />
      </Centered>
    );
  }
  if (failed || !data) {
    return (
      <Centered>
        <TriangleAlert size={24} strokeWidth={1.5} className="text-black/35" aria-hidden="true" />
        <p className="max-w-sm text-black/55 text-sm">
          This preview could not load. Try downloading the document.
        </p>
        <DownloadButton onClick={onDownload} disabled={!data?.url} />
      </Centered>
    );
  }
  if (data.markdown) {
    return (
      <div className="max-h-[80dvh] overflow-y-auto px-5 py-6 sm:px-8">
        <article className="mx-auto max-w-3xl">
          <Markdown>{data.markdown}</Markdown>
        </article>
      </div>
    );
  }
  // No authored Markdown (e.g. a spreadsheet model) - offer the file itself.
  return (
    <Centered>
      <FileText size={26} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />
      <p className="max-w-sm text-black/55 text-sm">
        This document type has no inline preview. Download it to view.
      </p>
      <DownloadButton onClick={onDownload} disabled={!data.url} />
    </Centered>
  );
}

function DownloadButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-black px-5 font-medium text-sm text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-40"
    >
      <Download size={16} strokeWidth={1.5} aria-hidden="true" />
      Download
    </button>
  );
}
