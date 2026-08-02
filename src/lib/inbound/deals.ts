import { cache } from "react";
import { cleanDeep, sanitizeModelText } from "@/lib/clarity/text";
import type { DealFit } from "@/lib/flow/score/types";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import type { ChainHop } from "./forwarding";
import {
  type CompanyProfileCells,
  groundedFieldCount,
  type Person,
  PROFILE_FIELD_KEYS,
} from "./types";

// Read layer for the inbound pitch profiles that populate Flow (and Clarity once
// moved to diligence). Maps a company_profiles row into a UI-friendly InboundDeal,
// carrying the full Cell set so the drawer can show evidence-on-hover + UNKNOWN chips.

export type InboundStatus =
  | "extracting"
  | "extracted"
  | "reviewing"
  | "diligence"
  | "passed"
  | "failed"
  | "in_portfolio";

export interface InboundAttachmentRef {
  id: string;
  filename: string | null;
  contentType: string | null;
  contentLength: number | null;
  kind: string;
  storagePath: string | null;
  /** queued | parsing | parsed | skipped | failed. Drives the "still reading" preview state. */
  parseStatus: string;
}

export type DealSource = "email" | "manual" | "website" | "api";

export interface InboundDeal {
  id: string;
  messageId: string | null;
  source: DealSource;
  company: string | null;
  elevatorPitch: string | null;
  description: string | null;
  industry: string | null;
  businessModel: string | null;
  stage: string | null;
  location: string | null;
  website: string | null;
  domain: string | null;
  fundingAsk: string | null;
  people: Person[];
  forwardingChain: ChainHop[];
  cells: CompanyProfileCells | null;
  uncertainFields: string[];
  confidence: number;
  /** Fields with a grounded value, out of `fieldsTotal`. `confidence` is a mean over
   *  these fields only, so it must never be shown without this pair beside it. */
  fieldsGrounded: number;
  fieldsTotal: number;
  status: InboundStatus;
  /** When the PROFILE was created. Sorting and the drawer header both key off this. */
  receivedAt: string;
  /** When the email actually arrived. Null for manually added deals. */
  messageReceivedAt: string | null;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  attachments: InboundAttachmentRef[];
  /** Thesis-fit analysis (null when the deal has never been queued for scoring). */
  fit: DealFit | null;
  /** Fund member this deal is assigned to (manual routing). */
  assignedTo: string | null;
}

const SELECT =
  "id, message_id, source, company_name, website, domain, elevator_pitch, industry, business_model, stage, location, people, forwarding_chain, fields, extraction, status, created_at, assigned_to, inbound_messages(from_name, from_email, subject, received_at), deal_scores(status, score, band, coverage_pct, summary_line, dimensions, anti_thesis, rationale, pass_note, finished_at, rubric_version)";

type Row = {
  id: string;
  message_id: string | null;
  source: string;
  company_name: string | null;
  website: string | null;
  domain: string | null;
  elevator_pitch: string | null;
  industry: string | null;
  business_model: string | null;
  stage: string | null;
  location: string | null;
  people: unknown;
  forwarding_chain: unknown;
  fields: unknown;
  extraction: unknown;
  status: string;
  created_at: string;
  assigned_to: string | null;
  deal_scores: unknown;
  inbound_messages: {
    from_name: string | null;
    from_email: string | null;
    subject: string | null;
    received_at: string | null;
  } | null;
};

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

// Map the embedded deal_scores row (PostgREST may give an object or a
// single-element array for a unique-keyed relation) into the UI's DealFit.
function toFit(raw: unknown): DealFit | null {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const anti =
    r.anti_thesis && typeof r.anti_thesis === "object" && !Array.isArray(r.anti_thesis)
      ? (r.anti_thesis as { conflicts?: unknown; possible?: unknown })
      : {};
  return {
    status: (r.status as DealFit["status"]) ?? "queued",
    score: typeof r.score === "number" ? r.score : null,
    band: (r.band as DealFit["band"]) ?? null,
    coveragePct: typeof r.coverage_pct === "number" ? r.coverage_pct : 0,
    summaryLine: typeof r.summary_line === "string" ? r.summary_line : null,
    dimensions: asArray(r.dimensions),
    antiThesis: { conflicts: asArray(anti.conflicts), possible: asArray(anti.possible) },
    rationale: typeof r.rationale === "string" ? r.rationale : null,
    passNote: typeof r.pass_note === "string" ? r.pass_note : null,
    scoredAt: typeof r.finished_at === "string" ? r.finished_at : null,
    rubricVersion: typeof r.rubric_version === "string" ? r.rubric_version : null,
  };
}

