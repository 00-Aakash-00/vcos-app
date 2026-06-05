// Verifies the multi-format data-room ingestion: the routing/typing heuristics
// (pure) and the E2B/pandas tabular extractor (xlsx multi-sheet, csv, row caps).
// Run from the repo root: `pnpm dlx tsx scripts/clarity-ingestion-eval.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { detectStrategy, detectDocType } = await import("../src/lib/clarity/documents/doc-types.ts");
const { parseTabularInE2B } = await import("../src/lib/clarity/documents/tabular.ts");
const { runPython } = await import("../src/lib/clarity/e2b.ts");

let pass = 0;
let fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}: got ${JSON.stringify(got)}${ok ? "" : ` want ${JSON.stringify(want)}`}`,
  );
  ok ? pass++ : fail++;
}
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

// ---- A. Parse-strategy routing ----
eq("strategy .xlsx", detectStrategy("Cap Table.xlsx", ""), "tabular");
eq("strategy .csv", detectStrategy("references.csv", ""), "tabular");
eq("strategy .md", detectStrategy("notes.md", ""), "text");
eq("strategy .pdf", detectStrategy("deck.pdf", ""), "rich");
eq("strategy .png", detectStrategy("metrics.png", ""), "rich");
eq("strategy .zip", detectStrategy("dataroom.zip", ""), "rejected");
eq("strategy .mp4", detectStrategy("demo.mp4", ""), "rejected");
eq("strategy csv by content-type", detectStrategy("export", "text/csv"), "tabular");
eq(
  "strategy xlsx by content-type",
  detectStrategy("file", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
  "tabular",
);
eq("strategy unknown -> rich", detectStrategy("contract", "application/octet-stream"), "rich");

// ---- B. Doc-type detection ----
eq("type cap table", detectDocType("Cap Table v3.xlsx"), "cap_table");
eq("type financial model", detectDocType("Financial Model.xlsx"), "financials");
eq("type Q3 financials", detectDocType("Q3 Financials.pdf"), "financials");
eq("type SAFE", detectDocType("SAFE - YC.pdf"), "legal");
eq("type board minutes", detectDocType("Board Minutes.docx"), "legal");
eq("type pitch deck", detectDocType("Pitch Deck.pdf"), "pitch_deck");
eq("type customer refs", detectDocType("Customer References.csv"), "customers");
eq("type market research", detectDocType("Market Research 2026.pdf"), "market_research");
eq("type pptx fallback", detectDocType("Acme.pptx"), "pitch_deck");
eq("type unknown -> other", detectDocType("scan001.pdf"), "other");

// ---- C. CSV extraction (exact cells) ----
const csv = "Holder,Shares,FD %\nFounders,7000000,70\nESOP,1500000,15\nSeed,1500000,15\n";
const csvRes = await parseTabularInE2B(Buffer.from(csv, "utf8"), "captable.csv");
eq("csv sheets", csvRes.structured.sheets.length, 1);
eq("csv sheet name", csvRes.structured.sheets[0].name, "Sheet1");
eq("csv n_rows", csvRes.structured.sheets[0].n_rows, 4);
eq("csv header row", csvRes.structured.sheets[0].rows[0], ["Holder", "Shares", "FD %"]);
eq("csv founders row", csvRes.structured.sheets[0].rows[1], ["Founders", "7000000", "70"]);
ok_("csv markdown has value", csvRes.markdown.includes("7000000"), csvRes.markdown.slice(0, 120));

// ---- D. XLSX multi-sheet (build a fixture in E2B, then extract it) ----
const buildXlsx = `
import base64, io, importlib.util, subprocess, sys
if importlib.util.find_spec("openpyxl") is None:
    subprocess.run([sys.executable,"-m","pip","install","-q","openpyxl"], check=False)
import openpyxl
wb = openpyxl.Workbook()
s1 = wb.active; s1.title = "CapTable"
s1.append(["Holder","FD %"]); s1.append(["Founders",70]); s1.append(["ESOP",15])
s2 = wb.create_sheet("Financials")
s2.append(["Metric","2025"]); s2.append(["ARR",1200000]); s2.append(["Net Burn",-450000])
buf = io.BytesIO(); wb.save(buf)
print(base64.b64encode(buf.getvalue()).decode())
`.trim();
const built = await runPython(buildXlsx, { timeoutMs: 120_000 });
const b64 = built.stdout.trim().split("\n").filter(Boolean).at(-1) ?? "";
ok_("xlsx fixture built", b64.length > 100, built.stderr || built.error || "no output");
const xlsx = Buffer.from(b64, "base64");
const xRes = await parseTabularInE2B(xlsx, "model.xlsx");
eq("xlsx sheets", xRes.structured.sheets.length, 2);
eq("xlsx sheet names", xRes.structured.sheets.map((s) => s.name).sort(), [
  "CapTable",
  "Financials",
]);
const cap = xRes.structured.sheets.find((s) => s.name === "CapTable");
const fin = xRes.structured.sheets.find((s) => s.name === "Financials");
eq("xlsx CapTable rows", cap?.n_rows, 3);
eq("xlsx CapTable founders", cap?.rows[1], ["Founders", "70"]);
ok_(
  "xlsx ARR exact value",
  JSON.stringify(fin?.rows).includes("1200000"),
  JSON.stringify(fin?.rows),
);
ok_(
  "xlsx negative burn preserved",
  JSON.stringify(fin?.rows).includes("-450000"),
  JSON.stringify(fin?.rows),
);

// ---- E. Large CSV: row cap + truncated flag ----
const bigCsv = Array.from({ length: 600 }, (_, i) => `row${i},${i}`).join("\n");
const bigRes = await parseTabularInE2B(Buffer.from(bigCsv, "utf8"), "accounts.csv");
eq("big csv n_rows", bigRes.structured.sheets[0].n_rows, 600);
eq("big csv rows capped", bigRes.structured.sheets[0].rows.length, 500);
eq("big csv truncated", bigRes.structured.sheets[0].truncated, true);

// ---- F. Messy real-world xlsx: merged banner, header not at row 0, percent + date
//        formats, a formula with no cached value, a hidden sheet, an empty sheet. ----
const messyBuild = `
import base64, io, datetime, importlib.util, subprocess, sys
if importlib.util.find_spec("openpyxl") is None:
    subprocess.run([sys.executable,"-m","pip","install","-q","openpyxl"],check=False)
