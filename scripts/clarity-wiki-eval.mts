// Verifies AI document understanding end to end against the real DB + Groq:
//   - enrichClarityDocument classifies from CONTENT (overriding a wrong filename
//     guess), writes a summary + key points, and flips analysis_status to 'done'.
//   - a user-pinned type (doc_type_source='user') is NOT reclassified by the AI.
//   - rebuildCompanyWiki compiles a sectioned, source-attributed company wiki.
// Seeds a temp company_profiles row + two docs, asserts, then cascade-deletes it.
// Run from the repo root: `pnpm dlx tsx scripts/clarity-wiki-eval.mts`.

import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { enrichClarityDocument, rebuildCompanyWiki } = await import(
  "../src/lib/clarity/documents/enrich.ts"
);
const { createServiceClient } = await import("../src/lib/supabase/service.ts");

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const svc = createServiceClient();

const FINANCIALS = `# Northwind Labs - Q3 2025 Financial Summary
Annual recurring revenue (ARR): $4.2M, up from $2.1M a year ago (100% YoY growth).
Gross margin: 78%. Net monthly burn: $310,000. Cash on hand: $6.1M. Runway: ~19 months.
Headcount: 28. CAC payback: 11 months. Net revenue retention: 124%. Top customer: 9% of ARR.`;

const LEGAL_ISH = `# Northwind Labs - SAFE and financing note
Financing terms: post-money SAFE, valuation cap $30M, discount 20%, pro-rata rights for the lead.
Context figures referenced: ARR $4.2M, net burn $310k per month.`;

// ---- seed ----
// Reuse an existing profile's scope (a profile must belong to exactly one
// user_id OR fund_id); the temp row is its own id and is deleted at the end.
const { data: scope } = await svc
  .from("company_profiles")
  .select("user_id, fund_id")
  .limit(1)
  .single();
if (!scope) {
  console.error("No existing company_profiles row to borrow a scope from.");
  process.exit(1);
}
const { data: profile, error: pErr } = await svc
  .from("company_profiles")
  .insert({
    company_name: "Northwind Labs (wiki-eval temp)",
    status: "diligence",
    stage: "seed",
    elevator_pitch: "AI workflow automation for mid-market logistics teams.",
    industry: "Logistics software",
    business_model: "B2B SaaS",
    user_id: scope.user_id,
    fund_id: scope.fund_id,
  })
  .select("id")
  .single();
if (pErr || !profile) {
  console.error("Could not seed profile:", pErr?.message);
  process.exit(1);
}
const profileId = profile.id;

async function seedDoc(filename: string, markdown: string, docType: string, source: string) {
  const { data } = await svc
    .from("clarity_documents")
    .insert({
      company_profile_id: profileId,
      kind: "data_room",
      filename,
      content_type: "text/plain",
      content_length: markdown.length,
      parse_status: "parsed",
      markdown,
      doc_type: docType,
      doc_type_source: source,
      analysis_status: "pending",
      source: "upload",
    })
    .select("id")
    .single();
  return data?.id as string;
}

try {
  // Doc A: filename heuristic says "other"; content is clearly financials.
  const docA = await seedDoc("appendix-3.txt", FINANCIALS, "other", "heuristic");
  // Doc B: user has pinned it as "legal"; content is financials-leaning.
  const docB = await seedDoc("side-letter.txt", LEGAL_ISH, "legal", "user");
  ok("seed two docs", !!docA && !!docB);

  // ---- enrich ----
  await enrichClarityDocument(docA);
  await enrichClarityDocument(docB);

  const { data: a } = await svc
    .from("clarity_documents")
    .select("doc_type, doc_type_source, analysis_status, summary, analysis")
    .eq("id", docA)
    .single();
  const { data: b } = await svc
    .from("clarity_documents")
    .select("doc_type, doc_type_source, analysis_status, summary")
    .eq("id", docB)
    .single();

  const aAnalysis = (a?.analysis ?? {}) as { key_points?: string[] };
  console.log(`  docA -> type=${a?.doc_type} src=${a?.doc_type_source} summary="${a?.summary}"`);
  console.log(`  docB -> type=${b?.doc_type} src=${b?.doc_type_source} summary="${b?.summary}"`);

  ok("docA enriched (analysis_status=done)", a?.analysis_status === "done");
  ok("docA has a summary", !!a?.summary && a.summary.length > 10);
  ok("docA has key points", (aAnalysis.key_points?.length ?? 0) >= 2);
  ok("docA reclassified by AI (source=ai)", a?.doc_type_source === "ai");
  ok(
    "docA classified from content as financials",
    a?.doc_type === "financials",
    `got ${a?.doc_type}`,
  );

  ok("docB enriched (analysis_status=done)", b?.analysis_status === "done");
  ok("docB still summarized", !!b?.summary && b.summary.length > 10);
  ok("docB user-pin NOT reclassified (type=legal)", b?.doc_type === "legal", `got ${b?.doc_type}`);
  ok("docB source stays user", b?.doc_type_source === "user");

  // ---- wiki ----
  await rebuildCompanyWiki(profileId);
  const { data: wiki } = await svc
    .from("clarity_company_wiki")
    .select("markdown, status, summary")
    .eq("company_profile_id", profileId)
    .single();
  const md = (wiki?.markdown ?? "").toLowerCase();
  console.log(`\n----- wiki (status=${wiki?.status}) -----\n${wiki?.markdown ?? "(none)"}\n-----`);

  ok("wiki status=ready", wiki?.status === "ready");
  ok("wiki has Overview section", md.includes("overview"));
  ok("wiki has Data room section", md.includes("data room"));
  ok("wiki has What we know section", md.includes("what we know"));
  ok("wiki has Open questions section", md.includes("open question"));
  ok("wiki has Flags section", md.includes("flag"));
  ok(
    "wiki attributes a source document",
    md.includes("appendix-3.txt") || md.includes("side-letter.txt"),
  );
  ok("wiki grounds a real figure (ARR 4.2)", md.includes("4.2"));

  // ---- the wiki + per-doc summaries actually reach the DD agents ----
  const { loadRunContext } = await import("../src/lib/clarity/dd/context.ts");
  const { data: ddRun } = await svc
    .from("dd_runs")
    .insert({ company_profile_id: profileId, status: "queued" })
    .select("id")
    .single();
  const ctx = ddRun ? await loadRunContext(ddRun.id) : null;
  ok("loadRunContext built", !!ctx);
  ok(
    "companyContext carries the compiled wiki",
    !!ctx && ctx.companyContext.includes("COMPANY KNOWLEDGE BASE"),
  );
  const docEntry = ctx ? [...ctx.docs.values()].find((d) => d.summary) : null;
  ok("DocEntry carries a per-doc summary (read_document header)", !!docEntry?.summary);

  // ---- empty-content doc -> 'done' no-op (never crashes, never 'failed') ----
  const emptyId = await seedDoc("blank.txt", "   ", "other", "heuristic");
  await enrichClarityDocument(emptyId);
  const { data: blank } = await svc
    .from("clarity_documents")
    .select("analysis_status, summary")
    .eq("id", emptyId)
    .single();
  ok("empty doc -> analysis_status done (graceful no-op)", blank?.analysis_status === "done");
  ok("empty doc -> no fabricated summary", !blank?.summary);
} finally {
  // Cascade-deletes clarity_documents + clarity_company_wiki via the FK.
  await svc.from("company_profiles").delete().eq("id", profileId);
  console.log("\ncleaned up temp profile");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
