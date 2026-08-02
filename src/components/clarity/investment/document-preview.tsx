"use client";

import { ExternalLink, FileText, Loader2, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useScrollLockEscape } from "@/hooks/use-scroll-lock-escape";
import { monoFont } from "@/lib/brand-styles";
import {
  type DocumentPreviewData,
  getClarityDocumentPreview,
} from "@/lib/clarity/documents/actions";
import { DOC_TYPE_LABELS } from "@/lib/clarity/documents/doc-types";
import type { ClarityDoc } from "@/lib/clarity/documents/queries";
import { Markdown } from "./markdown";
import { SheetTable } from "./sheet-table";

const EXIT_MS = 160;

function isPdf(contentType: string | null, filename: string | null): boolean {
  return (contentType ?? "").includes("pdf") || /\.pdf$/i.test(filename ?? "");
}
function isWebImage(contentType: string | null, filename: string | null): boolean {
  if (/^image\/(png|jpeg|jpg|gif|webp|bmp)$/.test(contentType ?? "")) return true;
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(filename ?? "");
}

// Everything the previewer actually reads. Narrower than ClarityDoc so Flow can open an
// emailed attachment (an inbound_attachments row, which has no summary/analysis) through
// the same component rather than a second, poorer viewer.
export type PreviewDoc = Pick<ClarityDoc, "id" | "source" | "filename" | "docType" | "parseStatus">;

// In-app preview for a single data-room document. Spreadsheets render as a sheet-tabbed
// table from the exact cells, PDFs and images render inline, and Office/text render as
// Markdown. Centered modal with an emil-correct enter/exit (scale + opacity, strong
// ease-out, animated close), Escape + backdrop close, and body scroll lock.
export function DocumentPreview({
  doc,
  open,
  onClose,
}: {
  doc: PreviewDoc | null;
  open: boolean;
  onClose: () => void;
}) {
  // The doc currently on screen (retained through the exit animation after `doc` clears).
  const [active, setActive] = useState<PreviewDoc | null>(null);
  const [shown, setShown] = useState(false);
  const [data, setData] = useState<DocumentPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Markdown and sheet-table previews scroll; opened from the Flow drawer they could not.
  useScrollLockEscape(rootRef);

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

  // Lazily fetch the signed URL + any parsed markdown/structured when the modal opens.
  // Images and PDFs render straight from the URL, so we fetch even before parsing finishes.
  useEffect(() => {
    if (!open || !doc) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    setData(null);
    getClarityDocumentPreview(doc.id, doc.source).then((res) => {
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

  const filename = active.filename ?? "Document";
  // Prefer the stored copy (uploads + hosted-file links); fall back to the source URL
  // for web-page links, which keep no stored file.
  const openOriginal = () => {
    const target = data?.url ?? data?.sourceUrl;
    if (target) window.open(target, "_blank", "noopener,noreferrer");
  };

  if (typeof document === "undefined") return null;

  // Portalled to <body> with pointer-events re-enabled and pointerdown stopped in capture.
  // Opened from the Flow drawer, whose vaul Drawer.Root is modal, Radix sets
  // `pointer-events: none` on <body> and aria-hides the app root; rendered in place this
  // inherits both, so every control here goes click-dead and the click lands on the page
  // behind, dismissing the drawer instead. Harmless on the Clarity data room, which has
  // no such ancestor.
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${filename}`}
      onClick={onClose}
      onPointerDownCapture={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3 transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity sm:p-6 ${
        shown ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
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
            <span className="truncate text-sm text-black/80" style={monoFont}>
              {filename}
            </span>
            <span
              className="hidden shrink-0 rounded border border-dashed border-black/20 px-1.5 py-0.5 text-[10px] text-black/45 uppercase tracking-[0.15em] sm:inline"
              style={monoFont}
            >
              {DOC_TYPE_LABELS[active.docType]}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {data?.url || data?.sourceUrl ? (
              <button
                type="button"
                onClick={openOriginal}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
              >
                <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                <span className="hidden sm:inline">Open original</span>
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
          <PreviewBody
            doc={active}
            data={data}
            loading={loading}
            failed={failed}
            filename={filename}
            onOpenOriginal={openOriginal}
          />
        </div>
      </div>
    </div>,
    document.body,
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
  doc,
  data,
  loading,
  failed,
  filename,
  onOpenOriginal,
}: {
  doc: PreviewDoc;
  data: DocumentPreviewData | null;
  loading: boolean;
  failed: boolean;
  filename: string;
  onOpenOriginal: () => void;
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
        <p className="max-w-sm text-sm text-black/55">
          This preview could not load. Try the original.
        </p>
        <OpenOriginalButton onClick={onOpenOriginal} disabled={!(data?.url || data?.sourceUrl)} />
      </Centered>
    );
  }

  if (data.structured?.sheets.length) {
    return (
      <div className="flex flex-col px-4 py-4 sm:px-5">
        <SheetTable structured={data.structured} />
      </div>
    );
  }
  if (isPdf(data.contentType, filename) && data.url) {
    return <iframe src={data.url} title={filename} className="h-[80dvh] w-full border-0" />;
  }
  if (isWebImage(data.contentType, filename) && data.url) {
    return (
      <div className="flex max-h-[80dvh] items-center justify-center overflow-auto p-4">
        {/* biome-ignore lint/performance/noImgElement: previewing an arbitrary user-uploaded signed URL */}
        <img src={data.url} alt={filename} className="max-h-[76dvh] max-w-full object-contain" />
      </div>
    );
  }
  if (data.markdown?.trim()) {
    return (
      <div className="max-h-[80dvh] overflow-y-auto px-5 py-5 sm:px-8">
        <div className="mx-auto max-w-3xl">
          <Markdown>{data.markdown}</Markdown>
        </div>
      </div>
    );
  }
  // Markdown not ready yet (an Office/text doc still parsing).
  if (doc.parseStatus === "parsing" || doc.parseStatus === "queued") {
    return (
      <Centered>
        <Loader2
          size={22}
          strokeWidth={1.5}
          className="animate-spin text-black/40"
          aria-hidden="true"
        />
        <p className="text-sm text-black/55">
          Still reading this document. The preview opens once it is ready.
        </p>
      </Centered>
    );
  }
  return (
    <Centered>
      <FileText size={26} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />
      <p className="max-w-sm text-sm text-black/55">
        No in-app preview for this format yet. Open the original to view it.
      </p>
      <OpenOriginalButton onClick={onOpenOriginal} disabled={!data?.url} />
    </Centered>
  );
}

function OpenOriginalButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-40"
    >
      <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
      Open original
    </button>
  );
}
