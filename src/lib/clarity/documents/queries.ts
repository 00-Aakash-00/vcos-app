// Read layer for an investment's documents — the uploaded data room/research plus
// the original pitch deck (inbound_attachments). SSR client => RLS scoped.

import { type DocType, normalizeDocType } from "@/lib/clarity/documents/doc-types";
import { createClient } from "@/lib/supabase/server";

export interface ClarityDoc {
  id: string;
  filename: string | null;
  kind: string;
  docType: DocType;
  summary: string | null;
  analysisStatus: string;
  contentType: string | null;
  contentLength: number | null;
  parseStatus: string;
  source: "upload" | "deck";
  /** Original external URL when this entry was added by URL (link); null for uploads/deck. */
  sourceUrl: string | null;
  createdAt: string;
}

export async function getClarityDocuments(
  companyProfileId: string,
  messageId: string | null,
): Promise<ClarityDoc[]> {
  const supabase = await createClient();

  const { data: uploads } = await supabase
    .from("clarity_documents")
    .select(
      "id, filename, kind, doc_type, summary, analysis_status, content_type, content_length, parse_status, source_url, created_at, source_attachment_id",
    )
    .eq("company_profile_id", companyProfileId)
    .order("created_at", { ascending: false });

  // Attachments already promoted into the data room. Their clarity_documents row is the
  // real one (it carries the doc type, summary and analysis); listing the inbound row
  // beside it would show every emailed file twice.
  const promoted = new Set(
    (uploads ?? []).map((d) => d.source_attachment_id).filter((id): id is string => !!id),
  );

  const docs: ClarityDoc[] = (uploads ?? []).map((d) => ({
    id: d.id,
    filename: d.filename,
    kind: d.kind,
    docType: normalizeDocType(d.doc_type),
    summary: d.summary,
    analysisStatus: d.analysis_status,
    contentType: d.content_type,
    contentLength: d.content_length,
    parseStatus: d.parse_status,
    source: "upload",
    sourceUrl: d.source_url,
    createdAt: d.created_at,
  }));

  // The original pitch deck (and other email attachments) live in inbound_attachments.
  if (messageId) {
    const { data: atts } = await supabase
      .from("inbound_attachments")
      .select("id, filename, kind, content_type, content_length, parse_status, created_at")
      .eq("message_id", messageId)
      .order("created_at", { ascending: false });
    for (const a of atts ?? []) {
      if (promoted.has(a.id)) continue;
      docs.push({
        id: a.id,
        filename: a.filename,
        kind: a.kind === "deck" ? "deck" : "other",
        docType: a.kind === "deck" ? "pitch_deck" : "other",
        summary: null,
        analysisStatus: "done",
        contentType: a.content_type,
        contentLength: a.content_length,
        parseStatus: a.parse_status,
        source: "deck",
        sourceUrl: null,
        createdAt: a.created_at,
      });
    }
  }
  return docs;
}
