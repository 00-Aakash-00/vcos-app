// Fixture-12 contract: a VCOS-drafted term sheet, re-read by the analysis
// pipeline, must benchmark clean (zero red flags, zero cautions). Uses the
// latest issued sheet's authored document. Run:
//   pnpm dlx tsx scripts/terms-draft-roundtrip.mts
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { createClient } = await import("@supabase/supabase-js");
const svc = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
);
const { data: sheet } = await svc
  .from("term_sheets")
  .select("id, title, document_markdown")
  .eq("side", "issued")
  .not("document_markdown", "is", null)
  .order("created_at", { ascending: false })
  .limit(1)
  .maybeSingle();
if (!sheet?.document_markdown) {
  console.log("FAIL: no issued sheet with an authored document found");
  process.exit(1);
}
console.log(`Round-tripping: ${sheet.title}`);
const { extractTermSheet } = await import("../src/lib/terms/extract.ts");
const { benchmarkTermSheet, summarizeTermSheet } = await import("../src/lib/terms/benchmark.ts");
const { verified } = await extractTermSheet(sheet.document_markdown);
const records = benchmarkTermSheet(verified);
const summary = summarizeTermSheet(records);
let fail = 0;
const flagged = records.filter((r) => r.severity === "red_flag" || r.severity === "caution");
for (const f of flagged) {
  console.log(`FAIL ${f.clauseKey}: ${f.severity} (${JSON.stringify(f.normalized)})`);
  fail++;
}
console.log(
  `verdict=${summary.verdict} red_flags=${summary.flags.red_flag} cautions=${summary.flags.caution}`,
);
if (summary.flags.red_flag === 0 && summary.flags.caution === 0) {
  console.log("PASS: drafted sheet re-analyzes clean (fixture-12 contract exceeded)");
} else {
  fail++;
}
process.exit(fail > 0 ? 1 : 0);
