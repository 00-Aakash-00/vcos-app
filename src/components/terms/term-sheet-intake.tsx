"use client";

// Intake: a dashed drop zone (click or drop a PDF/Word/text file) and a paste
// path for raw term-sheet text. Both land on /terms/[id] where the run timeline
// takes over. No drag library: native events, damped highlight state.

import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { ingestPastedTermSheet, ingestUploadedTermSheet } from "@/lib/terms/actions";

export function TermSheetIntake() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [mode, setMode] = useState<"drop" | "paste">("drop");
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  const submitFile = (file: File) =>
    startTransition(async () => {
      const fd = new FormData();
      fd.set("file", file);
      const res = await ingestUploadedTermSheet(fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Term sheet received. Reading it now.");
      router.push(`/terms/${res.data.id}`);
    });

  const submitPaste = () =>
    startTransition(async () => {
      const res = await ingestPastedTermSheet(text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Term sheet received. Reading it now.");
      router.push(`/terms/${res.data.id}`);
    });

  return (
    <section aria-label="Add a term sheet" className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => setMode("drop")}
          className={`text-[11px] uppercase tracking-[0.25em] transition-colors ${
            mode === "drop" ? "text-black" : "text-black/40 hover:text-black/70"
          }`}
          style={monoFont}
        >
          Upload
        </button>
        <button
          type="button"
          onClick={() => setMode("paste")}
          className={`text-[11px] uppercase tracking-[0.25em] transition-colors ${
            mode === "paste" ? "text-black" : "text-black/40 hover:text-black/70"
          }`}
          style={monoFont}
        >
          Paste text
        </button>
      </div>

      {mode === "drop" ? (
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
            const file = e.dataTransfer.files?.[0];
            if (file) submitFile(file);
          }}
          className={`flex w-full flex-col items-center gap-2 border border-dashed px-6 py-10 transition-colors disabled:cursor-wait ${
            over ? "border-black bg-black/[0.03]" : "border-black/25 hover:border-black/45"
          }`}
        >
          <FileUp aria-hidden="true" className="h-4 w-4 text-black/45" strokeWidth={1.5} />
          <span className="text-black/70 text-sm">
            {pending ? "Sending the document for parsing" : "Drop a term sheet, or click to choose"}
          </span>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/35" style={monoFont}>
            PDF · Word · text
          </span>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx,.txt,.md,.rtf"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) submitFile(file);
              e.target.value = "";
            }}
          />
        </button>
      ) : (
        <div className="flex flex-col gap-3 border border-black/25 border-dashed p-4">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="Paste the full text of the term sheet here."
          />
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-black/35 tabular-nums" style={monoFont}>
              {text.trim().length.toLocaleString("en-US")} characters
            </span>
            <Button onClick={submitPaste} disabled={pending || text.trim().length < 200}>
              {pending ? "Reading" : "Analyze the sheet"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
