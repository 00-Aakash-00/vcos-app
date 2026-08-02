"use client";

import { Download, FileText, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { isPdfAttachment } from "@/components/flow/inbound-format";
import { monoFont } from "@/lib/brand-styles";
import { getAttachmentUrl } from "@/lib/inbound/deal-actions";
import type { InboundAttachmentRef } from "@/lib/inbound/deals";

interface DocumentViewerProps {
  attachment: InboundAttachmentRef | null;
  open: boolean;
  onClose: () => void;
}

// Full-screen document preview. PDFs render inline in an iframe (browsers handle
// them natively); other formats fall back to a download panel. Centered modal
// (Emil: modals scale from center), Escape + backdrop close, motion-safe entrance.
export function DocumentViewer({ attachment, open, onClose }: DocumentViewerProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // Drives the enter/exit transition: false on first paint, true after mount.
  const [shown, setShown] = useState(false);

  const isPdf = attachment ? isPdfAttachment(attachment) : false;
  const filename = attachment?.filename ?? "attachment";

  // Mint a signed URL when opened; reset when closed.
  useEffect(() => {
    if (!open || !attachment) {
      setUrl(null);
      setFailed(false);
      return;
    }
    let active = true;
    setLoading(true);
    setFailed(false);
    getAttachmentUrl(attachment.id).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok) setUrl(result.data);
      else {
        setFailed(true);
        toast.error(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [open, attachment]);

  // Escape to close + lock body scroll while open. Trigger the enter transition.
  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    const frame = requestAnimationFrame(() => setShown(true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  async function download() {
    if (!attachment) return;
    const result = url ? { ok: true as const, data: url } : await getAttachmentUrl(attachment.id);
    if (result.ok) window.open(result.data, "_blank", "noopener,noreferrer");
    else toast.error(result.error);
  }

  if (!open || !attachment || typeof document === "undefined") return null;

  // Portalled to <body>, pointer-events re-enabled, and pointerdown stopped in
  // capture. Its only caller is the Flow drawer, whose vaul Drawer.Root defaults to
  // modal=true: Radix then sets `pointer-events: none` on <body> and aria-hides the
  // app root. Rendered in place this viewer inherited both, so every control in it
  // was click-dead and invisible to screen readers, and a click meant for it landed
  // on the page behind and dismissed the drawer instead.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${filename}`}
      onClick={onClose}
      onPointerDownCapture={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 transition-opacity duration-200 ease-out motion-reduce:transition-none sm:p-6 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: stops backdrop close from firing on inner clicks; the modal itself is not interactive */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex h-full w-full max-w-5xl flex-col border border-dashed border-black/25 bg-background transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${
          shown ? "scale-100 opacity-100" : "scale-[0.98] opacity-0"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-dashed border-black/25 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileText
              size={15}
              strokeWidth={1.5}
              aria-hidden="true"
              className="shrink-0 text-black/45"
            />
            <span className="truncate text-sm text-black/80" style={monoFont}>
              {filename}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={download}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
            >
              <Download size={14} strokeWidth={1.5} aria-hidden="true" />
              Download
            </button>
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

        <div className="relative min-h-0 flex-1 bg-black/[0.02]">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2
                size={20}
                strokeWidth={1.5}
                className="animate-spin text-black/40"
                aria-hidden="true"
              />
            </div>
          ) : failed ? (
            <FallbackPanel
              message="This preview couldn't load. Try downloading the file instead."
              onDownload={download}
            />
          ) : isPdf && url ? (
            <iframe src={url} title={filename} className="h-full w-full border-0" />
          ) : (
            <FallbackPanel
              message="Inline preview isn't available for this format yet. Download to open it."
              onDownload={download}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function FallbackPanel({ message, onDownload }: { message: string; onDownload: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <FileText size={28} strokeWidth={1.5} aria-hidden="true" className="text-black/30" />
      <p className="max-w-sm text-sm leading-snug text-black/60">{message}</p>
      <button
        type="button"
        onClick={onDownload}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
      >
        <Download size={16} strokeWidth={1.5} aria-hidden="true" />
        Download file
      </button>
    </div>
  );
}
