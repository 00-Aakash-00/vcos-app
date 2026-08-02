// AI document understanding for the Clarity data room — two layers (Karpathy's
// "LLM Wiki" idea, scoped to one investment):
//
//   1. Per-document enrichment (enrichClarityDocument): after a document is parsed
//      to markdown, one structured LLM call classifies its type, writes a summary,
//      and extracts key points / entities / period. This refines the filename
//      heuristic (the AI reads the actual content) without ever clobbering a manual
//      override, and it gives the data-room list + the agents a one-line gist.
//
//   2. The compounding company wiki (rebuildCompanyWiki): whenever the data room
//      changes, re-synthesize one markdown knowledge base per investment from the
//      per-doc summaries (NOT the raw docs). The DD subagents read this compiled
//      wiki in their briefing instead of re-deriving everything from raw files each
//      run, which is the "make it smarter" win.
//
// Both reuse the existing AI helpers: a low-effort generateObject for the structured
// classification (the reliable path for gpt-oss constrained output) and high-effort
// generateDeepText for the free-text wiki (the reliable path for depth). Everything
// degrades gracefully: a failed enrichment leaves the heuristic type + parsed
// markdown intact; a failed wiki keeps the prior one. The cron sweep
// (processPendingDocs) is the correctness backstop for both.

import { generateObject } from "ai";
import { z } from "zod";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDashes, cleanDeep, sanitizeModelText } from "@/lib/clarity/text";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import {
  CLASSIFIABLE_DOC_TYPES,
  DOC_TYPE_LABELS,
  DOC_TYPES,
  type DocType,
  normalizeDocType,
} from "./doc-types";

// How much of a document's parsed text the classifier reads. The head (plus filename)
// is highly diagnostic for both type and summary; a giant model's first sheets are
// enough to classify and gist it. Generous, since quality matters more than cost.
const CLASSIFY_HEAD = 24_000;

// ---------- Layer 1: per-document enrichment ----------

export const DocEnrichmentSchema = z.object({
  doc_type: z
    .enum(CLASSIFIABLE_DOC_TYPES as unknown as [DocType, ...DocType[]])
    .describe("The document's type, judged from its actual content (not just the filename)"),
  type_confidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence in the doc_type classification"),
  summary: z
    .string()
    .describe(
      "1-2 plain sentences: what this document is and its single most important content. No em dashes.",
    ),
  key_points: z
    .array(z.string())
    .describe(
      "3-6 of the most important specific facts. Capture headline metrics WITH their values where present (ARR/MRR, raise, valuation, burn, runway, growth rate, gross margin, top-customer concentration, key dates). Empty array only if the document is truly contentless.",
    ),
  entities: z
    .array(z.string())
    .describe("Named companies, people, products, or investors mentioned (empty array if none)"),
  period: z
    .string()
    .describe(
      'The time range the document covers, e.g. "FY2024", "Q1 2025", "as of 2025-03-31". Empty string if not time-bound.',
    ),
});
export type DocEnrichment = z.infer<typeof DocEnrichmentSchema>;

// The structured `analysis` jsonb stored on the row (summary lives in its own column).
interface DocAnalysis {
  key_points: string[];
  entities: string[];
  period: string;
  type_confidence: "high" | "medium" | "low";
}

function typeMenu(): string {
  return CLASSIFIABLE_DOC_TYPES.map((t) => `  - ${t}: ${DOC_TYPE_LABELS[t]}`).join("\n");
}

