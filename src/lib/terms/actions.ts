"use server";

// Terms Studio server actions. Authorization is enforced here because the terms
// tables have no client write policy (service-role writes only): a sheet is
// created in the caller's ACTIVE scope (personal, or active fund at member+),
// mirroring the api_keys insert semantics. Ingest paths:
//   paste     -> markdown stored directly, analysis kicked immediately
//   upload    -> file to the private bucket + LlamaParse job; cron completes
//   data_room -> link an existing (RLS-visible) parsed clarity document

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { getActiveContext } from "@/lib/funds/context";
import { startParseJob } from "@/lib/inbound/llamaparse";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ensureAnalysisRun, runTermsRun } from "./orchestrate";
import { getTermSheetDetail, type TermSheetDetail } from "./queries";
import { buildSimInput, isMissing } from "./sim/build";
import { buildNarratives, type NarrativeTemplates } from "./sim/narrate";
import { computeWaterfallGrid, persistSimulation } from "./sim/run";
import type { SimMissing, SimOutput } from "./sim/types";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const BUCKET = "clarity-documents";
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_PASTE_CHARS = 200_000;

const TERM_SHEET_INSTRUCTION =
  "This is a venture-capital term sheet or letter of intent (a legal financing document). " +
  "Preserve every section heading and numbered paragraph exactly. Transcribe every number, " +
  "multiple, percentage, dollar amount, date, and defined term exactly as written. Keep " +
  "tables as Markdown tables. Do not summarize, interpret, or omit any provision.";

interface Scope {
  userId: string;
  ownUserId: string | null;
  fundId: string | null;
}

// Resolve the caller + active scope; fund context requires write access (member+).
async function resolveScope(): Promise<ActionResult<Scope>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { context } = await getActiveContext();
  if (context.kind === "fund") {
    if (context.role !== "member" && context.role !== "admin") {
      return { ok: false, error: "Viewers cannot add term sheets in this fund." };
    }
    return { ok: true, data: { userId: user.id, ownUserId: null, fundId: context.fund.id } };
  }
  return { ok: true, data: { userId: user.id, ownUserId: user.id, fundId: null } };
}

function cleanTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = sanitizeModelText(cleanDashes(raw)).replace(/\s+/g, " ").trim().slice(0, 160);
  return t || null;
}

async function insertSheet(
  scope: Scope,
  fields: Record<string, unknown>,
): Promise<ActionResult<{ id: string }>> {
  const svc = createServiceClient();
  const { data, error } = await svc
    .from("term_sheets")
    .insert({
      user_id: scope.ownUserId,
      fund_id: scope.fundId,
      side: "received",
      status: "processing",
      created_by: scope.userId,
      ...fields,
    })
    .select("id")
    .maybeSingle();
  if (error || !data)
    return { ok: false, error: error?.message ?? "Could not save the term sheet." };
  return { ok: true, data: { id: data.id } };
}

async function kickAnalysis(sheetId: string): Promise<void> {
  const svc = createServiceClient();
  const runId = await ensureAnalysisRun(svc, sheetId);
  if (runId) {
    after(() => runTermsRun(runId).catch((e) => console.error("[terms] run failed:", e)));
  }
}

// ---- paste ---------------------------------------------------------------

export async function ingestPastedTermSheet(
  text: string,
  title?: string,
): Promise<ActionResult<{ id: string }>> {
  const scope = await resolveScope();
  if (!scope.ok) return scope;
  const body = (text ?? "").trim();
  if (body.length < 200) {
    return { ok: false, error: "That looks too short to be a term sheet. Paste the full text." };
  }

  const created = await insertSheet(scope.data, {
    source: "paste",
    title: cleanTitle(title),
    document_markdown: body.slice(0, MAX_PASTE_CHARS),
  });
  if (!created.ok) return created;

  await kickAnalysis(created.data.id);
  revalidatePath("/terms");
  return created;
}

// ---- upload ----------------------------------------------------------------

