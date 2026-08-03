"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { authorDocument, type DocKind, docTitle } from "./author";
import { renderMarkdownToDocx } from "./render";

const BUCKET = "clarity-documents";
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const KIND_TITLE: Record<string, string> = {
  memo: "Investment Memo",
  mou: "MOU",
  loi: "Letter of Intent",
  valuation_model: "Valuation Model",
  other: "Document",
};

// A human-readable download filename, e.g. "Northwind Robotics - Investment Memo v2.docx",
// so the saved file is never the opaque storage UUID. Filesystem-unsafe chars removed.
function downloadFilename(opts: {
  company: string | null;
  title: string | null;
  kind: string;
  version: number;
  format: string;
}): string {
  const ext = opts.format === "xlsx" ? "xlsx" : opts.format === "pdf" ? "pdf" : "docx";
  const base = (opts.title ?? "").trim() || KIND_TITLE[opts.kind] || "Document";
  const company = (opts.company ?? "").trim();
  const name = `${company ? `${company} - ` : ""}${base} v${opts.version}`;
  const safe = name
    .replace(/[\\/:*?"<>|\n\r\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${safe || "Document"}.${ext}`;
}

async function authorize(
  companyProfileId: string,
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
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
  return { ok: true, userId: user.id };
}

// Build the grounding context for the author: the company plus the latest DD memo.
async function docContext(companyProfileId: string): Promise<string> {
  const svc = createServiceClient();
  const { data: p } = await svc
    .from("company_profiles")
    .select(
      "company_name, elevator_pitch, website, industry, business_model, stage, location, people",
    )
    .eq("id", companyProfileId)
    .maybeSingle();
  const parts = [
    `Company: ${p?.company_name ?? "Unknown"}`,
    `One-liner: ${p?.elevator_pitch ?? "Unknown"}`,
    `Website: ${p?.website ?? "Unknown"}`,
    `Industry: ${p?.industry ?? "Unknown"}`,
    `Business model: ${p?.business_model ?? "Unknown"}`,
    `Stage: ${p?.stage ?? "Unknown"}`,
    `Location: ${p?.location ?? "Unknown"}`,
  ];

  const { data: run } = await svc
    .from("dd_runs")
    .select("report")
    .eq("company_profile_id", companyProfileId)
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const rep = run?.report as {
    recommendation?: string;
    thesis?: string;
    sections?: { heading: string; body: string }[];
    risks?: { risk: string; mitigant: string }[];
  } | null;
  if (rep) {
    parts.push(`\nDUE-DILIGENCE FINDINGS:`);
    parts.push(`Recommendation: ${rep.recommendation ?? ""}`);
    if (rep.thesis) parts.push(`Thesis: ${rep.thesis}`);
    for (const s of rep.sections ?? []) parts.push(`## ${s.heading}\n${s.body}`);
    if (rep.risks?.length)
      parts.push(
        `Risks:\n${rep.risks.map((r) => `- ${r.risk} (mitigant: ${r.mitigant})`).join("\n")}`,
      );
  }
  return parts.join("\n");
}

// Author -> render -> upload -> mark ready. Best-effort; failures mark the row failed.
async function buildDocument(opts: {
  documentId: string;
  kind: DocKind;
  context: string;
  notes: string;
  prior?: string;
  feedback?: string;
}): Promise<void> {
  const svc = createServiceClient();
  try {
    const markdown = await authorDocument(opts);
    const bytes = await renderMarkdownToDocx(markdown);
    const { data: doc } = await svc
      .from("generated_documents")
      .select("company_profile_id, version")
      .eq("id", opts.documentId)
      .maybeSingle();
    if (!doc) return;
    const { data: profile } = await svc
      .from("company_profiles")
      .select("user_id, fund_id")
      .eq("id", doc.company_profile_id)
      .maybeSingle();
    const scope = profile?.fund_id ? `fund/${profile.fund_id}` : `user/${profile?.user_id}`;
    const path = `${scope}/${doc.company_profile_id}/generated/${opts.documentId}-v${doc.version}.docx`;
    const { error: upErr } = await svc.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: DOCX_TYPE, upsert: true });
    if (upErr) throw new Error(upErr.message);
    await svc
      .from("generated_documents")
      .update({ status: "ready", content: { markdown } as Json, storage_path: path })
      .eq("id", opts.documentId);
  } catch (e) {
    await svc
      .from("generated_documents")
      .update({ status: "failed", error: e instanceof Error ? e.message : String(e) })
      .eq("id", opts.documentId);
  }
}

