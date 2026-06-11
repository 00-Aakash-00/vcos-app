"use client";

import { Plus, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { formatReceived } from "@/components/flow/inbound-format";
import { Modal } from "@/components/ui/modal";
import { monoFont } from "@/lib/brand-styles";
import { retryUpdateExtraction } from "@/lib/pulse/actions";
import type { UpdateView } from "@/lib/pulse/queries";

const WORKING_STATUSES = ["received", "parsing", "parsed", "extracting"];

const SOURCE_LABEL: Record<UpdateView["source"], string> = {
  email: "Email",
  forward: "Forwarded",
  upload: "Upload",
  backfill: "Backfill",
};

export function UpdatesPanel({ updates, onAdd }: { updates: UpdateView[]; onAdd: () => void }) {
  const router = useRouter();
  const [viewing, setViewing] = useState<UpdateView | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  async function onRetry(updateId: string) {
    setRetrying(updateId);
    try {
      const res = await retryUpdateExtraction(updateId);
      if (res.ok) {
        toast("Reading it again.");
        router.refresh();
      } else toast.error(res.error);
    } finally {
      setRetrying(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-black/25 px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
        >
          <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
          Add an update
        </button>
      </div>

      {updates.length === 0 ? (
        <div className="border border-dashed border-black/25 px-5 py-12 text-center">
          <p className="mx-auto max-w-md text-sm leading-snug text-black/50">
            No updates yet. Forward a founder email to your updates address or add one by hand.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {updates.map((u) => (
            <li key={u.id} className="border border-dashed border-black/25 px-4 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] text-black/45" style={monoFont}>
                    {u.senderName ?? u.senderEmail ?? "Added by hand"}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-black">
                    {u.subject ?? "Untitled update"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className="inline-flex h-4 items-center whitespace-nowrap rounded-full border border-black/25 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55"
                    style={monoFont}
                  >
                    {SOURCE_LABEL[u.source]}
                  </span>
                  <span className="text-[10px] tabular-nums text-black/40" style={monoFont}>
                    {formatReceived(u.createdAt)}
                  </span>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                {u.status === "extracted" ? (
                  <p className="text-xs text-black/55">Read.</p>
                ) : WORKING_STATUSES.includes(u.status) ? (
                  <p className="flex items-center gap-1.5 text-xs text-black/55">
                    <span
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-green"
                      aria-hidden="true"
                    />
                    Reading the update
                  </p>
                ) : u.status === "extraction_stuck" || u.status === "failed" ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {/* Raw pipeline errors stay in the database for debugging; partners get
        plain language only. */}
                    <p className="text-xs text-black/70">
                      We could not read this one automatically. The original text is still here.
                    </p>
                    <button
                      type="button"
                      disabled={retrying === u.id}
                      onClick={() => onRetry(u.id)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-black/25 px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:opacity-45"
                    >
                      <RotateCw
                        size={11}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className={retrying === u.id ? "animate-spin" : ""}
                      />
                      Try again
                    </button>
                  </div>
                ) : (
                  <span />
                )}
                {u.bodyText ? (
                  <button
                    type="button"
                    onClick={() => setViewing(u)}
                    className="inline-flex h-7 items-center rounded-md px-2 text-[11px] font-medium text-black/55 transition-[transform,color] hover:text-black active:scale-[0.98]"
                  >
                    View original
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {viewing ? (
        <Modal
          open
          onClose={() => setViewing(null)}
          title={viewing.subject ?? "Original update"}
          eyebrow="VCOS / PULSE"
          widthClassName="max-w-2xl"
        >
          <p className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-black/75">
            {viewing.bodyText}
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