function rowToDeal(row: Row, attachments: InboundAttachmentRef[] = []): InboundDeal {
  const extraction = (row.extraction ?? {}) as {
    uncertainFields?: unknown;
    overallConfidence?: unknown;
  };
  const cells =
    row.fields && typeof row.fields === "object" ? (row.fields as CompanyProfileCells) : null;
  return {
    id: row.id,
    messageId: row.message_id,
    source: (row.source as DealSource) ?? "email",
    company: row.company_name,
    elevatorPitch: row.elevator_pitch,
    description: null,
    industry: row.industry,
    businessModel: row.business_model,
    stage: row.stage,
    location: row.location,
    website: row.website,
    domain: row.domain,
    fundingAsk: null,
    people: asArray<Person>(row.people),
    forwardingChain: asArray<ChainHop>(row.forwarding_chain),
    cells,
    uncertainFields: asArray<string>(extraction.uncertainFields),
    confidence: typeof extraction.overallConfidence === "number" ? extraction.overallConfidence : 0,
    // Counted off the stored Cells rather than read from extraction.groundedFields:
    // that keeps it honest for rows extracted before coverage was recorded, and it
    // follows reviewer edits (which rewrite the Cells, not the extraction record).
    fieldsGrounded: cells ? groundedFieldCount(cells) : 0,
    fieldsTotal: PROFILE_FIELD_KEYS.length,
    status: row.status as InboundStatus,
    receivedAt: row.created_at,
    messageReceivedAt: row.inbound_messages?.received_at ?? null,
    fromName: row.inbound_messages?.from_name ?? null,
    fromEmail: row.inbound_messages?.from_email ?? null,
    subject: row.inbound_messages?.subject ?? null,
    attachments,
    fit: toFit(row.deal_scores),
    assignedTo: row.assigned_to,
  };
}

const cleanStr = (s: string | null): string | null =>
  s == null ? s : sanitizeModelText(s) || null;

// Scrub any leaked tool-call / harmony artifact from the model-authored fields before
// they reach the Flow + Clarity UIs (the Overview panel renders these as plain text,
// outside the Markdown choke point). Conservative: only tool-call/transcript shapes are
// removed, real prose is untouched. cleanDeep covers nested cell values + people strings.
function sanitizeDeal(deal: InboundDeal): InboundDeal {
  return {
    ...deal,
    company: cleanStr(deal.company),
    elevatorPitch: cleanStr(deal.elevatorPitch),
    description: cleanStr(deal.description),
    industry: cleanStr(deal.industry),
    businessModel: cleanStr(deal.businessModel),
    stage: cleanStr(deal.stage),
    location: cleanStr(deal.location),
    fundingAsk: cleanStr(deal.fundingAsk),
    people: cleanDeep(deal.people),
    cells: deal.cells ? cleanDeep(deal.cells) : deal.cells,
    fit: deal.fit
      ? {
          ...cleanDeep(deal.fit),
          summaryLine: cleanStr(deal.fit.summaryLine),
          rationale: cleanStr(deal.fit.rationale),
          passNote: cleanStr(deal.fit.passNote),
        }
      : deal.fit,
  };
}

