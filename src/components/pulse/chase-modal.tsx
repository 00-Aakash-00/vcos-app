"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { draftChase } from "@/lib/pulse/actions";
import type { ChaseDraftView } from "@/lib/pulse/queries";

// Copy-only nudge drafting. Pulse writes the words; sending stays with you.
export function ChaseModal({
  companyId,
  chase,
  open,
  onClose,
}: {
  companyId: string;
  chase: ChaseDraftView | null;
  open: boolean;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState(chase?.subject ?? "");
  const [body, setBody] = useState(chase?.body ?? "");
  const [hasDraft, setHasDraft] = useState(Boolean(chase));
  const [drafting, setDrafting] = useState(false);
  const attempted = useRef(false);

  const runDraft = useCallback(async () => {
    setDrafting(true);
    try {
      const res = await draftChase(companyId);
      if (res.ok) {
        setSubject(res.data.subject);
        setBody(res.data.body);
        setHasDraft(true);
      } else toast.error(res.error);
    } finally {
      setDrafting(false);
    }
  }, [companyId]);

  // First open with no stored draft: write one. Attempted once, never looped.
  useEffect(() => {
    if (!open || hasDraft || attempted.current) return;
    attempted.current = true;
    void runDraft();
  }, [open, hasDraft, runDraft]);

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${body}`);
      toast("Draft copied. Sending is yours.");
    } catch {
      toast.error("Could not copy. Select the text instead.");
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Draft a nudge"
      eyebrow="VCOS / PULSE"
      widthClassName="max-w-lg"
      headerAction={
        hasDraft && !drafting ? (
          <button
            type="button"
            onClick={() => void runDraft()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color] hover:text-black active:scale-[0.98]"
          >
            <RefreshCw size={12} strokeWidth={1.5} aria-hidden="true" />
            Draft again
          </button>
        ) : undefined
      }
    >
      {drafting ? (
        <p
          className="py-8 text-center text-[10px] uppercase tracking-[0.25em] text-black/45"
          style={monoFont}
        >
          Drafting
        </p>
      ) : hasDraft ? (
        <div className="flex flex-col gap-4">
          <TextField label="Subject" value={subject} readOnly />
          <Textarea label="Body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[10px] text-black/45" style={monoFont}>
              This is a draft. Pulse never sends email.
            </p>
            <Button onClick={copyDraft}>Copy draft</Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 py-4">
          <p className="text-sm text-black/55">The draft did not come together.</p>
          <button
            type="button"
            onClick={() => void runDraft()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            Try again
          </button>
        </div>
      )}
    </Modal>
  );
}
