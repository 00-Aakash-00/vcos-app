// Pulse file parsing: advance pulse_update_files queued -> parsed one stage per
// tick (the advanceInbound doctrine: never block a serverless invocation on
// minutes of work). Strategy per file: spreadsheets/CSV -> E2B openpyxl
// (exact structured cells), text -> decoded inline, rich docs -> LlamaParse.
// Cross-update dedup: a file with a fingerprint already parsed for the SAME
// company reuses that parse and is marked 'skipped'.
//
// Quota: Pulse owns PULSE_PARSE_CONCURRENCY LlamaParse slots; Flow keeps its
// own PARSE_CONCURRENCY. Separate pools — Pulse credit exhaustion can never
// block deal flow. E2B tabular parses are a different service and run inline,
// bounded per tick.

import { detectStrategy } from "@/lib/clarity/documents/doc-types";
import { parseTabularInE2B } from "@/lib/clarity/documents/tabular";
import { getParseMarkdown, getParseStatus, startParseJob } from "@/lib/inbound/llamaparse";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

// LlamaParse Starter allows 5 concurrent jobs across the account: Flow keeps 3
// (inbound/actions.ts), Pulse takes 2. Failure isolation is total.
export const PULSE_PARSE_CONCURRENCY = 2;
const TABULAR_BATCH = 2; // E2B parses per tick (sandboxes are heavy)
const QUEUE_BATCH = 10;
const MARKDOWN_CAP = 200_000;

type Db = ReturnType<typeof createServiceClient>;

export interface PulseParseResult {
  started: number;
  polled: number;
  parsed: number;
  skipped: number;
  failed: number;
}

async function markFileFailed(db: Db, id: string, message: string): Promise<void> {
  await db
    .from("pulse_update_files")
    .update({ parse_status: "failed", error: message.slice(0, 500) })
    .eq("id", id);
}

interface QueuedFile {
  id: string;
  update_id: string;
  filename: string | null;
  content_type: string | null;
  storage_path: string | null;
  bucket: string;
  content_fingerprint: string;
  parse_status: string;
  pulse_updates: { pulse_company_id: string | null } | { pulse_company_id: string | null }[] | null;
}

const companyOf = (f: QueuedFile): string | null => {
  const u = Array.isArray(f.pulse_updates) ? f.pulse_updates[0] : f.pulse_updates;
  return u?.pulse_company_id ?? null;
};

// Reuse a prior parse of the same bytes for the same company, if one exists.
async function tryReuse(db: Db, file: QueuedFile): Promise<boolean> {
  const companyId = companyOf(file);
  if (!companyId) return false;
  const { data: prior } = await db
    .from("pulse_update_files")
    .select("id, markdown, structured, pulse_updates!inner(pulse_company_id)")
    .eq("content_fingerprint", file.content_fingerprint)
    .eq("parse_status", "parsed")
    .eq("pulse_updates.pulse_company_id", companyId)
    .neq("id", file.id)
    .limit(1)
    .maybeSingle();
  if (!prior?.markdown && !prior?.structured) return false;
  await db
    .from("pulse_update_files")
    .update({ parse_status: "skipped", markdown: prior.markdown, structured: prior.structured })
    .eq("id", file.id);
  return true;
}

async function downloadBytes(db: Db, file: QueuedFile): Promise<Buffer> {
  if (!file.storage_path) throw new Error("no stored file to parse");
  const dl = await db.storage.from(file.bucket).download(file.storage_path);
  if (dl.error || !dl.data) throw dl.error ?? new Error("storage download failed");
  return Buffer.from(await dl.data.arrayBuffer());
}

