"use client";

import { FileText, Loader2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type DragEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { addManualDeal } from "@/lib/inbound/intake-actions";

const ACCEPT = ".pdf,.pptx,.ppt,.key,.doc,.docx";

// Add a deal manually: drop a deck and/or jot notes. The action uploads + extracts
// inline (can take ~15-40s), so we hold the modal open behind a clear progress
// state, then land the new profile in Flow (source "Manually added").
export function AddDealModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [company, setCompany] = useState("");
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // At least a deck OR notes (company alone is too thin to extract from).
  const canSubmit = (file !== null || notes.trim().length > 0) && !pending;

  function reset() {
    setFile(null);
    setNotes("");
    setCompany("");
    setError(null);
    setDragging(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  function close() {
    if (pending) return;
    reset();
    onClose();
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (pending) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  }

  async function submit() {
    if (!canSubmit) return;
    setError(null);
    setPending(true);
    const formData = new FormData();
    if (file) formData.set("deck", file);
    formData.set("notes", notes.trim());
    if (company.trim()) formData.set("company", company.trim());

    try {
      const result = await addManualDeal(formData);
      if (result.ok) {
        toast("Deal added");
        reset();
        onClose();
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch {
      // A transport/infra failure rejects the action (it carries only a digest,
      // no user-facing message). Surface a generic error instead of leaving the
      // modal wedged on the "Do not close this window" state — close() is gated
      // on `pending`, so without this finally the user couldn't even dismiss it.
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title="Add a deal" eyebrow="VCOS / Flow">
      {pending ? (
        <div className="flex flex-col items-center gap-4 border border-black/20 border-dashed px-6 py-10 text-center">
          <Loader2
            size={24}
            strokeWidth={1.5}
            className="animate-spin text-black/50"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-black">
              Reading your deck and extracting details.
            </p>
            <p className="text-sm leading-snug text-black/55">This can take up to a minute.</p>
          </div>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/35" style={monoFont}>
            Do not close this window
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Deck dropzone. */}
          <div className="flex flex-col gap-2">
            <span
              className="text-[10px] uppercase tracking-[0.25em] text-black/45"
              style={monoFont}
            >
              Pitch deck
            </span>
            {file ? (
              <div className="flex items-center justify-between gap-3 border border-black/25 border-dashed bg-black/[0.02] px-3 py-3">
                <span className="flex min-w-0 items-center gap-2">
                  <FileText
                    size={16}
                    strokeWidth={1.5}
                    className="shrink-0 text-black/45"
                    aria-hidden="true"
                  />
                  <span className="truncate text-sm text-black/80" style={monoFont}>
                    {file.name}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                  aria-label="Remove file"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
                >
                  <X size={15} strokeWidth={1.5} />
                </button>
              </div>
            ) : (
              // biome-ignore lint/a11y/noStaticElementInteractions: drag target wraps a real <label>+<input> that handles keyboard/click
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`border border-dashed transition-colors ${
                  dragging ? "border-black/45 bg-black/[0.03]" : "border-black/25 bg-transparent"
                }`}
              >
                <label
                  htmlFor={inputId}
                  className="flex cursor-pointer flex-col items-center gap-2 px-4 py-8 text-center"
                >
                  <Upload
                    size={20}
                    strokeWidth={1.5}
                    className="text-black/40"
                    aria-hidden="true"
                  />
                  <span className="text-sm text-black/70">
                    Drop a deck here, or{" "}
                    <span className="font-medium text-black underline underline-offset-2">
                      browse
                    </span>
                  </span>
                  <span
                    className="text-[10px] uppercase tracking-[0.2em] text-black/35"
                    style={monoFont}
                  >
                    PDF · PPTX · PPT · KEY · DOC
                  </span>
                </label>
                <input
                  ref={fileRef}
                  id={inputId}
                  type="file"
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
            )}
          </div>

          <Textarea
            label="Notes"
            hint="Anything you know about this company. Combined with the deck."
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <TextField
            label="Company name"
            hint="Optional."
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            maxLength={120}
          />

          {error ? <FormError>{error}</FormError> : null}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="button" onClick={submit} disabled={!canSubmit}>
              Add deal
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
