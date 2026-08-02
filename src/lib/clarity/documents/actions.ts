"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getActiveContext } from "@/lib/funds/context";
import { getParseMarkdown, getParseStatus, startParseJob } from "@/lib/inbound/llamaparse";
import { getPageContents } from "@/lib/inbound/search";
import { assertSafeUrl, safeFetch } from "@/lib/inbound/ssrf";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  DOC_TYPES,
  type DocType,
  detectDocType,
  detectStrategy,
  normalizeDocType,
  parseInstructionFor,
} from "./doc-types";
import { enrichClarityDocument, rebuildCompanyWiki } from "./enrich";
import { parseTabularInE2B, type TabularStructured } from "./tabular";

const BUCKET = "clarity-documents";

// Read directly as text (no parser needed). Bumped from the old 200KB so large notes
// / CSV-as-text are not silently clipped; tabular files go to the structured path.
const TEXT_CAP = 1_000_000;

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function sanitize(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

// Owner (personal) or fund member+ may manage an investment's documents.
async function authorizeProfile(
  companyProfileId: string,
): Promise<{ ok: true; userId: string; userScope: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id")
    .eq("id", companyProfileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Investment not found." };
  let allowed = profile.user_id === user.id;
  if (!allowed && profile.fund_id) {
    const { data: m } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    allowed = m?.role === "member" || m?.role === "admin";
  }
  if (!allowed) return { ok: false, error: "You do not have permission here." };
  return {
    ok: true,
    userId: user.id,
    userScope: profile.fund_id ? `fund/${profile.fund_id}` : `user/${profile.user_id}`,
  };
}

// Upload a data-room / research document, then parse it to markdown in the
// background (LlamaParse) so the DD subagents can ground claims in it.
export async function uploadClarityDocument(
  companyProfileId: string,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const file = formData.get("file");
  const kindRaw = String(formData.get("kind") ?? "data_room");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "No file provided." };
  if (file.size > 40 * 1024 * 1024) return { ok: false, error: "File is too large (40MB max)." };

  const contentType = file.type || "application/octet-stream";
  const strategy = detectStrategy(file.name, contentType);
  if (strategy === "rejected") {
    return {
      ok: false,
      error:
        "That file type is not supported. Upload a PDF, Word doc, slide deck, spreadsheet (Excel/CSV), image, or text/markdown note.",
    };
  }

  const auth = await authorizeProfile(companyProfileId);
  if (!auth.ok) return auth;

  const svc = createServiceClient();
  const bytes = Buffer.from(await file.arrayBuffer());
  const id = crypto.randomUUID();
  const safeName = sanitize(file.name);
  const storagePath = `${auth.userScope}/${companyProfileId}/uploads/${id}-${safeName}`;

  const { error: upErr } = await svc.storage
    .from(BUCKET)
    .upload(storagePath, bytes, { contentType, upsert: true });
  if (upErr) return { ok: false, error: `Upload failed: ${upErr.message}` };

  // Plain text/markdown is usable as-is; spreadsheets get structured extraction;
  // everything else goes to LlamaParse. Detect the document's type up front so the
  // right parse instruction + the agents' comprehension guidance follow it.
  const isText = strategy === "text";
  const initialMarkdown = isText ? bytes.toString("utf8").slice(0, TEXT_CAP) : null;
  const kind = kindRaw === "research" ? "research" : kindRaw === "other" ? "other" : "data_room";
  const docType = detectDocType(file.name, contentType);

  const { data: row, error: insErr } = await svc
    .from("clarity_documents")
    .insert({
      id,
      company_profile_id: companyProfileId,
      kind,
      doc_type: docType,
      doc_type_source: "heuristic",
      filename: file.name,
      content_type: contentType,
      content_length: bytes.length,
      storage_path: storagePath,
      parse_status: isText ? "parsed" : "parsing",
      markdown: initialMarkdown,
      source: "upload",
      created_by: auth.userId,
    })
    .select("id")
    .maybeSingle();
  if (insErr || !row)
    return { ok: false, error: insErr?.message ?? "Could not save the document." };

  // Text is parsed already, so it can be enriched right away; everything else is
  // enriched at the end of background parsing (see processClarityDocument).
  if (isText) {
    after(() =>
      enrichClarityDocument(row.id).catch((e) => console.error("[clarity] enrich failed:", e)),
    );
  } else {
    after(() =>
      processClarityDocument(row.id).catch((e) => console.error("[clarity] parse failed:", e)),
    );
  }
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: { id: row.id } };
}

