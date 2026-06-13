"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/clarity/investment/markdown";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import type { PackView } from "@/lib/quarter/queries";
import { saveLetterEdit } from "@/lib/quarter/register-actions";

type Letter = NonNullable<PackView["letter"]>;

export function LetterEditor({ runId, letter }: { runId: string; letter: Letter }) {
  const router = useRouter();
  const current = letter.edited ?? letter.markdown;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(current);
  const [pending, setPending] = useState(false);

  const caption = letter.usedTemplate
    ? "Drafted from the template. Every number ties to your tables."
    : "Drafted in your firm voice. Every number is locked to the pack; the words are yours.";

  function startEditing() {
    setDraft(letter.edited ?? letter.markdown);
    setEditing(true);
  }

  async function save() {
    if (pending) return;
    if (draft.includes("—")) {
      toast.error("Please remove the long dash before saving.");
      return;
    }
    setPending(true);
    try {
      const result = await saveLetterEdit(runId, draft);
      if (result.ok) {
        toast("Saved.");
        setEditing(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="border border-dashed border-black/25">
      <header className="flex items-center justify-between border-b border-dashed border-black/15 px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          The letter
        </span>
        {!editing ? (
          <button
            type="button"
            onClick={startEditing}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
            Edit
          </button>
        ) : null}
      </header>

      {editing ? (
        <div className="px-5 py-4">
          <Textarea
            label="Letter (Markdown)"
            rows={18}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="font-normal"
            style={monoFont}
          />
          <div className="mt-3 flex items-center justify-end gap-1.5">
            <button
              type="button"
              disabled={pending}
              onClick={() => setEditing(false)}
              className="inline-flex h-9 items-center rounded-md px-3 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="inline-flex h-9 items-center rounded-md bg-black px-4 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {pending ? "Saving" : "Save"}
            </button>
          </div>
        </div>
      ) : (
        <div className="px-5 py-4">
          <Markdown>{current}</Markdown>
          <p
            className="mt-4 border-t border-dashed border-black/10 pt-3 text-[10px] text-black/45"
            style={monoFont}
          >
            {caption}
          </p>
        </div>
      )}
    </section>
  );
}
