"use client";

// Labeled document slots for fund setup. Each slot is a dashed drop zone bound
// to one document kind; files land in qc_documents via uploadFundDocuments and
// existing documents of that kind render as chips with their read status.

import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { uploadFundDocuments } from "@/lib/quarter/actions";
import type { QcDocumentRow } from "@/lib/quarter/queries";

const ACCEPT = ".pdf,.doc,.docx,.txt,.md,.rtf";

export interface DocSlotSpec {
  kind: "lpa" | "admin_statement" | "prior_letter";
  title: string;
  hint: string;
  needsPeriodEnd?: boolean;
}

// The read status of a stored document. "Reading" carries the live dot.
export function DocStatus({ status }: { status: QcDocumentRow["parseStatus"] }) {
  if (status === "parsed") {
    return (
      <span className="shrink-0 text-[10px] text-black/45" style={monoFont}>
        Read
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="shrink-0 text-[10px] text-black/45" style={monoFont}>
        Could not read
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 text-[10px] text-black/45"
      style={monoFont}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00c758]" />
      Reading
    </span>
  );
}

function Slot({
  qcFundId,
  slot,
  docs,
}: {
  qcFundId: string;
  slot: DocSlotSpec;
  docs: QcDocumentRow[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [periodEnd, setPeriodEnd] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = (files: File[]) => {
    if (files.length === 0) return;
    if (slot.needsPeriodEnd && !periodEnd) {
      toast.error("Set the statement period end first.");
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      for (const f of files) fd.append("files", f);
      const res = await uploadFundDocuments(
        qcFundId,
        slot.kind,
        fd,
        slot.needsPeriodEnd ? { periodEnd } : {},
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.data.alreadyOnFile > 0) toast("Already on file.");
      if (res.data.uploaded > 0) toast("On file. VCOS is reading it.");
      router.refresh();
    });
  };

  return (
    <section aria-label={slot.title} className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-medium text-black">{slot.title}</p>
        <p className="mt-0.5 text-xs leading-snug text-black/45">{slot.hint}</p>
      </div>

      {slot.needsPeriodEnd ? (
        <div className="max-w-xs">
          <TextField
            label="Statement period end"
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </div>
      ) : null}

      <button
        type="button"
        disabled={pending}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          submit(Array.from(e.dataTransfer.files ?? []));
        }}
        className={`flex w-full flex-col items-center gap-2 border border-dashed px-6 py-8 transition-colors disabled:cursor-wait ${
          over ? "border-black bg-black/5" : "border-black/25 hover:border-black/45"
        }`}
      >
        <FileUp aria-hidden="true" className="h-4 w-4 text-black/45" strokeWidth={1.5} />
        {pending ? (
          <span className="text-xs text-black/70" style={monoFont}>
            Storing...
          </span>
        ) : (
          <span className="text-sm text-black/70">Drop the file here, or click to choose</span>
        )}
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/35" style={monoFont}>
          PDF, Word, or text
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => {
            submit(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </button>

      {docs.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {docs.map((d) => (
            <span
              key={d.id}
              className="inline-flex max-w-full items-center gap-2 border border-dashed border-black/25 px-2.5 py-1.5"
            >
              <span className="truncate text-[11px] text-black/70" style={monoFont}>
                {d.filename ?? "Document"}
              </span>
              <DocStatus status={d.parseStatus} />
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function FundDocsIntake({
  qcFundId,
  slots,
  docs,
}: {
  qcFundId: string;
  slots: DocSlotSpec[];
  docs: QcDocumentRow[];
}) {
  return (
    <div className="flex flex-col gap-8">
      {slots.map((slot) => (
        <Slot
          key={slot.kind}
          qcFundId={qcFundId}
          slot={slot}
          docs={docs.filter((d) => d.kind === slot.kind)}
        />
      ))}
    </div>
  );
}
