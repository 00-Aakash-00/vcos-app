"use client";

import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import {
  addClarityDocumentFromUrl,
  deleteClarityDocument,
  setClarityDocumentType,
  uploadClarityDocument,
} from "@/lib/clarity/documents/actions";
import { DOC_TYPE_LABELS, DOC_TYPES, type DocType } from "@/lib/clarity/documents/doc-types";
import type { ClarityDoc } from "@/lib/clarity/documents/queries";
import { DocumentPreview } from "./document-preview";

// What the file picker offers; the server also validates and rejects unsupported types.
const ACCEPT =
  ".pdf,.doc,.docx,.odt,.ppt,.pptx,.key,.odp,.xls,.xlsx,.xlsm,.csv,.tsv,.txt,.md,.markdown,.json,.png,.jpg,.jpeg,.webp,.gif,.tiff,.heic";

function formatSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusChip({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-black/45"
      style={monoFont}
    >
      {icon} {label}
    </span>
  );
}

const spinner = <Loader2 size={12} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />;

// Lifecycle of a document: parsing -> (parsed) analyzing -> ready. "Analyzing" is the
// AI reading the parsed text to classify + summarize it (feeds the company wiki).
function ParseState({ doc }: { doc: ClarityDoc }) {
  if (doc.parseStatus === "failed") {
    return (
      <StatusChip
        icon={<TriangleAlert size={12} strokeWidth={1.5} aria-hidden="true" />}
        label="Parse failed"
      />
    );
  }
  // 'skipped' is terminal, not in-flight: inbound deliberately does not parse this
  // format. Without its own case it fell into the catch-all below and spun a "Parsing"
  // spinner forever on every emailed non-deck.
  if (doc.parseStatus === "skipped") {
    return (
      <StatusChip
        icon={<FileText size={12} strokeWidth={1.5} aria-hidden="true" />}
        label="Not parsed"
      />
    );
  }
  if (doc.parseStatus !== "parsed") {
    return <StatusChip icon={spinner} label="Parsing" />;
  }
  if (doc.analysisStatus === "pending" || doc.analysisStatus === "running") {
    return <StatusChip icon={spinner} label="Analyzing" />;
  }
  return (
    <StatusChip
      icon={<CheckCircle2 size={12} strokeWidth={1.5} aria-hidden="true" />}
      label="Ready"
    />
  );
}

// The auto-detected document type, editable for uploads (the deck's type is fixed).
function DocTypeControl({ companyProfileId, doc }: { companyProfileId: string; doc: ClarityDoc }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (doc.source === "deck") {
    return (
      <span
        className="rounded border border-dashed border-black/20 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.15em] text-black/45"
        style={monoFont}
      >
        {DOC_TYPE_LABELS[doc.docType]}
      </span>
    );
  }

  return (
    <select
      aria-label="Document type"
      value={doc.docType}
      disabled={busy}
      onChange={async (e) => {
        const next = e.target.value as DocType;
        setBusy(true);
        const res = await setClarityDocumentType(companyProfileId, doc.id, next);
        setBusy(false);
        if (res.ok) router.refresh();
        else toast.error(res.error);
      }}
      className="cursor-pointer rounded border border-dashed border-black/25 bg-transparent px-1.5 py-0.5 text-[10px] uppercase tracking-[0.15em] text-black/55 transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-black/40 disabled:opacity-50"
      style={monoFont}
    >
      {DOC_TYPES.map((t) => (
        <option key={t} value={t}>
          {DOC_TYPE_LABELS[t]}
        </option>
      ))}
    </select>
  );
}