import openpyxl
wb=openpyxl.Workbook(); ws=wb.active; ws.title="Cap Table"
ws.merge_cells("A1:E1"); ws["A1"]="Northwind Capitalization (as of 2025-03-31)"
ws["A3"]="Holder"; ws["B3"]="Security"; ws["C3"]="Shares"; ws["D3"]="Price"; ws["E3"]="FD %"
data=[("Founders","Common",7000000,0.001,0.583),("Seed SAFE","SAFE",1500000,None,0.125),("Series A","Preferred",2000000,1.25,0.167)]
r=4
for h,s,sh,p,fd in data:
    ws.cell(r,1,h); ws.cell(r,2,s); ws.cell(r,3,sh)
    if p is not None: ws.cell(r,4,p)
    c=ws.cell(r,5,fd); c.number_format="0.0%"; r+=1
m=wb.create_sheet("Model"); m["A1"]="Metric"; m["B1"]="2025"; m["A2"]="Revenue"; m["B2"]=1200000
m["A3"]="Growth"; m["B3"]="=B2/600000-1"
m["A4"]="As of"; dc=m["B4"]; dc.value=datetime.datetime(2025,3,31); dc.number_format="yyyy-mm-dd"
n=wb.create_sheet("Notes"); n.sheet_state="hidden"; n["A1"]="Confidential assumptions"
wb.create_sheet("Blank")
buf=io.BytesIO(); wb.save(buf); print(base64.b64encode(buf.getvalue()).decode())
`.trim();
const mb = await runPython(messyBuild, { timeoutMs: 120_000 });
const mb64 = mb.stdout.trim().split("\n").filter(Boolean).at(-1) ?? "";
const messy = await parseTabularInE2B(Buffer.from(mb64, "base64"), "Cap Table.xlsx");
const ms = (n: string) => messy.structured.sheets.find((s) => s.name === n);
eq("messy: blank sheet skipped", ms("Blank"), undefined);
eq("messy: notes sheet hidden", ms("Notes")?.hidden, true);
ok_("messy: percent rendered 58.3%", JSON.stringify(ms("Cap Table")?.rows).includes("58.3%"));
ok_("messy: formula fallback", JSON.stringify(ms("Model")?.rows).includes("=B2/600000-1"));
ok_("messy: real date ISO", JSON.stringify(ms("Model")?.rows).includes("2025-03-31"));
ok_(
  "messy: merged banner preserved",
  JSON.stringify(ms("Cap Table")?.rows).includes("Capitalization"),
);
ok_(
  "messy: markdown header is real header",
  /\| Holder \| Security \| Shares/.test(messy.markdown),
);

// ---- G. read_table tool surfaces the exact cells to the agents ----
const { makeReadTableTool } = await import("../src/lib/clarity/tools.ts");
// biome-ignore lint/suspicious/noExplicitAny: minimal DocEntry stub for the tool test
const docsMap = new Map<string, any>([
  [
    "doc-1",
    {
      filename: "Cap Table.xlsx",
      kind: "data_room",
      docType: "cap_table",
      markdown: messy.markdown,
      structured: messy.structured,
    },
  ],
]);
// biome-ignore lint/suspicious/noExplicitAny: tool().execute typing in a script
const rt = makeReadTableTool(docsMap) as any;
const allSheets = await rt.execute({ documentId: "doc-1" }, { toolCallId: "t1", messages: [] });
ok_(
  "read_table returns every sheet",
  Array.isArray(allSheets.sheets) && allSheets.sheets.length === 3,
);
ok_(
  "read_table includes guidance",
  typeof allSheets.guidance === "string" && allSheets.guidance.length > 20,
);
const oneSheet = await rt.execute(
  { documentId: "doc-1", sheet: "Model" },
  { toolCallId: "t2", messages: [] },
);
ok_(
  "read_table single sheet has exact value",
  JSON.stringify(oneSheet.sheets[0].rows).includes("1200000"),
);
const missing = await rt.execute({ documentId: "nope" }, { toolCallId: "t3", messages: [] });
ok_("read_table unknown id errors cleanly", typeof missing.error === "string");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
