import { createServiceClient } from "@/lib/supabase/service";
import { detectDocType, detectStrategy } from "./doc-types";

// Promote a deal's email attachments into its Clarity data room.
//
// The deck a founder emails is the richest artifact a seed deal has, and until this
// existed it never reached the wiki: rebuildCompanyWiki compiles from clarity_documents
// summaries and read only FILENAMES off the email. A deal whose sole artifact was an
// emailed deck also had no enriched clarity_documents row at all, so sweepStaleWikis
// never saw it and never built it a wiki.
//
// This inserts a POINTER row per attachment (bucket 'inbound-attachments', the bytes
// stay where inbound put them) and then gets out of the way: the existing pipeline
// picks the rows up, enriches them, and rebuilds the wiki. No new machinery.
//
// Modelled on ingestCompanySite: pre-read for idempotency, insert, swallow 23505, never
// throw (callers run it from after() hooks and cron).

// Signature-logo threshold. Inline images under this are decoration, not documents,
// and promoting them would put "logo.png" in the data room and burn a parse job.
const MIN_IMAGE_BYTES = 40_000;

interface Attachment {
  id: string;
  filename: string | null;
  content_type: string | null;
  content_length: number | null;
  kind: string;
  storage_path: string | null;
  markdown: string | null;
}

// Attachments worth carrying into the data room. Skips what a real parse would only
// waste a job on, but only when there is no markdown: a deck that already parsed is
// always worth promoting regardless of what its extension suggests.
function worthPromoting(a: Attachment): boolean {
  if (a.markdown?.trim()) return true;
  if (!a.storage_path) return false;
  const name = a.filename ?? "";
  if (detectStrategy(name, a.content_type) === "rejected") return false;
  const isImage =
    /^image\//.test(a.content_type ?? "") || /\.(png|jpe?g|gif|webp|bmp)$/i.test(name);
  if (isImage && (a.content_length ?? 0) < MIN_IMAGE_BYTES) return false;
  return true;
}

// Filename heuristics first (a "SAFE.pdf" emailed alongside the deck is legal, not a
// deck). Fall back to pitch_deck only when the heuristic gives up AND inbound tagged
// this as the deck — isDeckLike counts any PDF as a deck, so that fallback alone would
// file every emailed SAFE under pitch_deck.
function docTypeFor(a: Attachment): string {
  const detected = detectDocType(a.filename ?? "", a.content_type);
  if (detected !== "other") return detected;
  return a.kind === "deck" ? "pitch_deck" : "other";
}

export async function promoteMessageAttachments(
  companyProfileId: string,
): Promise<{ promoted: number }> {
  const svc = createServiceClient();
  let promoted = 0;

  try {
    const { data: profile } = await svc
      .from("company_profiles")
      .select("message_id")
      .eq("id", companyProfileId)
      .maybeSingle();
    const messageId = profile?.message_id;
    if (!messageId) return { promoted: 0 };

    const { data: atts } = await svc
      .from("inbound_attachments")
      .select("id, filename, content_type, content_length, kind, storage_path, markdown")
      .eq("message_id", messageId)
      .order("created_at", { ascending: true });
    if (!atts?.length) return { promoted: 0 };

    const { data: existing } = await svc
      .from("clarity_documents")
      .select("source_attachment_id")
      .eq("company_profile_id", companyProfileId)
      .not("source_attachment_id", "is", null);
    const have = new Set((existing ?? []).map((r) => r.source_attachment_id));

    for (const a of atts as Attachment[]) {
      if (have.has(a.id)) continue;
      if (!worthPromoting(a)) continue;

      // The discriminator is MARKDOWN, not kind==='deck': it covers a deck still
      // parsing and a deck whose parse failed with the same rule. Inserting a row as
      // 'parsed' with no markdown would make enrichClarityDocument short-circuit to
      // analysis_status 'done' with no summary, and rebuildCompanyWiki filters on a
      // non-empty summary — the document would be silently invisible to the wiki.
      const markdown = a.markdown?.trim() ? a.markdown : null;
      const { error } = await svc.from("clarity_documents").insert({
        company_profile_id: companyProfileId,
        kind: "data_room",
        doc_type: docTypeFor(a),
        doc_type_source: "heuristic",
        filename: a.filename,
        content_type: a.content_type,
        content_length: a.content_length,
        // A pointer, not a copy. The bytes stay in the inbound bucket; every storage
        // read goes through doc.bucket and deletes here never touch the object.
        bucket: "inbound-attachments",
        storage_path: a.storage_path,
        // 'queued' hands the real parse (tabular -> E2B, rich -> LlamaParse) to
        // claimStuckParseDocs, which claims it once it is past the 5-minute stuck
        // window. Background enrichment, so the wait costs the reviewer nothing and
        // the data room shows "Parsing" honestly in the meantime.
        parse_status: markdown ? "parsed" : "queued",
        markdown,
        source: "email",
        source_attachment_id: a.id,
        created_by: null,
      });
      if (error) {
        // 23505 = the partial unique index rejecting a concurrent duplicate. Expected
        // and idempotent; anything else is a real failure worth surfacing.
        if (error.code !== "23505") {
          console.error("[promote] insert failed", a.id, error.message);
        }
      } else {
        promoted++;
      }
    }
  } catch (e) {
    console.error("[promote] failed", companyProfileId, e);
  } finally {
    // Stamp any attempt, so the cron backstop tries each deal once instead of
    // rescanning every diligence deal every tick. Mirrors site_crawled_at.
    await svc
      .from("company_profiles")
      .update({ attachments_promoted_at: new Date().toISOString() })
      .eq("id", companyProfileId);
  }

  return { promoted };
}

// Cron backstop: promote for any diligence/portfolio deal that has never been attempted
// (covers a dropped after() from moveToDiligence). Bounded by attachments_promoted_at,
// which is stamped after ANY attempt, so a deal with no attachments is not rescanned
// tick after tick. Mirrors ingestPendingSites.
export async function promotePendingAttachments(maxProfiles = 3): Promise<{ promoted: string[] }> {
  const svc = createServiceClient();
  const { data: profiles } = await svc
    .from("company_profiles")
    .select("id")
    .in("status", ["diligence", "in_portfolio"])
    .not("message_id", "is", null)
    .is("attachments_promoted_at", null)
    .limit(maxProfiles);

  const promoted: string[] = [];
  for (const p of profiles ?? []) {
    const { promoted: n } = await promoteMessageAttachments(p.id);
    if (n > 0) promoted.push(p.id);
  }
  return { promoted };
}