// Bare host of a link's source URL (drops the "www." prefix) for the row caption.
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function GroupHeader({ children }: { children: ReactNode }) {
  return (
    <p className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// One data-room entry. An uploaded file (FileText, opens the in-app preview) or a link
// added by URL (Link2, shows its host, and an "open source" action to the live page).
function DocRow({
  companyProfileId,
  doc,
  onPreview,
  onRemove,
}: {
  companyProfileId: string;
  doc: ClarityDoc;
  onPreview: (doc: ClarityDoc) => void;
  onRemove: (doc: ClarityDoc) => void;
}) {
  const isLink = !!doc.sourceUrl;
  const Icon = isLink ? Link2 : FileText;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-black/45" />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onPreview(doc)}
          className="block max-w-full truncate text-left text-sm text-black hover:underline"
        >
          {doc.filename ?? "Untitled"}
        </button>
        {doc.summary ? (
          <p className="mt-1 line-clamp-2 text-xs leading-snug text-black/55">{doc.summary}</p>
        ) : null}
        <div
          className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] uppercase tracking-[0.15em] text-black/40"
          style={monoFont}
        >
          <span>
            {doc.source === "deck" ? "Deck" : doc.kind === "research" ? "Research" : "Data room"}
          </span>
          {isLink && doc.sourceUrl ? (
            <>
              <span aria-hidden="true">.</span>
              <span className="max-w-[16rem] truncate normal-case tracking-normal">
                {hostOf(doc.sourceUrl)}
              </span>
            </>
          ) : null}
          {doc.contentLength ? (
            <>
              <span aria-hidden="true">.</span>
              <span className="tabular-nums">{formatSize(doc.contentLength)}</span>
            </>
          ) : null}
          <DocTypeControl companyProfileId={companyProfileId} doc={doc} />
        </div>
      </div>
      <ParseState doc={doc} />
      {isLink && doc.sourceUrl ? (
        <a
          href={doc.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/40 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
        >
          <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">Open source link in a new tab</span>
        </a>
      ) : null}
      {doc.source === "upload" ? (
        <button
          type="button"
          onClick={() => onRemove(doc)}
          aria-label="Remove document"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/40 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
        >
          <Trash2 size={15} strokeWidth={1.5} />
        </button>
      ) : null}
    </li>
  );
}

function DocList({
  companyProfileId,
  docs,
  onPreview,
  onRemove,
}: {
  companyProfileId: string;
  docs: ClarityDoc[];
  onPreview: (doc: ClarityDoc) => void;
  onRemove: (doc: ClarityDoc) => void;
}) {
  return (
    <ul className="divide-y divide-dashed divide-black/15 border border-dashed border-black/25">
      {docs.map((doc) => (
        <DocRow
          key={doc.id}
          companyProfileId={companyProfileId}
          doc={doc}
          onPreview={onPreview}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

export function DataRoomPanel({
  companyProfileId,
  documents,
}: {
  companyProfileId: string;
  documents: ClarityDoc[];
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<"data_room" | "research">("data_room");
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<ClarityDoc | null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const [urlValue, setUrlValue] = useState("");
  const [addingUrl, setAddingUrl] = useState(false);

  // Keep the list fresh while anything is still parsing OR being analyzed by the AI,
  // so the type chip + summary line appear as soon as enrichment lands.
  const anyWorking = documents.some(
    (d) =>
      d.parseStatus === "parsing" ||
      d.parseStatus === "queued" ||
      (d.parseStatus === "parsed" &&
        (d.analysisStatus === "pending" || d.analysisStatus === "running")),
  );
  useEffect(() => {
    if (!anyWorking) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [anyWorking, router]);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("kind", kind);
        const res = await uploadClarityDocument(companyProfileId, fd);
        if (!res.ok) toast.error(res.error);
      }
      toast("Uploaded");
      router.refresh();
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onAddUrl() {
    const url = urlValue.trim();
    if (!url) return;
    setAddingUrl(true);
    try {
      const res = await addClarityDocumentFromUrl(companyProfileId, url, kind);
      if (res.ok) {
        toast("Added from URL");
        setUrlValue("");
        setShowUrl(false);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setAddingUrl(false);
    }
  }

  async function remove(doc: ClarityDoc) {
    const res = await deleteClarityDocument(companyProfileId, doc.id);
    if (res.ok) {
      toast("Removed");
      router.refresh();
    } else {
      toast.error(res.error);
    }
  }

  // Links (entries added by URL) are surfaced as their own group, distinct from
  // uploaded files and the pitch deck.
  const links = documents.filter((d) => d.sourceUrl);
  const docs = documents.filter((d) => !d.sourceUrl);

  return (
    <div className="flex flex-col gap-4">
      {/* Upload control */}
      <div className="flex flex-col gap-3 border border-dashed border-black/25 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-md border border-black/15 p-0.5">
            {(["data_room", "research"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  kind === k ? "bg-black text-white" : "text-black/60 hover:text-black"
                }`}
              >
                {k === "data_room" ? "Data room" : "Research"}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-45"
          >
            {uploading ? (
              <Loader2 size={15} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload size={15} strokeWidth={1.5} aria-hidden="true" />
            )}
            {uploading ? "Uploading" : "Upload documents"}
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => setShowUrl((v) => !v)}
            aria-expanded={showUrl}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-black/15 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5 disabled:opacity-45"
          >
            <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
            Add URL
          </button>
          <span className="text-xs text-black/45">
            Upload a PDF, Word doc, slide deck, Excel or CSV (cap tables, financials), image, or
            note, or paste a link to a web page or hosted file. Each is read and typed for the
            agents.
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => onFiles(e.target.files)}
          />
        </div>

        {/* Inline URL input (a web page or a hosted file) */}
        {showUrl ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              // biome-ignore lint/a11y/noAutofocus: focuses the field the user just opened
              autoFocus
              type="url"
              inputMode="url"
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !addingUrl) {
                  e.preventDefault();
                  void onAddUrl();
                }
              }}
              placeholder="https://company.com/memo  or  https://.../financials.pdf"
              aria-label="Document URL"
              className="h-9 min-w-0 flex-1 rounded-md border border-dashed border-black/25 bg-transparent px-3 text-sm text-black placeholder:text-black/35 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-black/40"
            />
            <button
              type="button"
              disabled={addingUrl || !urlValue.trim()}
              onClick={onAddUrl}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:opacity-45"
            >
              {addingUrl ? (
                <Loader2 size={15} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
              ) : null}
              {addingUrl ? "Adding" : "Add"}
            </button>
          </div>
        ) : null}
      </div>

      {/* Document + link list */}
      {documents.length === 0 ? (
        <div className="border border-dashed border-black/25 px-5 py-10 text-center">
          <FileText
            size={28}
            strokeWidth={1.5}
            aria-hidden="true"
            className="mx-auto text-black/30"
          />
          <p className="mt-3 text-sm text-black/60">
            No documents yet. Upload the data room to get started.
          </p>
        </div>
      ) : links.length === 0 ? (
        <DocList
          companyProfileId={companyProfileId}
          docs={docs}
          onPreview={setPreview}
          onRemove={remove}
        />
      ) : (
        <div className="flex flex-col gap-5">
          {docs.length > 0 ? (
            <section>
              <GroupHeader>Documents</GroupHeader>
              <DocList
                companyProfileId={companyProfileId}
                docs={docs}
                onPreview={setPreview}
                onRemove={remove}
              />
            </section>
          ) : null}
          <section>
            <GroupHeader>Links / Sources</GroupHeader>
            <DocList
              companyProfileId={companyProfileId}
              docs={links}
              onPreview={setPreview}
              onRemove={remove}
            />
          </section>
        </div>
      )}

      <DocumentPreview doc={preview} open={!!preview} onClose={() => setPreview(null)} />
    </div>
  );
}
