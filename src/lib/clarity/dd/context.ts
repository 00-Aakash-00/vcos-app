// Loads everything a DD run (or a chat turn) needs, as the service role (the
// workers run outside an auth session). Pulls the investment (company_profiles
// row), and every parsed document — the uploaded data room (clarity_documents)
// plus the original pitch deck (inbound_attachments) — into the in-memory doc map
// the read_document tool serves. loadCompanyContext is the shared core; the DD
// engine wraps it per-run (loadRunContext), the chat engine calls it directly.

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

export interface CompanyContext {
  profile: RunProfile;
  docs: Map<string, DocEntry>;
  /** A compact briefing string injected into every agent's task prompt. */
  companyContext: string;
}

export interface RunContext extends CompanyContext {
  runId: string;
  stage: string | null;
}

export interface CompanyContextOptions {
  /**
   * Include the wiki markdown even while its status is not 'ready' (chat: a
   * mid-rebuild briefing beats none — the wiki rebuilds on every doc upload).
   * The DD engine keeps the strict ready-only behavior.
   */
  staleWiki?: boolean;
  /** Append a "(N more documents are still parsing...)" note to the doc index. */
  noteParsing?: boolean;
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

export async function loadCompanyContext(
  companyProfileId: string,
  fallbackStage?: string | null,
  opts: CompanyContextOptions = {},
): Promise<CompanyContext | null> {
  const svc = createServiceClient();

  const { data: p } = await svc
    .from("company_profiles")
    .select(
      "id, company_name, elevator_pitch, website, domain, industry, business_model, stage, location, people, message_id",
    )
    .eq("id", companyProfileId)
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
    .select(
      "id, filename, kind, doc_type, summary, markdown, structured, source_url, source_attachment_id",
    )
    .eq("company_profile_id", profile.id)
    .eq("parse_status", "parsed");
  // Attachments already promoted AND parsed here. Built from this parsed-only query on
  // purpose: a promoted row that has not finished parsing must NOT hide the original
  // attachment below, or the agents would lose the deck entirely while it is in flight.
  const promoted = new Set(
    (uploads ?? []).map((d) => d.source_attachment_id).filter((id): id is string => !!id),
  );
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
        url: d.source_url,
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
      if (promoted.has(a.id)) continue;
      if (a.markdown?.trim()) {
        docs.set(a.id, {
          filename: a.filename,
          kind: a.kind === "deck" ? "deck" : "other",
          docType: a.kind === "deck" ? "pitch_deck" : "other",
          summary: null,
          markdown: a.markdown,
          structured: null,
          url: null,
        });
      }
    }
  }

  // Present files and links as two distinct groups, each with how to read it, so
  // every agent (DD subagents, chat, verify, synthesis) treats them correctly: a
  // file is read in full with read_document; a link carries a captured snapshot of a
  // web page, is cited by its URL, can be re-fetched live with get_page_contents, and
  // (for the company's own site) is a self-published claim to corroborate.
  const entries = [...docs.entries()];
  const fileLine = ([id, d]: [string, DocEntry]) =>
    `  - ${id}: ${d.filename ?? "untitled"} [${DOC_TYPE_LABELS[d.docType]}]${
      d.structured?.sheets.length ? " (spreadsheet -> use read_table for exact cells)" : ""
    }${d.summary ? `\n      ${d.summary}` : ""}`;
  const linkLine = ([id, d]: [string, DocEntry]) =>
    `  - ${id}: ${d.filename ?? "untitled"} -> ${d.url}${d.summary ? `\n      ${d.summary}` : ""}`;
  const files = entries.filter(([, d]) => !d.url);
  const links = entries.filter(([, d]) => d.url);
  const fileBlock = files.length
    ? `Uploaded files (read the full text with read_document by id):\n${files.map(fileLine).join("\n")}`
    : "";
  const linkBlock = links.length
    ? `Links / web pages (read the captured page text with read_document by id; cite the URL shown, not a filename; the text is a snapshot, so re-fetch the live page with get_page_contents when freshness matters; pages from the company's own site are self-published claims to corroborate):\n${links
        .map(linkLine)
        .join("\n")}`
    : "";
  let docIndex = [fileBlock, linkBlock].filter(Boolean).join("\n\n") || "  (none uploaded yet)";

  // Honesty note for chat: documents mid-parse exist but are not yet readable.
  if (opts.noteParsing) {
    const { count } = await svc
      .from("clarity_documents")
      .select("id", { count: "exact", head: true })
      .eq("company_profile_id", profile.id)
      .in("parse_status", ["queued", "parsing"]);
    if (count) {
      docIndex += `\n  (${count} more document${count === 1 ? " is" : "s are"} still parsing and not yet readable)`;
    }
  }

  // The compiled company wiki (Karpathy's LLM-Wiki): a cross-document briefing the
  // analyst reads first, instead of re-deriving everything from the raw files. It is
  // a synthesis to verify against the sources, not a primary source itself.
  const { data: wikiRow } = await svc
    .from("clarity_company_wiki")
    .select("markdown, status")
    .eq("company_profile_id", profile.id)
    .maybeSingle();
  // Safety cap (~20K tokens). The wiki generator's 16K-token output budget keeps
  // real wikis well under this; the cap just bounds the context-window math.
  const wikiMarkdown = (wikiRow?.markdown?.trim() ?? "").slice(0, 80_000);
  const wikiUsable = wikiMarkdown && (wikiRow?.status === "ready" || opts.staleWiki);
  const wikiCaveat =
    wikiRow?.status === "ready"
      ? ""
      : " (this briefing may be mid-rebuild; verify anything material against the documents)";
  const wikiBlock = wikiUsable
    ? `COMPANY KNOWLEDGE BASE (compiled from the data room; a briefing to verify against the source documents, not a primary source)${wikiCaveat}\n${wikiMarkdown}\n\n`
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
      `Stage: ${profile.stage ?? fallbackStage ?? "Unknown"}`,
      `Location: ${profile.location ?? "Unknown"}`,
      `People: ${peopleLine(profile.people)}`,
      `Documents in this data room (read each with read_document using its id):\n${docIndex}${guidanceBlock}`,
    ].join("\n");

  return { profile, docs, companyContext };
}

export async function loadRunContext(runId: string): Promise<RunContext | null> {
  const svc = createServiceClient();

  const { data: run } = await svc
    .from("dd_runs")
    .select("id, company_profile_id, stage")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return null;

  const core = await loadCompanyContext(run.company_profile_id, run.stage);
  if (!core) return null;
  return { runId, stage: run.stage, ...core };
}