// Classify + summarize one parsed document, then store the result. Never throws:
// on any failure the document keeps its heuristic type and parsed markdown, and
// analysis_status is set so the cron can retry. On success, kicks a wiki rebuild.
export async function enrichClarityDocument(documentId: string): Promise<void> {
  const svc = createServiceClient();
  const { data: doc } = await svc
    .from("clarity_documents")
    .select("id, company_profile_id, filename, content_type, doc_type, markdown, parse_status")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return;

  const profileId = doc.company_profile_id;
  const content = (doc.markdown ?? "").trim();

  // Nothing parsed to analyze (e.g. an empty/parse-failed doc that still flipped to
  // 'parsed'): mark done so the cron stops sweeping it, and leave the wiki alone.
  if (doc.parse_status !== "parsed" || !content) {
    await svc.from("clarity_documents").update({ analysis_status: "done" }).eq("id", documentId);
    return;
  }

  await svc.from("clarity_documents").update({ analysis_status: "running" }).eq("id", documentId);

  // The wiki is now out of date. Mark it refreshing up front (creating the row on the
  // first doc, keeping any existing markdown) so the data-room poll that is already
  // running picks it up and the Wiki tab updates without a manual refresh.
  await svc
    .from("clarity_company_wiki")
    .upsert(
      { company_profile_id: profileId, status: "building" },
      { onConflict: "company_profile_id" },
    );

  const heuristic = normalizeDocType(doc.doc_type);
  try {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: DocEnrichmentSchema,
        schemaName: "document_enrichment",
        prompt: `You are classifying and summarizing a single document from a startup's due-diligence data room so analysts can route and reason over it.

FILENAME: ${doc.filename ?? "(unknown)"}
FILENAME-BASED GUESS (may be wrong, judge from the content): ${heuristic}

DOCUMENT TYPES (pick the single best fit from the content):
${typeMenu()}

DOCUMENT CONTENT (may be truncated):
"""
${content.slice(0, CLASSIFY_HEAD)}
"""

Classify the document, write a tight summary, and pull out the key points, named entities, and the period it covers. Copy figures exactly. Do not fabricate; if the content is thin, say less. Do not use em dashes.`,
        maxOutputTokens: 6_000,
        temperature: 0.1,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );

    const enr = cleanDeep(object);
    const analysis: DocAnalysis = {
      key_points: enr.key_points ?? [],
      entities: enr.entities ?? [],
      period: enr.period ?? "",
      type_confidence: enr.type_confidence,
    };

    // Summary + analysis always land; the document is enriched either way.
    await svc
      .from("clarity_documents")
      .update({
        summary: enr.summary || null,
        analysis: analysis as unknown as Json,
        analysis_status: "done",
      })
      .eq("id", documentId);

    // doc_type is refined ONLY when the user has not pinned it (atomic guard, no
    // read-then-write race): a manual override (doc_type_source='user') is sticky.
    const refined = normalizeDocType(enr.doc_type);
    await svc
      .from("clarity_documents")
      .update({ doc_type: refined, doc_type_source: "ai" })
      .eq("id", documentId)
      .neq("doc_type_source", "user");
  } catch (e) {
    console.error("[clarity] enrichment failed:", documentId, e instanceof Error ? e.message : e);
    await svc.from("clarity_documents").update({ analysis_status: "failed" }).eq("id", documentId);
    // Fall through: still settle the wiki (rebuild from the docs that did succeed, and
    // clear the 'building' marker) so a single failure can't leave it stuck refreshing.
  }

  // Rebuild the company wiki once the data room settles — best-effort here (the cron
  // is the guarantee). Skip if other docs for this profile are still being analyzed,
  // so a bulk upload rebuilds once at the end rather than after every file.
  const { count } = await svc
    .from("clarity_documents")
    .select("id", { count: "exact", head: true })
    .eq("company_profile_id", profileId)
    .in("analysis_status", ["pending", "running"]);
  if (!count) await rebuildCompanyWiki(profileId);
}

// ---------- Layer 2: the per-company wiki ----------

const WIKI_SYSTEM = `You are the resident analyst maintaining a living knowledge base ("wiki") for ONE company a venture fund is diligencing. You are given the company's profile plus an AI-written summary of every document in its data room. Compile them into a single, well-organized markdown briefing that a partner can read in two minutes and that other analysts will use as their starting context.

Write these sections, in this order, using "## " markdown headings:
## Overview
A short paragraph: what the company does, its stage, and the shape of the opportunity.
## Data room
A categorized index of the documents (group by type). For each: the filename, its one-line summary, and the period it covers if any.
## What we know
The concrete facts and metrics established across the documents (revenue/ARR, growth, burn, runway, team, customers, cap structure, market). Attribute every material fact to its source document inline, e.g. "(source: Financial Model.xlsx)". Reconcile figures across documents where they overlap.
## Open questions
What a diligent investor still needs that the data room does not yet answer (financials, cohort tables, cap table, references, etc.).
## Flags
Any inconsistencies between documents, figures that do not reconcile, or risks worth a closer look. Write "None surfaced from the current data room." if there are none.

Rules: ground every fact in a named source document; never invent numbers or facts not present in the summaries; if something is unknown, say so plainly. Pages typed "Company website" are the company's own self-published content: attribute them as company claims rather than independent fact, and reconcile them against other sources. Be specific and quantitative. Plainspoken and direct. Do not use em dashes. Avoid the words: synergy, leverage, seamless, robust, cutting-edge, world-class, streamline, optimize.`;

