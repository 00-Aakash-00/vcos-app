// Loads everything a DD run needs, as the service role (the worker runs outside an
// auth session). Pulls the investment (company_profiles row), and every parsed
// document — the uploaded data room (clarity_documents) plus the original pitch deck
// (inbound_attachments) — into the in-memory doc map the read_document tool serves.

import {
  DOC_TYPE_GUIDANCE,
  DOC_TYPE_LABELS,
  type DocType,
  normalizeDocType,
} from "@/lib/clarity/documents/doc-types";
import type { TabularStructured } from "@/lib/clarity/documents/tabular";
import type { DocEntry } from "@/lib/clarity/tools";
import { createServiceClient } from "@/lib/supabase/service";

// The stored jsonb is `Json`; narrow it to the spreadsheet shape read_table expects.
function asStructured(value: unknown): TabularStructured | null {
  return value && typeof value === "object" && "sheets" in value
    ? (value as TabularStructured)
    : null;
}

export interface RunProfile {
  id: string;
  company: string | null;
  elevatorPitch: string | null;
  website: string | null;
  domain: string | null;
  industry: string | null;
  businessModel: string | null;
  stage: string | null;
  location: string | null;
  people: unknown;
  messageId: string | null;
}

export interface RunContext {
  runId: string;
  stage: string | null;
  profile: RunProfile;
  docs: Map<string, DocEntry>;
  /** A compact briefing string injected into every subagent's task prompt. */
  companyContext: string;
}

function peopleLine(people: unknown): string {
  if (!Array.isArray(people) || people.length === 0) return "Unknown";
  return people
    .map((p) => {
      const person = p as { name?: string; role?: string };
      return person.role ? `${person.name} (${person.role})` : person.name;
    })
    .filter(Boolean)
    .join(", ");
}

export async function loadRunContext(runId: string): Promise<RunContext | null> {
  const svc = createServiceClient();

  const { data: run } = await svc
    .from("dd_runs")
    .select("id, company_profile_id, stage")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return null;

  const { data: p } = await svc
    .from("company_profiles")
    .select(
      "id, company_name, elevator_pitch, website, domain, industry, business_model, stage, location, people, message_id",
    )
    .eq("id", run.company_profile_id)
    .maybeSingle();
  if (!p) return null;

  const profile: RunProfile = {
    id: p.id,
    company: p.company_name,
    elevatorPitch: p.elevator_pitch,
    website: p.website,
    domain: p.domain,
    industry: p.industry,
    businessModel: p.business_model,
    stage: p.stage,
    location: p.location,
    people: p.people,
    messageId: p.message_id,
  };

  const docs = new Map<string, DocEntry>();

  // Uploaded data-room + research docs (parsed to markdown).
  const { data: uploads } = await svc
    .from("clarity_documents")
    .select("id, filename, kind, doc_type, summary, markdown, structured")
    .eq("company_profile_id", profile.id)
    .eq("parse_status", "parsed");
  for (const d of uploads ?? []) {
    const structured = asStructured(d.structured);
    if (d.markdown?.trim() || structured) {
      docs.set(d.id, {
        filename: d.filename,
        kind: d.kind,
        docType: normalizeDocType(d.doc_type),
        summary: d.summary ?? null,
        markdown: d.markdown ?? "",
        structured,
      });
    }
  }

  // The original pitch deck (and any other parsed email attachments).
  if (profile.messageId) {
    const { data: atts } = await svc
      .from("inbound_attachments")
      .select("id, filename, kind, markdown")
      .eq("message_id", profile.messageId)
      .eq("parse_status", "parsed");
    for (const a of atts ?? []) {
      if (a.markdown?.trim()) {
        docs.set(a.id, {
          filename: a.filename,
          kind: a.kind === "deck" ? "deck" : "other",
          docType: a.kind === "deck" ? "pitch_deck" : "other",
          summary: null,
          markdown: a.markdown,
          structured: null,
        });
      }
    }
  }

  const docIndex =
    [...docs.entries()]
      .map(
        ([id, d]) =>
          `  - ${id}: ${d.filename ?? "untitled"} [${DOC_TYPE_LABELS[d.docType]}]${
            d.structured?.sheets.length ? " (spreadsheet -> use read_table for exact cells)" : ""
          }${d.summary ? `\n      ${d.summary}` : ""}`,
      )
      .join("\n") || "  (none uploaded yet)";

  // The compiled company wiki (Karpathy's LLM-Wiki): a cross-document briefing the
  // analyst reads first, instead of re-deriving everything from the raw files. It is
  // a synthesis to verify against the sources, not a primary source itself.
  const { data: wikiRow } = await svc
    .from("clarity_company_wiki")
    .select("markdown, status")
    .eq("company_profile_id", profile.id)
    .maybeSingle();
  const wikiBlock =
    wikiRow?.status === "ready" && wikiRow.markdown?.trim()
      ? `COMPANY KNOWLEDGE BASE (compiled from the data room; a briefing to verify against the source documents, not a primary source)\n${wikiRow.markdown.trim()}\n\n`
      : "";

  // Only brief the analyst on the document types actually present.
  const presentTypes = [...new Set([...docs.values()].map((d) => d.docType))] as DocType[];
  const hasSheets = [...docs.values()].some((d) => (d.structured?.sheets.length ?? 0) > 0);
  const guidanceBlock =
    presentTypes.length > 0
      ? `\nHow to read these document types:\n${presentTypes
          .map((t) => `  - ${DOC_TYPE_LABELS[t]}: ${DOC_TYPE_GUIDANCE[t]}`)
          .join("\n")}${
          hasSheets
            ? "\n  - Spreadsheets: call read_table to get exact cell values, then compute every figure with run_python."
            : ""
        }`
      : "";

  const companyContext =
    wikiBlock +
    [
      `Company: ${profile.company ?? "Unknown"}`,
      `One-liner: ${profile.elevatorPitch ?? "Unknown"}`,
      `Website: ${profile.website ?? "Unknown"}`,
      `Industry: ${profile.industry ?? "Unknown"}`,
      `Business model: ${profile.businessModel ?? "Unknown"}`,
      `Stage: ${profile.stage ?? run.stage ?? "Unknown"}`,
      `Location: ${profile.location ?? "Unknown"}`,
      `People: ${peopleLine(profile.people)}`,
      `Documents in this data room (read each with read_document using its id):\n${docIndex}${guidanceBlock}`,
    ].join("\n");

  return { runId, stage: run.stage, profile, docs, companyContext };
}
