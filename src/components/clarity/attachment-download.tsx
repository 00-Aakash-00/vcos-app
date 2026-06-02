"use client";

import { Download, Eye, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { getAttachmentUrl } from "@/lib/inbound/deal-actions";
import type { InboundAttachmentRef } from "@/lib/inbound/deals";

// One attachment row: filename + kind, an optional "View" action (opens the
// document viewer), and a "Download" action that mints a short-lived signed URL
// via the server action then opens it in a new tab.
export function AttachmentRow({
  attachment,
  onView,
}: {
  attachment: InboundAttachmentRef;
  onView?: (attachment: InboundAttachmentRef) => void;
}) {
  const [pending, setPending] = useState(false);
  const filename = attachment.filename ?? "attachment";

  async function download() {
    setPending(true);
    try {
      const result = await getAttachmentUrl(attachment.id);
      if (result.ok) {
        window.open(result.data, "_blank", "noopener,noreferrer");
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Couldn't open the file. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 border border-black/15 border-dashed bg-black/[0.02] px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm text-black/80" style={monoFont}>
          {filename}
        </span>
        {attachment.kind ? (
          <span
            className="hidden shrink-0 text-[9px] uppercase tracking-[0.2em] text-black/35 sm:inline"
            style={monoFont}
          >
            {attachment.kind}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onView ? (
          <button
            type="button"
            onClick={() => onView(attachment)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            <Eye size={14} strokeWidth={1.5} aria-hidden="true" />
            View
          </button>
        ) : null}
        <button
          type="button"
          onClick={download}
          disabled={pending}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending ? (
            <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          ) : (
            <Download size={14} strokeWidth={1.5} aria-hidden="true" />
          )}
          Download
        </button>
      </div>
    </div>
  );
}
