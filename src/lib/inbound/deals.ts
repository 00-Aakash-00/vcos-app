import { cache } from "react";
import { cleanDeep, sanitizeModelText } from "@/lib/clarity/text";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import type { ChainHop } from "./forwarding";
import type { CompanyProfileCells, Person } from "./types";

// Read layer for the inbound pitch profiles that populate Flow (and Clarity once
// moved to diligence). Maps a company_profiles row into a UI-friendly InboundDeal,
// carrying the full Cell set so the drawer can show evidence-on-hover + UNKNOWN chips.

export type InboundStatus =
  | "extracting"
  | "extracted"
  | "reviewing"
  | "diligence"
  | "passed"
  | "failed";

export interface InboundAttachmentRef {
  id: string;
  filename: string | null;
  contentType: string | null;
  contentLength: number | null;
  kind: string;
  storagePath: string | null;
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
  status: InboundStatus;
  receivedAt: string;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  attachments: InboundAttachmentRef[];
}

const SELECT =
  "id, message_id, source, company_name, website, domain, elevator_pitch, industry, business_model, stage, location, people, forwarding_chain, fields, extraction, status, created_at, inbound_messages(from_name, from_email, subject)";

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
  inbound_messages: {
    from_name: string | null;
    from_email: string | null;
    subject: string | null;
  } | null;
};

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function rowToDeal(row: Row, attachments: InboundAttachmentRef[] = []): InboundDeal {
  const extraction = (row.extraction ?? {}) as {
    uncertainFields?: unknown;
    overallConfidence?: unknown;
  };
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
    cells:
      row.fields && typeof row.fields === "object" ? (row.fields as CompanyProfileCells) : null,
    uncertainFields: asArray<string>(extraction.uncertainFields),
    confidence: typeof extraction.overallConfidence === "number" ? extraction.overallConfidence : 0,
    status: row.status as InboundStatus,
    receivedAt: row.created_at,
    fromName: row.inbound_messages?.from_name ?? null,
    fromEmail: row.inbound_messages?.from_email ?? null,
    subject: row.inbound_messages?.subject ?? null,
    attachments,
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
async function scopedDeals(statuses: InboundStatus[] | null): Promise<InboundDeal[]> {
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

// Everything that should appear in Flow (excludes only in-progress/failed).
export const getInboundDeals = cache(
  (): Promise<InboundDeal[]> => scopedDeals(["extracted", "reviewing", "diligence", "passed"]),
);

// Diligence items for Clarity, with their stored attachments.
export const getDiligenceDeals = cache(async (): Promise<InboundDeal[]> => {
  const deals = await scopedDeals(["diligence"]);
  if (deals.length === 0) return deals;
  const supabase = await createClient();
  const messageIds = deals.map((d) => d.messageId).filter((id): id is string => !!id);
  const { data: atts } = await supabase
    .from("inbound_attachments")
    .select("id, message_id, filename, content_type, content_length, kind, storage_path")
    .in("message_id", messageIds);
  const byMessage = new Map<string, InboundAttachmentRef[]>();
  for (const a of atts ?? []) {
    const list = byMessage.get(a.message_id) ?? [];
    list.push({
      id: a.id,
      filename: a.filename,
      contentType: a.content_type,
      contentLength: a.content_length,
      kind: a.kind,
      storagePath: a.storage_path,
    });
    byMessage.set(a.message_id, list);
  }
  return deals.map((d) => ({
    ...d,
    attachments: d.messageId ? (byMessage.get(d.messageId) ?? []) : [],
  }));
});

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
      .select("id, message_id, filename, content_type, content_length, kind, storage_path")
      .eq("message_id", deal.messageId);
    deal.attachments = (atts ?? []).map((a) => ({
      id: a.id,
      filename: a.filename,
      contentType: a.content_type,
      contentLength: a.content_length,
      kind: a.kind,
      storagePath: a.storage_path,
    }));
  }
  return deal;
});