// Hydrate the description + funding_ask from the Cell set (kept out of the columns),
// then scrub model-authored text so no agent artifact reaches the UI.
function hydrate(deal: InboundDeal): InboundDeal {
  const c = deal.cells;
  const cellVal = (k: keyof CompanyProfileCells): string | null => {
    if (!c) return null;
    const cell = c[k];
    return cell && cell.status !== "missing" && typeof cell.value === "string" ? cell.value : null;
  };
  return sanitizeDeal({
    ...deal,
    description: cellVal("company_description"),
    fundingAsk: cellVal("funding_ask"),
  });
}

// Deals for the active scope (personal => fund_id is null; fund => the active
// fund). RLS already constrains visibility; the scope filter narrows to context.
async function scopedDeals(statuses: string[] | null): Promise<InboundDeal[]> {
  const { context } = await getActiveContext();
  const supabase = await createClient();
  let query = supabase.from("company_profiles").select(SELECT);
  query =
    context.kind === "fund" ? query.eq("fund_id", context.fund.id) : query.is("fund_id", null);
  if (statuses) query = query.in("status", statuses);
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error || !data) return [];
  return (data as unknown as Row[]).map((r) => hydrate(rowToDeal(r)));
}

const ATTACHMENT_SELECT =
  "id, message_id, filename, content_type, content_length, kind, storage_path, parse_status";

function toAttachmentRef(a: {
  id: string;
  filename: string | null;
  content_type: string | null;
  content_length: number | null;
  kind: string;
  storage_path: string | null;
  parse_status: string;
}): InboundAttachmentRef {
  return {
    id: a.id,
    filename: a.filename,
    contentType: a.content_type,
    contentLength: a.content_length,
    kind: a.kind,
    storagePath: a.storage_path,
    parseStatus: a.parse_status,
  };
}

// Hydrate every deal's email attachments in one batched query. Flow used to skip
// this entirely, so deal.attachments was always [] and the drawer's Attachments
// section could never render, even though it was fully built. Ordered oldest-first
// so the list is stable across the 5s refresh poll and React keys do not churn.
async function withAttachments(deals: InboundDeal[]): Promise<InboundDeal[]> {
  const messageIds = deals.map((d) => d.messageId).filter((id): id is string => !!id);
  if (messageIds.length === 0) return deals;
  const supabase = await createClient();
  const { data: atts } = await supabase
    .from("inbound_attachments")
    .select(ATTACHMENT_SELECT)
    .in("message_id", messageIds)
    .order("created_at", { ascending: true });
  const byMessage = new Map<string, InboundAttachmentRef[]>();
  for (const a of atts ?? []) {
    const list = byMessage.get(a.message_id) ?? [];
    list.push(toAttachmentRef(a));
    byMessage.set(a.message_id, list);
  }
  return deals.map((d) => ({
    ...d,
    attachments: d.messageId ? (byMessage.get(d.messageId) ?? []) : [],
  }));
}

// Everything that should appear in Flow (excludes only in-progress/failed).
export const getInboundDeals = cache(
  async (): Promise<InboundDeal[]> =>
    withAttachments(await scopedDeals(["extracted", "reviewing", "diligence", "passed"])),
);

// Diligence items for Clarity, with their stored attachments.
export const getDiligenceDeals = cache(
  async (): Promise<InboundDeal[]> => withAttachments(await scopedDeals(["diligence"])),
);

export const getPortfolioDeals = cache((): Promise<InboundDeal[]> => scopedDeals(["in_portfolio"]));

// A single investment by id, with its attachments. RLS scopes visibility; used by
// the Clarity per-investment screen (/clarity/[id]).
export const getDiligenceDeal = cache(async (profileId: string): Promise<InboundDeal | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("company_profiles")
    .select(SELECT)
    .eq("id", profileId)
    .maybeSingle();
  if (error || !data) return null;
  const deal = hydrate(rowToDeal(data as unknown as Row));
  if (deal.messageId) {
    const { data: atts } = await supabase
      .from("inbound_attachments")
      .select(ATTACHMENT_SELECT)
      .eq("message_id", deal.messageId)
      .order("created_at", { ascending: true });
    deal.attachments = (atts ?? []).map(toAttachmentRef);
  }
  return deal;
});