// A short, human-readable filename derived from a URL (page title preferred, else the
// last path segment, else the host). Keeps the original extension for binary docs.
function filenameFromUrl(u: URL, title?: string): string {
  const fromTitle = (title ?? "").trim();
  if (fromTitle) return fromTitle.slice(0, 200);
  const seg = u.pathname.split("/").filter(Boolean).pop();
  if (seg) return decodeURIComponent(seg).slice(0, 200);
  return u.hostname;
}

// Detect a binary document from its leading bytes, so an extensionless hosted file
// served as application/octet-stream (common for signed-URL downloads) is parsed as a
// document rather than mis-treated as a web page. Returns the canonical type/extension.
function sniffBinary(b: Buffer): { contentType: string; ext: string } | null {
  if (b.length < 4) return null;
  if (b.subarray(0, 5).toString("latin1") === "%PDF-")
    return { contentType: "application/pdf", ext: "pdf" };
  // Office Open XML / zip (docx, xlsx, pptx) — "PK\x03\x04". Routed to LlamaParse, which
  // handles all of them (a true spreadsheet is better served by a .xlsx URL extension).
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07))
    return {
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ext: "docx",
    };
  // Legacy OLE compound file (doc, xls, ppt) — D0 CF 11 E0.
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0)
    return { contentType: "application/msword", ext: "doc" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { contentType: "image/png", ext: "png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return { contentType: "image/jpeg", ext: "jpg" };
  return null;
}

// Add a data-room / research document by URL. Web pages are extracted to clean
// markdown (Exa/Tavily, handling JS-rendered pages); hosted files (PDF, Office,
// spreadsheets, images, text) are downloaded and routed through the SAME parse +
// enrich pipeline as an upload. SSRF-safe (assertSafeUrl + safeFetch validate every
// hop and cap time/size). Stored with source 'upload' so preview/delete behave
// identically to a file upload.
export async function addClarityDocumentFromUrl(
  companyProfileId: string,
  rawUrl: string,
  kindRaw: string,
): Promise<ActionResult<{ id: string }>> {
  const input = (rawUrl ?? "").trim();
  if (!input) return { ok: false, error: "Enter a URL." };

  // Validate scheme + resolved IPs up front (clear message before any fetch; safeFetch
  // re-validates every hop too).
  try {
    await assertSafeUrl(input);
  } catch {
    return { ok: false, error: "That URL is invalid or points to a blocked address." };
  }

  const auth = await authorizeProfile(companyProfileId);
  if (!auth.ok) return auth;

  // Fetch with the SSRF guard (re-validates each redirect, caps time + size).
  let fetched: Awaited<ReturnType<typeof safeFetch>>;
  try {
    fetched = await safeFetch(input, {
      maxBytes: 40 * 1024 * 1024,
      timeoutMs: 20_000,
      maxRedirects: 5,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/exceeds/.test(msg))
      return { ok: false, error: "That URL's content is too large (40MB max)." };
    if (/timeout|aborted/i.test(msg)) return { ok: false, error: "That URL timed out. Try again." };
    return { ok: false, error: "Could not fetch that URL." };
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    return { ok: false, error: `That URL returned HTTP ${fetched.status}.` };
  }

  const finalUrl = new URL(fetched.url);
  const ct = (fetched.contentType || "").split(";")[0].trim().toLowerCase();
  const lastSeg = finalUrl.pathname.split("/").filter(Boolean).pop() ?? "";
  const hasFileExt = /\.[a-z0-9]{2,5}$/i.test(lastSeg);
  // Magic-byte sniff first: a binary doc (even extensionless / octet-stream) must take
  // the file path, never the web-page path (which would extract garbage).
  const sniff = sniffBinary(fetched.body);
  // Otherwise treat as a web page when the server says HTML, or when there is no file
  // extension and no (or a generic) content type to indicate a downloadable document.
  const isWebPage =
    !sniff &&
    (ct.includes("text/html") ||
      ct.includes("application/xhtml") ||
      (!hasFileExt && (!ct || ct === "application/octet-stream")));

  const kind = kindRaw === "research" ? "research" : kindRaw === "other" ? "other" : "data_room";
  const svc = createServiceClient();
  const id = crypto.randomUUID();

  // ---- Web page: extract readable markdown, store it directly (no LlamaParse). ----
  if (isWebPage) {
    const [page] = await getPageContents([fetched.url]);
    const markdown = (page?.text ?? "").trim().slice(0, TEXT_CAP);
    if (!markdown) {
      return { ok: false, error: "Could not extract readable content from that page." };
    }
    const filename = filenameFromUrl(finalUrl, page?.title);
    const { data: row, error: insErr } = await svc
      .from("clarity_documents")
      .insert({
        id,
        company_profile_id: companyProfileId,
        kind,
        doc_type: "other",
        doc_type_source: "heuristic",
        filename,
        content_type: "text/markdown",
        content_length: Buffer.byteLength(markdown, "utf8"),
        storage_path: null,
        parse_status: "parsed",
        markdown,
        source: "upload",
        source_url: input,
        created_by: auth.userId,
      })
      .select("id")
      .maybeSingle();
    if (insErr || !row) {
      if (insErr?.code === "23505")
        return { ok: false, error: "That link is already in this investment's data room." };
      return { ok: false, error: insErr?.message ?? "Could not save the page." };
    }
    after(() =>
      enrichClarityDocument(row.id).catch((e) => console.error("[clarity] enrich failed:", e)),
    );
    revalidatePath(`/clarity/${companyProfileId}`);
    return { ok: true, data: { id: row.id } };
  }

  // ---- Hosted file: reuse the already-downloaded bytes through the upload pipeline. ----
  // For an extensionless binary, adopt the sniffed extension + type so the strategy
  // detector and LlamaParse/E2B receive an accurate, parseable filename.
  let filename = filenameFromUrl(finalUrl) || "document";
  let contentType = ct || "application/octet-stream";
  if (sniff && !/\.[a-z0-9]{2,5}$/i.test(filename)) {
    filename = `${filename}.${sniff.ext}`;
    contentType = sniff.contentType;
  } else if (sniff && (!ct || ct === "application/octet-stream")) {
    contentType = sniff.contentType;
  }
  const strategy = detectStrategy(filename, contentType);
  if (strategy === "rejected") {
    return { ok: false, error: "That URL points to an unsupported file type." };
  }
  const bytes = fetched.body;
  if (bytes.length === 0) return { ok: false, error: "That URL returned an empty file." };

  const safeName = sanitize(filename);
  const storagePath = `${auth.userScope}/${companyProfileId}/urls/${id}-${safeName}`;
  const { error: upErr } = await svc.storage
    .from(BUCKET)
    .upload(storagePath, bytes, { contentType, upsert: true });
  if (upErr) return { ok: false, error: `Upload failed: ${upErr.message}` };

  const isText = strategy === "text";
  const initialMarkdown = isText ? bytes.toString("utf8").slice(0, TEXT_CAP) : null;
  const docType = detectDocType(filename, contentType);
  const { data: row, error: insErr } = await svc
    .from("clarity_documents")
    .insert({
      id,
      company_profile_id: companyProfileId,
      kind,
      doc_type: docType,
      doc_type_source: "heuristic",
      filename,
      content_type: contentType,
      content_length: bytes.length,
      storage_path: storagePath,
      parse_status: isText ? "parsed" : "parsing",
      markdown: initialMarkdown,
      source: "upload",
      source_url: input,
      created_by: auth.userId,
    })
    .select("id")
    .maybeSingle();
  if (insErr || !row) {
    if (insErr?.code === "23505")
      return { ok: false, error: "That link is already in this investment's data room." };
    return { ok: false, error: insErr?.message ?? "Could not save the document." };
  }

  if (isText) {
    after(() =>
      enrichClarityDocument(row.id).catch((e) => console.error("[clarity] enrich failed:", e)),
    );
  } else {
    after(() =>
      processClarityDocument(row.id).catch((e) => console.error("[clarity] parse failed:", e)),
    );
  }
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: { id: row.id } };
}

// Background processing: download from storage and parse to markdown. Spreadsheets go
// through deterministic E2B/pandas extraction (exact cells + structured JSON); all
// other rich files go through LlamaParse with a document-type-aware instruction.
export async function processClarityDocument(documentId: string): Promise<void> {
  const svc = createServiceClient();

  // Mark the parse DEFINITIVELY failed (terminal: LlamaParse error, timeout, or an
  // unexpected exception). Best-effort + never throws; logs if even this write fails.
  const markFailed = async (reason: string) => {
    const { error } = await svc
      .from("clarity_documents")
      .update({ parse_status: "failed", error: reason })
      .eq("id", documentId);
    if (error) console.error("[clarity] could not mark parse failed:", documentId, error.message);
  };

  // Save the parsed result. Returns true on success. On a (transient) write failure it
  // logs and returns false WITHOUT marking failed: the row stays 'parsing', so the cron
  // stuck-parse sweep (claimStuckParseDocs) re-kicks it rather than losing the document
  // or falsely reporting it parsed. Enrichment is scheduled only when the save lands.
  const saveParsed = async (fields: { markdown: string; structured?: Json }): Promise<boolean> => {
    const { error } = await svc
      .from("clarity_documents")
      .update({ parse_status: "parsed", ...fields })
      .eq("id", documentId);
    if (error) {
      console.error(
        "[clarity] parse save failed (will retry via sweep):",
        documentId,
        error.message,
      );
      return false;
    }
    return true;
  };
  // after() throws outside a request scope (a script, a plain node context). This runs
  // inside the try below, where that throw would land in the catch and markFailed would
  // overwrite the parse_status:'parsed' just written — a successful parse recorded as a
  // failure. Guarded, so a non-request caller enriches inline instead.
  const scheduleEnrich = () => {
    const enrich = () =>
      enrichClarityDocument(documentId).catch((e) => console.error("[clarity] enrich failed:", e));
    try {
      after(enrich);
    } catch {
      void enrich();
    }
  };

  const { data: doc } = await svc
    .from("clarity_documents")
    .select("id, filename, content_type, storage_path, doc_type, bucket")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc?.storage_path) return;
  try {
    // doc.bucket, not BUCKET: a promoted email attachment's bytes live in the inbound
    // bucket. Reading the wrong one would 404 and mark a perfectly good file failed.
    const { data: blob, error } = await svc.storage.from(doc.bucket).download(doc.storage_path);
    if (error || !blob) throw new Error("Could not download the uploaded file.");
    const bytes = Buffer.from(await blob.arrayBuffer());
    const strategy = detectStrategy(doc.filename ?? "", doc.content_type);

    if (strategy === "tabular") {
      const { markdown, structured } = await parseTabularInE2B(bytes, doc.filename ?? "sheet.csv");
      if (await saveParsed({ markdown, structured: structured as unknown as Json }))
        scheduleEnrich();
      return;
    }

    const jobId = await startParseJob(
      bytes,
      doc.filename ?? "document",
      doc.content_type ?? "application/pdf",
      parseInstructionFor(normalizeDocType(doc.doc_type)),
    );
    for (let i = 0; i < 60; i++) {
      const status = await getParseStatus(jobId);
      if (status === "SUCCESS") {
        const md = await getParseMarkdown(jobId);
        if (await saveParsed({ markdown: md })) scheduleEnrich();
        return;
      }
      if (status === "ERROR" || status === "CANCELED") {
        await markFailed(`LlamaParse ${status}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 3_000));
    }
    await markFailed("Parsing timed out.");
  } catch (e) {
    await markFailed(e instanceof Error ? e.message : String(e));
  }
}

// Override a document's auto-detected type (the user knows best). Updates the type
// only; it re-aims the agents' comprehension guidance without re-parsing the file.
export async function setClarityDocumentType(
  companyProfileId: string,
  documentId: string,
  docType: DocType,
): Promise<ActionResult> {
  if (!(DOC_TYPES as readonly string[]).includes(docType)) {
    return { ok: false, error: "Unknown document type." };
  }
  const auth = await authorizeProfile(companyProfileId);
  if (!auth.ok) return auth;
  const svc = createServiceClient();
  // Pin the type so the AI enrichment never reclassifies it (the user knows best).
  const { error } = await svc
    .from("clarity_documents")
    .update({ doc_type: docType, doc_type_source: "user" })
    .eq("id", documentId)
    .eq("company_profile_id", companyProfileId);
  if (error) return { ok: false, error: error.message };
  // The data-room index changed, so recompile the company wiki. Mark it refreshing
  // now (no-op if none exists yet) so this request's refresh shows the Wiki updating.
  await svc
    .from("clarity_company_wiki")
    .update({ status: "building" })
    .eq("company_profile_id", companyProfileId);
  after(() =>
    rebuildCompanyWiki(companyProfileId).catch((e) =>
      console.error("[clarity] wiki rebuild failed:", e),
    ),
  );
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: undefined };
}

// Short-lived signed URL to view/download an uploaded document.
export async function getClarityDocumentUrl(documentId: string): Promise<ActionResult<string>> {
  const supabase = await createClient();
  const { data: doc, error } = await supabase
    .from("clarity_documents")
    .select("storage_path, bucket")
    .eq("id", documentId)
    .maybeSingle();
  if (error || !doc?.storage_path) return { ok: false, error: "Document not found." };
  const svc = createServiceClient();
  const { data: signed, error: sErr } = await svc.storage
    .from(doc.bucket)
    .createSignedUrl(doc.storage_path, 300);
  if (sErr || !signed) return { ok: false, error: "Could not create a link." };
  return { ok: true, data: signed.signedUrl };
}

// Everything an in-app preview modal needs for one document, fetched lazily when the
// modal opens (markdown / structured are large, so they are not in the list query).
// `markdown` is omitted when `structured` is present (spreadsheets render the cells).
export interface DocumentPreviewData {
  filename: string | null;
  contentType: string | null;
  docType: DocType;
  /** Signed URL to the stored file (uploads + hosted-file links); null for web pages. */
  url: string | null;
  /** Original external URL for entries added by URL (links); null for uploads/deck. */
  sourceUrl: string | null;
  markdown: string | null;
  structured: TabularStructured | null;
}

function asStructured(value: unknown): TabularStructured | null {
  return value && typeof value === "object" && "sheets" in value
    ? (value as TabularStructured)
    : null;
}

export async function getClarityDocumentPreview(
  documentId: string,
  source: "upload" | "deck",
): Promise<ActionResult<DocumentPreviewData>> {
  const supabase = await createClient();
  const svc = createServiceClient();

  if (source === "deck") {
    // Scoped to the active workspace, not RLS alone: the Flow drawer now opens this by
    // attachment id, and RLS would happily render a deal from another fund the caller
    // belongs to inside this fund's chrome. Matches getAttachmentUrl.
    const { context } = await getActiveContext();
    const { data: att, error } = await supabase
      .from("inbound_attachments")
      .select("filename, content_type, markdown, storage_path, inbound_messages!inner(fund_id)")
      .eq("id", documentId)
      .maybeSingle();
    if (error || !att) return { ok: false, error: "Attachment not found." };
    const ownerFund = (att.inbound_messages as unknown as { fund_id: string | null } | null)
      ?.fund_id;
    const inScope = context.kind === "fund" ? ownerFund === context.fund.id : ownerFund == null;
    if (!inScope) return { ok: false, error: "Attachment not found." };
    let url: string | null = null;
    if (att.storage_path) {
      const { data: signed } = await svc.storage
        .from("inbound-attachments")
        .createSignedUrl(att.storage_path, 300);
      url = signed?.signedUrl ?? null;
    }
    return {
      ok: true,
      data: {
        filename: att.filename,
        contentType: att.content_type,
        docType: "pitch_deck",
        url,
        sourceUrl: null,
        markdown: att.markdown ?? null,
        structured: null,
      },
    };
  }

  const { data: doc, error } = await supabase
    .from("clarity_documents")
    .select(
      "filename, content_type, doc_type, markdown, structured, storage_path, source_url, bucket",
    )
    .eq("id", documentId)
    .maybeSingle();
  if (error || !doc) return { ok: false, error: "Document not found." };
  let url: string | null = null;
  if (doc.storage_path) {
    const { data: signed } = await svc.storage
      .from(doc.bucket)
      .createSignedUrl(doc.storage_path, 300);
    url = signed?.signedUrl ?? null;
  }
  const structured = asStructured(doc.structured);
  return {
    ok: true,
    data: {
      filename: doc.filename,
      contentType: doc.content_type,
      docType: normalizeDocType(doc.doc_type),
      url,
      sourceUrl: doc.source_url,
      // Spreadsheets render from `structured`; skip the large markdown payload.
      markdown: structured ? null : (doc.markdown ?? null),
      structured,
    },
  };
}

export async function deleteClarityDocument(
  companyProfileId: string,
  documentId: string,
): Promise<ActionResult> {
  const auth = await authorizeProfile(companyProfileId);
  if (!auth.ok) return auth;
  const svc = createServiceClient();
  const { data: doc } = await svc
    .from("clarity_documents")
    .select("storage_path, bucket")
    .eq("id", documentId)
    .eq("company_profile_id", companyProfileId)
    .maybeSingle();
  // Only remove bytes we own. A promoted email attachment is a POINTER at the inbound
  // bucket, so deleting the data-room row must never destroy the email's copy — the
  // reviewer would lose the original from Flow too.
  if (doc?.storage_path && doc.bucket === BUCKET) {
    await svc.storage.from(BUCKET).remove([doc.storage_path]);
  }
  await svc.from("clarity_documents").delete().eq("id", documentId);
  // The data-room index changed, so recompile the company wiki. Mark it refreshing
  // now (no-op if none exists yet) so this request's refresh shows the Wiki updating.
  await svc
    .from("clarity_company_wiki")
    .update({ status: "building" })
    .eq("company_profile_id", companyProfileId);
  after(() =>
    rebuildCompanyWiki(companyProfileId).catch((e) =>
      console.error("[clarity] wiki rebuild failed:", e),
    ),
  );
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: undefined };
}