export async function ingestUploadedTermSheet(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const scope = await resolveScope();
  if (!scope.ok) return scope;

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "No file provided." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "File is too large (25MB max)." };

  const name = file.name || "term-sheet";
  const contentType = file.type || "application/octet-stream";
  const looksText = /\.(txt|md|markdown)$/i.test(name) || contentType.startsWith("text/");
  const looksDoc =
    /\.(pdf|docx?|pptx?|rtf)$/i.test(name) || /pdf|word|officedocument|rtf/.test(contentType);
  if (!looksText && !looksDoc) {
    return { ok: false, error: "Upload a PDF, Word document, or text file of the term sheet." };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const svc = createServiceClient();
  const id = crypto.randomUUID();
  const safeName = name.replace(/[^\w.-]+/g, "_").slice(0, 120);
  const ownerSeg = scope.data.fundId ? `fund/${scope.data.fundId}` : `user/${scope.data.userId}`;
  const storagePath = `terms/${ownerSeg}/${id}-${safeName}`;

  const { error: upErr } = await svc.storage
    .from(BUCKET)
    .upload(storagePath, bytes, { contentType, upsert: true });
  if (upErr) return { ok: false, error: `Upload failed: ${upErr.message}` };

  // Plain text is usable as-is; documents go to LlamaParse (cron completes them).
  if (looksText) {
    const created = await insertSheet(scope.data, {
      source: "upload",
      title: cleanTitle(name.replace(/\.[^.]+$/, "")),
      storage_path: storagePath,
      document_markdown: bytes.toString("utf8").slice(0, MAX_PASTE_CHARS),
    });
    if (!created.ok) return created;
    await kickAnalysis(created.data.id);
    revalidatePath("/terms");
    return created;
  }

  let parseJobId: string;
  try {
    parseJobId = await startParseJob(bytes, safeName, contentType, TERM_SHEET_INSTRUCTION);
  } catch (e) {
    return {
      ok: false,
      error: `The document could not be sent for parsing: ${e instanceof Error ? e.message : "unknown error"}`,
    };
  }

  const created = await insertSheet(scope.data, {
    source: "upload",
    title: cleanTitle(name.replace(/\.[^.]+$/, "")),
    storage_path: storagePath,
    parse_job_id: parseJobId,
  });
  if (!created.ok) return created;
  revalidatePath("/terms");
  return created;
}

// ---- data room ---------------------------------------------------------------

export async function ingestDataRoomTermSheet(
  companyProfileId: string,
  clarityDocumentId: string,
): Promise<ActionResult<{ id: string }>> {
  const scope = await resolveScope();
  if (!scope.ok) return scope;

  // RLS-scoped read: the caller must be able to SEE the document (and it must
  // belong to the named investment and be parsed).
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("clarity_documents")
    .select("id, company_profile_id, filename, markdown, parse_status")
    .eq("id", clarityDocumentId)
    .eq("company_profile_id", companyProfileId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "Document not found." };
  if (doc.parse_status !== "parsed" || !doc.markdown?.trim()) {
    return { ok: false, error: "That document has not finished parsing yet." };
  }

  const created = await insertSheet(scope.data, {
    source: "data_room",
    title: cleanTitle(doc.filename?.replace(/\.[^.]+$/, "") ?? null),
    company_profile_id: companyProfileId,
    clarity_document_id: doc.id,
  });
  if (!created.ok) return created;

  await kickAnalysis(created.data.id);
  revalidatePath("/terms");
  revalidatePath(`/clarity/${companyProfileId}`);
  return created;
}

// ---- draft a counter -----------------------------------------------------------

export interface DraftSeedsInput {
  checkSizeUsd?: number | null;
  targetOwnershipPct?: number | null;
  companyName?: string | null;
  investorName?: string | null;
  stageLabel?: string | null;
}

// Create an ISSUED sheet countering a received one, and kick the draft run.
// Values are assembled from the norms module's standard positions in code; the
// pipeline's pure-TS self_review refuses to publish anything off-market.
export async function draftCounterTermSheet(
  counterToTermSheetId: string,
  seeds: DraftSeedsInput = {},
): Promise<ActionResult<{ id: string }>> {
  const scope = await resolveScope();
  if (!scope.ok) return scope;

  // RLS-scoped read proves the source sheet is visible; carry its deal linkage.
  const supabase = await createClient();
  const { data: source } = await supabase
    .from("term_sheets")
    .select("id, title, company_profile_id, summary")
    .eq("id", counterToTermSheetId)
    .maybeSingle();
  if (!source) return { ok: false, error: "Term sheet not found." };

  const meta = ((source.summary as { meta?: Record<string, unknown> } | null)?.meta ??
    {}) as Record<string, unknown>;
  const mergedSeeds: DraftSeedsInput = {
    companyName:
      seeds.companyName ?? (typeof meta.companyName === "string" ? meta.companyName : null),
    investorName: seeds.investorName ?? null,
    stageLabel:
      seeds.stageLabel ?? (typeof meta.seriesLabel === "string" ? meta.seriesLabel : null),
    checkSizeUsd:
      seeds.checkSizeUsd ?? (typeof meta.roundSizeUsd === "number" ? meta.roundSizeUsd : null),
    targetOwnershipPct: seeds.targetOwnershipPct ?? null,
  };

  const created = await insertSheet(scope.data, {
    side: "issued",
    source: "drafted",
    status: "processing",
    counter_to_term_sheet_id: source.id,
    company_profile_id: source.company_profile_id,
    title: cleanTitle(source.title ? `Counter: ${source.title}` : "Drafted term sheet"),
  });
  if (!created.ok) return created;

  const svc = createServiceClient();
  const { data: runRow, error: runErr } = await svc
    .from("ts_runs")
    .insert({
      term_sheet_id: created.data.id,
      kind: "draft",
      status: "queued",
      config: { seeds: mergedSeeds } as unknown as Json,
      created_by: scope.data.userId,
    })
    .select("id")
    .maybeSingle();
  if (runErr || !runRow)
    return { ok: false, error: runErr?.message ?? "Could not start the draft." };

  after(() => runTermsRun(runRow.id).catch((e) => console.error("[terms] draft failed:", e)));
  revalidatePath("/terms");
  return created;
}

