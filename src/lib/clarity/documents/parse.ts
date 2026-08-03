import { after } from "next/server";
import { getParseMarkdown, getParseStatus, startParseJob } from "@/lib/inbound/llamaparse";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { detectStrategy, normalizeDocType, parseInstructionFor } from "./doc-types";
import { enrichClarityDocument } from "./enrich";
import { parseTabularInE2B } from "./tabular";

// The parse worker. It lives OUTSIDE actions.ts on purpose: everything exported
// from a use-server module is a Server Action reachable by action ID, and this
// runs unauthenticated from the dd cron's stuck-parse sweep, so it could never
// carry the caller gate every real action carries. Callers are the upload / URL
// actions (via after()) and src/app/api/cron/dd/route.ts.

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
  // overwrite the parse_status:'parsed' just written: a successful parse recorded as a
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
