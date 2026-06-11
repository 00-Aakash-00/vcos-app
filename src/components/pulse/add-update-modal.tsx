"use client";

import { Paperclip } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { addPulseUpdate } from "@/lib/pulse/actions";

const ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.key,.xls,.xlsx,.csv,.tsv,.md,.txt";

export function AddUpdateModal({
  companyId,
  open,
  onClose,
}: {
  companyId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [backfill, setBackfill] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("note", note);
      for (const f of files) fd.append("files", f);
      const res = await addPulseUpdate(companyId, fd, backfill);
      if (res.ok) {
        toast("Update added. Pulse is reading it.");
        setNote("");
        setFiles([]);
        setBackfill(false);
        router.refresh();
        onClose();
      } else toast.error(res.error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add an update" eyebrow="VCOS / PULSE">
      <div className="flex flex-col gap-4">
        <Textarea
          label="Note"
          rows={5}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Paste the update or add context"
        />

        <div className="flex flex-col gap-2">
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Files
          </span>
          <label className="flex cursor-pointer flex-col items-center gap-1 border border-dashed border-black/25 px-4 py-6 text-center transition-colors hover:border-black/40">
            <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" className="text-black/40" />
            <span className="text-sm text-black/60">Choose files</span>
            <span className="text-[10px] text-black/40" style={monoFont}>
              PDF, slides, sheets, docs · up to 10 files
            </span>
            <input
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
          {files.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {files.map((f) => (
                <li key={f.name} className="text-[11px] text-black/60" style={monoFont}>
                  {f.name}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <label className="flex items-center gap-2 text-sm text-black/70">
          <input
            type="checkbox"
            checked={backfill}
            onChange={(e) => setBackfill(e.target.checked)}
            className="h-4 w-4 accent-black"
          />
          This is an older update (backfill)
        </label>

        <Button
          onClick={submit}
          loading={submitting}
          disabled={!note.trim() && files.length === 0}
          fullWidth
        >
          Add update
        </Button>
      </div>
    </Modal>
  );
}