// ---- playbook ------------------------------------------------------------------

// Kick (or reuse) a negotiation-playbook run for an analyzed sheet.
export async function startPlaybookRun(
  termSheetId: string,
): Promise<ActionResult<{ runId: string }>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  // RLS-scoped read proves visibility.
  const { data: sheet } = await supabase
    .from("term_sheets")
    .select("id, status")
    .eq("id", termSheetId)
    .maybeSingle();
  if (!sheet) return { ok: false, error: "Term sheet not found." };
  if (sheet.status !== "ready") {
    return {
      ok: false,
      error: "Run the analysis first; the playbook argues from verified clauses.",
    };
  }

  const svc = createServiceClient();
  const { data: active } = await svc
    .from("ts_runs")
    .select("id")
    .eq("term_sheet_id", termSheetId)
    .eq("kind", "playbook")
    .in("status", ["queued", "running"])
    .maybeSingle();
  if (active) return { ok: true, data: { runId: active.id } };

  const { data: runRow, error } = await svc
    .from("ts_runs")
    .insert({ term_sheet_id: termSheetId, kind: "playbook", status: "queued", created_by: user.id })
    .select("id")
    .maybeSingle();
  if (error && error.code !== "23505") return { ok: false, error: error.message };
  if (!runRow) return { ok: false, error: "Could not start the playbook." };

  after(() => runTermsRun(runRow.id).catch((e) => console.error("[terms] playbook failed:", e)));
  revalidatePath(`/terms/${termSheetId}`);
  return { ok: true, data: { runId: runRow.id } };
}

// ---- simulator ---------------------------------------------------------------

export type SimulationResult =
  | { ok: true; data: { output: SimOutput; narratives: NarrativeTemplates } }
  | { ok: true; data: SimMissing }
  | { ok: false; error: string };

// Compute (or recompute) the waterfall grid for a sheet. Synchronous like the
// valuation action: one E2B run, persisted, returned. All authorization is the
// RLS-scoped detail read; writes go through the service client.
export async function runSimulationAction(
  termSheetId: string,
  overrides: { roundUsd?: number; postUsd?: number } = {},
): Promise<SimulationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const detail = await getTermSheetDetail(termSheetId);
  if (!detail) return { ok: false, error: "Term sheet not found." };
  if (detail.clauses.length === 0) {
    return {
      ok: false,
      error: "Run the analysis first; the simulator works from verified clauses.",
    };
  }

  const input = buildSimInput(detail, detail.clauses, overrides);
  if (isMissing(input)) return { ok: true, data: input };

  try {
    const output = await computeWaterfallGrid(input);
    const narratives = buildNarratives(output);
    await persistSimulation(
      termSheetId,
      user.id,
      output,
      narratives as unknown as Record<string, unknown>,
    );
    revalidatePath(`/terms/${termSheetId}`);
    return { ok: true, data: { output, narratives } };
  } catch (e) {
    console.error("[terms] simulation failed:", e);
    return { ok: false, error: "The economics engine could not run. Try again in a moment." };
  }
}

// Polling endpoint for the live run timeline (RLS-scoped through the SSR client).
// It carries the analyzed clauses, so an unverified caller reads nothing.
export async function getTermSheetProgressAction(id: string): Promise<TermSheetDetail | null> {
  if (await requireVerified()) return null;
  return getTermSheetDetail(id);
}

// ---- re-run ------------------------------------------------------------------

export async function rerunTermSheetAnalysis(
  termSheetId: string,
): Promise<ActionResult<{ runId: string }>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  // RLS-scoped read proves visibility; writes go through the service client.
  const supabase = await createClient();
  const { data: sheet } = await supabase
    .from("term_sheets")
    .select("id")
    .eq("id", termSheetId)
    .maybeSingle();
  if (!sheet) return { ok: false, error: "Term sheet not found." };

  const svc = createServiceClient();
  const runId = await ensureAnalysisRun(svc, termSheetId);
  if (!runId) return { ok: false, error: "Could not start the analysis." };
  after(() => runTermsRun(runId).catch((e) => console.error("[terms] run failed:", e)));
  revalidatePath("/terms");
  return { ok: true, data: { runId } };
}