// One cron tick of parse advancement.
export async function advancePulseParses(): Promise<PulseParseResult> {
  const db = createServiceClient();
  const result: PulseParseResult = { started: 0, polled: 0, parsed: 0, skipped: 0, failed: 0 };

  // Stage A — poll in-flight LlamaParse jobs.
  const { data: inflightRows } = await db
    .from("pulse_update_files")
    .select("id, parse_job_id")
    .eq("parse_status", "parsing")
    .limit(20);
  for (const f of inflightRows ?? []) {
    if (!f.parse_job_id) continue;
    try {
      const status = await getParseStatus(f.parse_job_id);
      result.polled++;
      if (status === "SUCCESS") {
        const markdown = (await getParseMarkdown(f.parse_job_id)).slice(0, MARKDOWN_CAP);
        await db
          .from("pulse_update_files")
          .update({ parse_status: "parsed", markdown })
          .eq("id", f.id);
        result.parsed++;
      } else if (status === "ERROR" || status === "CANCELED") {
        await markFileFailed(db, f.id, `LlamaParse ${status}`);
        result.failed++;
      }
    } catch (e) {
      console.error(`[pulse/parse] poll failed for ${f.id}:`, e);
    }
  }

  // Stage B — advance queued files: dedup-reuse, then dispatch by strategy.
  const { data: queued } = await db
    .from("pulse_update_files")
    .select(
      "id, update_id, filename, content_type, storage_path, bucket, content_fingerprint, parse_status, pulse_updates(pulse_company_id)",
    )
    .eq("parse_status", "queued")
    .order("created_at", { ascending: true })
    .limit(QUEUE_BATCH);

  // LlamaParse slots: only 'parsing' rows are LlamaParse jobs (tabular/text run
  // inline and never rest at that status).
  const { count: llamaInflight } = await db
    .from("pulse_update_files")
    .select("id", { count: "exact", head: true })
    .eq("parse_status", "parsing");
  let llamaSlots = Math.max(0, PULSE_PARSE_CONCURRENCY - (llamaInflight ?? 0));
  let tabularSlots = TABULAR_BATCH;

  for (const f of (queued ?? []) as QueuedFile[]) {
    try {
      if (await tryReuse(db, f)) {
        result.skipped++;
        continue;
      }
      const strategy = detectStrategy(f.filename ?? "", f.content_type);
      if (strategy === "rejected") {
        await markFileFailed(db, f.id, "unsupported file type");
        result.failed++;
        continue;
      }
      if (strategy === "tabular") {
        if (tabularSlots <= 0) continue;
        tabularSlots--;
        const bytes = await downloadBytes(db, f);
        const out = await parseTabularInE2B(bytes, f.filename ?? "sheet.xlsx");
        await db
          .from("pulse_update_files")
          .update({
            parse_status: "parsed",
            markdown: out.markdown.slice(0, MARKDOWN_CAP),
            structured: out.structured as unknown as Json,
          })
          .eq("id", f.id);
        result.parsed++;
        continue;
      }
      if (strategy === "text") {
        const bytes = await downloadBytes(db, f);
        const text = bytes.toString("utf8").slice(0, MARKDOWN_CAP);
        await db
          .from("pulse_update_files")
          .update({ parse_status: "parsed", markdown: text })
          .eq("id", f.id);
        result.parsed++;
        continue;
      }
      // rich -> LlamaParse, within Pulse's own slot budget.
      if (llamaSlots <= 0) continue;
      llamaSlots--;
      const bytes = await downloadBytes(db, f);
      const jobId = await startParseJob(
        bytes,
        f.filename ?? "document.pdf",
        f.content_type ?? "application/pdf",
      );
      await db
        .from("pulse_update_files")
        .update({ parse_job_id: jobId, parse_status: "parsing" })
        .eq("id", f.id);
      result.started++;
    } catch (e) {
      await markFileFailed(db, f.id, e instanceof Error ? e.message : String(e));
      result.failed++;
      console.error(`[pulse/parse] advance failed for ${f.id}:`, e);
    }
  }

  // Stage C — promote updates whose files are all terminal.
  const { data: parsingUpdates } = await db
    .from("pulse_updates")
    .select("id")
    .eq("status", "parsing")
    .limit(20);
  for (const u of parsingUpdates ?? []) {
    const { count: pending } = await db
      .from("pulse_update_files")
      .select("id", { count: "exact", head: true })
      .eq("update_id", u.id)
      .in("parse_status", ["queued", "parsing"]);
    if ((pending ?? 0) === 0) {
      await db.from("pulse_updates").update({ status: "parsed" }).eq("id", u.id);
    }
  }

  return result;
}
