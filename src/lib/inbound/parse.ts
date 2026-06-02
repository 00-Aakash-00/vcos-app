import { createServiceClient } from "@/lib/supabase/service";
import { getParseMarkdown, getParseStatus, startParseJob } from "./llamaparse";

const BUCKET = "inbound-attachments";

type Db = ReturnType<typeof createServiceClient>;

async function markFailed(db: Db, id: string, message: string): Promise<void> {
  await db
    .from("inbound_attachments")
    .update({ parse_status: "failed", error: message })
    .eq("id", id);
}

// queued -> parsing: download the stored deck and start a LlamaParse job. The
// prefer-pdf order (pdf_path then storage_path) sends a normalized PDF when we
// have one, otherwise the native file (LlamaParse handles PPTX/Keynote/DOCX).
export async function startDeckParse(attachmentId: string): Promise<void> {
  const db = createServiceClient();
  const { data: att, error } = await db
    .from("inbound_attachments")
    .select("id, storage_path, pdf_path, filename, content_type, parse_status")
    .eq("id", attachmentId)
    .single();
  if (error || !att) throw error ?? new Error(`attachment ${attachmentId} not found`);
  if (att.parse_status !== "queued") return;

  const path = att.pdf_path ?? att.storage_path;
  if (!path) {
    await markFailed(db, attachmentId, "no stored file to parse");
    return;
  }
  const dl = await db.storage.from(BUCKET).download(path);
  if (dl.error || !dl.data) throw dl.error ?? new Error("storage download failed");
  const bytes = Buffer.from(await dl.data.arrayBuffer());

  const jobId = await startParseJob(
    bytes,
    att.filename ?? "deck.pdf",
    att.content_type ?? "application/pdf",
  );
  await db
    .from("inbound_attachments")
    .update({ parse_job_id: jobId, parse_status: "parsing" })
    .eq("id", attachmentId);
}

// parsing -> parsed | failed: poll the job; on success persist the Markdown
// immediately (LlamaParse deletes results ~48h after completion).
export async function pollDeckParse(attachmentId: string): Promise<void> {
  const db = createServiceClient();
  const { data: att } = await db
    .from("inbound_attachments")
    .select("id, parse_job_id, parse_status")
    .eq("id", attachmentId)
    .single();
  if (att?.parse_status !== "parsing" || !att.parse_job_id) return;

  const status = await getParseStatus(att.parse_job_id);
  if (status === "SUCCESS") {
    const markdown = await getParseMarkdown(att.parse_job_id);
    await db
      .from("inbound_attachments")
      .update({ markdown, parse_status: "parsed" })
      .eq("id", attachmentId);
  } else if (status === "ERROR" || status === "CANCELED") {
    await markFailed(db, attachmentId, `LlamaParse job ${status}`);
  }
  // PENDING/RUNNING: leave for the next cron tick.
}