export async function generateDocument(
  companyProfileId: string,
  kind: DocKind,
  notes: string,
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize(companyProfileId);
  if (!auth.ok) return auth;
  const context = await docContext(companyProfileId);
  const svc = createServiceClient();
  const { data: row, error } = await svc
    .from("generated_documents")
    .insert({
      company_profile_id: companyProfileId,
      kind,
      title: docTitle(kind),
      status: "generating",
      created_by: auth.userId,
    })
    .select("id")
    .maybeSingle();
  if (error || !row) return { ok: false, error: error?.message ?? "Could not start generation." };
  after(() =>
    buildDocument({ documentId: row.id, kind, context, notes }).catch((e) =>
      console.error("[docgen] build failed:", e),
    ),
  );
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: { id: row.id } };
}

export async function iterateDocument(
  companyProfileId: string,
  documentId: string,
  feedback: string,
): Promise<ActionResult> {
  const auth = await authorize(companyProfileId);
  if (!auth.ok) return auth;
  const svc = createServiceClient();
  // Scope the service-role fetch to the authorized investment: without this, any
  // documentId would be writable cross-investment (the service client bypasses RLS).
  const { data: doc } = await svc
    .from("generated_documents")
    .select("kind, content, version")
    .eq("id", documentId)
    .eq("company_profile_id", companyProfileId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "Document not found." };
  const prior = (doc.content as { markdown?: string } | null)?.markdown ?? "";
  const context = await docContext(companyProfileId);
  await svc
    .from("generated_documents")
    .update({ status: "generating", version: (doc.version ?? 1) + 1 })
    .eq("id", documentId);
  after(() =>
    buildDocument({
      documentId,
      kind: doc.kind as DocKind,
      context,
      notes: "",
      prior,
      feedback,
    }).catch((e) => console.error("[docgen] iterate failed:", e)),
  );
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: undefined };
}

// RLS-scoped read of the company name for a friendly download filename (the doc row was
// already authorized via RLS by the caller).
async function companyNameInScope(
  supabase: Awaited<ReturnType<typeof createClient>>,
  companyProfileId: string | null,
): Promise<string | null> {
  if (!companyProfileId) return null;
  const { data } = await supabase
    .from("company_profiles")
    .select("company_name")
    .eq("id", companyProfileId)
    .maybeSingle();
  return data?.company_name ?? null;
}

export async function getGeneratedDocumentUrl(documentId: string): Promise<ActionResult<string>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: doc, error } = await supabase
    .from("generated_documents")
    .select("storage_path, title, kind, version, format, company_profile_id")
    .eq("id", documentId)
    .maybeSingle();
  if (error || !doc?.storage_path) return { ok: false, error: "Document not ready." };
  const company = await companyNameInScope(supabase, doc.company_profile_id);
  const svc = createServiceClient();
  const { data: signed, error: sErr } = await svc.storage
    .from(BUCKET)
    .createSignedUrl(doc.storage_path, 300, {
      download: downloadFilename({
        company,
        title: doc.title,
        kind: doc.kind,
        version: doc.version,
        format: doc.format,
      }),
    });
  if (sErr || !signed) return { ok: false, error: "Could not create a link." };
  return { ok: true, data: signed.signedUrl };
}

// Everything an in-app preview needs for one generated document: the authored Markdown
// (the exact source the .docx is rendered from, sanitized at render) plus a short-lived
// signed URL to the rendered file (download / open original). Fetched lazily when the
// preview opens (content is large, so it is not in the list query).
export interface GeneratedDocPreviewData {
  title: string | null;
  kind: string;
  format: "docx" | "pdf" | "xlsx";
  markdown: string | null;
  url: string | null;
}

export async function getGeneratedDocumentPreview(
  documentId: string,
): Promise<ActionResult<GeneratedDocPreviewData>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };
  // RLS scopes this read to documents the user may see; out-of-scope rows return null.
  const supabase = await createClient();
  const { data: doc, error } = await supabase
    .from("generated_documents")
    .select("title, kind, format, version, content, storage_path, company_profile_id")
    .eq("id", documentId)
    .maybeSingle();
  if (error || !doc) return { ok: false, error: "Document not found." };

  const markdown = (doc.content as { markdown?: string } | null)?.markdown ?? null;
  let url: string | null = null;
  if (doc.storage_path) {
    const company = await companyNameInScope(supabase, doc.company_profile_id);
    const svc = createServiceClient();
    const { data: signed } = await svc.storage.from(BUCKET).createSignedUrl(doc.storage_path, 300, {
      download: downloadFilename({
        company,
        title: doc.title,
        kind: doc.kind,
        version: doc.version,
        format: doc.format,
      }),
    });
    url = signed?.signedUrl ?? null;
  }
  return {
    ok: true,
    data: {
      title: doc.title,
      kind: doc.kind,
      format: (doc.format as GeneratedDocPreviewData["format"]) ?? "docx",
      markdown: markdown?.trim() ? markdown : null,
      url,
    },
  };
}