interface WikiDoc {
  id: string;
  filename: string | null;
  docType: DocType;
  summary: string | null;
  keyPoints: string[];
  period: string;
  /** Original external URL when this entry was added by URL (link); null for uploads. */
  sourceUrl: string | null;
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

// A categorized index of the data room, built deterministically in code (the model
// gets this as grounding so the wiki's "Data room" section is accurate).
function buildIndex(docs: WikiDoc[], deckNames: string[]): string {
  const groups = new Map<DocType, string[]>();
  // Links (entries added by URL: crawled site pages + user-added links) are listed
  // separately from uploaded files, so the wiki never presents a web page as if it
  // were a document. Files group by type; links group together with their URL.
  const linkLines: string[] = [];
  for (const d of docs) {
    if (d.sourceUrl) {
      linkLines.push(
        `${d.filename ?? "untitled"} (${d.sourceUrl}) - ${d.summary ?? "(no summary)"}`,
      );
      continue;
    }
    const line = `${d.filename ?? "untitled"} - ${d.summary ?? "(no summary)"}${
      d.period ? ` [${d.period}]` : ""
    }`;
    const arr = groups.get(d.docType) ?? [];
    arr.push(line);
    groups.set(d.docType, arr);
  }
  if (deckNames.length) {
    const arr = groups.get("pitch_deck") ?? [];
    for (const n of deckNames) arr.push(`${n} - pitch deck (the company's own narrative)`);
    groups.set("pitch_deck", arr);
  }
  const parts: string[] = [];
  for (const t of DOC_TYPES) {
    const lines = groups.get(t);
    if (!lines?.length) continue;
    parts.push(`${DOC_TYPE_LABELS[t]}:\n${lines.map((l) => `  - ${l}`).join("\n")}`);
  }
  if (linkLines.length) {
    parts.push(
      `Links / web pages (external or self-published references, not uploaded files; treat as company claims and cite the URL):\n${linkLines
        .map((l) => `  - ${l}`)
        .join("\n")}`,
    );
  }
  return parts.join("\n") || "(no documents in the data room yet)";
}

// Derive a one-line summary for the wiki row (the first real sentence of the body),
// used for compact headers. Not load-bearing.
function firstLine(markdown: string): string {
  for (const raw of markdown.split("\n")) {
    const line = raw.replace(/^[#>\-*\s]+/, "").trim();
    if (line.length > 24) return line.slice(0, 240);
  }
  return "";
}

// Re-synthesize the company's wiki from the current, enriched data room. Never throws:
// on an empty generation it keeps the prior wiki (a stale-but-useful artifact beats a
// blank one). Concurrency-safe by convergence: each rebuild reads the full current set.
export async function rebuildCompanyWiki(companyProfileId: string): Promise<void> {
  const svc = createServiceClient();

  const { data: profile } = await svc
    .from("company_profiles")
    .select(
      "id, company_name, elevator_pitch, website, industry, business_model, stage, location, people, message_id",
    )
    .eq("id", companyProfileId)
    .maybeSingle();
  if (!profile) return;

  const { data: rows } = await svc
    .from("clarity_documents")
    .select(
      "id, filename, doc_type, summary, analysis, analysis_status, source_url, source_attachment_id",
    )
    .eq("company_profile_id", companyProfileId)
    .eq("analysis_status", "done");
  const docs: WikiDoc[] = (rows ?? [])
    .filter((r) => (r.summary ?? "").trim())
    .map((r) => {
      const a = (r.analysis ?? {}) as Partial<DocAnalysis>;
      return {
        id: r.id,
        filename: r.filename,
        docType: normalizeDocType(r.doc_type),
        summary: r.summary,
        keyPoints: Array.isArray(a.key_points) ? a.key_points : [],
        period: typeof a.period === "string" ? a.period : "",
        sourceUrl: r.source_url,
      };
    });

  // Email attachments the wiki knows only by NAME. Once an attachment is promoted into
  // the data room its content is above, in `docs`, so naming it here again would list
  // the deck twice and imply there is a source the model was not given.
  const promoted = new Set(
    (rows ?? []).map((r) => r.source_attachment_id).filter((id): id is string => !!id),
  );
  let deckNames: string[] = [];
  if (profile.message_id) {
    const { data: atts } = await svc
      .from("inbound_attachments")
      .select("id, filename, kind")
      .eq("message_id", profile.message_id)
      .eq("kind", "deck")
      .eq("parse_status", "parsed");
    deckNames = (atts ?? [])
      .filter((a) => !promoted.has(a.id))
      .map((a) => a.filename ?? "Pitch deck");
  }

  // Read the existing wiki so we know whether there is content to preserve.
  const { data: existing } = await svc
    .from("clarity_company_wiki")
    .select("markdown, status")
    .eq("company_profile_id", companyProfileId)
    .maybeSingle();

  // Nothing to compile (all docs removed): clear the wiki to its empty state.
  if (docs.length === 0 && deckNames.length === 0) {
    if (existing) {
      await svc
        .from("clarity_company_wiki")
        .update({ markdown: null, summary: null, status: "ready" })
        .eq("company_profile_id", companyProfileId);
    }
    return;
  }

  // Mark a rebuild in flight so the UI polls and shows it is refreshing. The upsert
  // writes only `status`, so any existing markdown stays visible (no flicker to a
  // blank "building" state) until the new wiki is ready.
  await svc
    .from("clarity_company_wiki")
    .upsert(
      { company_profile_id: companyProfileId, status: "building" },
      { onConflict: "company_profile_id" },
    );

  const index = buildIndex(docs, deckNames);
  const detail = docs
    .map((d) => {
      const kp = d.keyPoints.length ? `\n  key points: ${d.keyPoints.join("; ")}` : "";
      return `- ${d.filename ?? "untitled"} (${DOC_TYPE_LABELS[d.docType]}${
        d.period ? `, ${d.period}` : ""
      }): ${d.summary}${kp}`;
    })
    .join("\n");

  const prompt = `COMPANY PROFILE
Company: ${profile.company_name ?? "Unknown"}
One-liner: ${profile.elevator_pitch ?? "Unknown"}
Website: ${profile.website ?? "Unknown"}
Industry: ${profile.industry ?? "Unknown"}
Business model: ${profile.business_model ?? "Unknown"}
Stage: ${profile.stage ?? "Unknown"}
Location: ${profile.location ?? "Unknown"}
People: ${peopleLine(profile.people)}

DATA-ROOM INDEX (use verbatim for the Data room section)
${index}

PER-DOCUMENT DETAIL (the source summaries to compile the knowledge base from)
${detail || "(none — no document content has been supplied. Do not describe anything as coming from the pitch deck: its contents are NOT below. Write only what the company profile above supports, and say plainly that the data room has not been read yet.)"}

Compile the company wiki now, following your section structure and grounding rules.`;

  const { text } = await generateDeepText({
    system: WIKI_SYSTEM,
    prompt,
    maxOutputTokens: 16_000,
  });
  const markdown = sanitizeModelText(cleanDashes(text)).trim();

  if (!markdown) {
    // Generation exhausted retries: restore the prior wiki (keep its markdown) or
    // mark a never-built wiki failed. Either way, leave 'building' behind.
    await svc
      .from("clarity_company_wiki")
      .update({ status: existing?.markdown ? "ready" : "failed" })
      .eq("company_profile_id", companyProfileId);
    return;
  }

  // Append a deterministic, clickable "Sources" section for the links in the data room
  // (entries added by URL). Built in code, not by the model: LLMs mangle long URLs, and
  // these source_urls are already http(s)-validated (assertSafeUrl at ingest). The URL is
  // wrapped in <> (CommonMark) so any special character survives, and brackets are stripped
  // from the label so the link syntax can't break. The wiki row summary stays the model's
  // first line (the Sources list is an appendix, not the gist).
  const linkDocs = docs.filter((d) => d.sourceUrl);
  const sourcesSection = linkDocs.length
    ? `\n\n## Sources\n${linkDocs
        .map((d) => {
          const label = (d.filename?.trim() || d.sourceUrl || "Link").replace(/[[\]]/g, "");
          const gist = d.summary?.replace(/\s+/g, " ").trim();
          return `- [${label}](<${d.sourceUrl}>)${gist ? `: ${gist}` : ""}`;
        })
        .join("\n")}`
    : "";
  const finalMarkdown = `${markdown}${sourcesSection}`;

  await svc.from("clarity_company_wiki").upsert(
    {
      company_profile_id: companyProfileId,
      markdown: finalMarkdown,
      summary: firstLine(markdown) || null,
      status: "ready",
    },
    { onConflict: "company_profile_id" },
  );
}
