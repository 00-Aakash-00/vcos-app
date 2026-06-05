// LlamaParse client (api.cloud.llamaindex.ai, v1 REST). Turns a pitch deck
// (PDF / PPTX / Keynote / DOCX — LlamaParse ingests them natively) into clean
// Markdown for the Groq extraction stage. We use the AGENTIC tier by default
// (full OCR + chart/diagram/vision understanding done server-side — so we never
// run our own vision model). Async: upload -> poll -> fetch markdown. Quality is
// the priority; cost/latency are not (per product direction).

const BASE = "https://api.cloud.llamaindex.ai";

// parse_page_with_agent = "agentic" (premium). Dial up to
// parse_page_with_layout_agent ("agentic_plus") via env for max positional fidelity.
const MODE = process.env.LLAMAPARSE_MODE ?? "parse_page_with_agent";

const DECK_INSTRUCTION =
  "This is a startup pitch deck. Preserve every section heading and slide title. " +
  "Convert charts and graphs into Markdown tables of their underlying data points, " +
  "with axis labels and units. Transcribe all metrics exactly as written (ARR, MRR, " +
  "growth %, CAC, LTV, TAM/SAM/SOM, runway, raise amount, valuation, headcount, dates). " +
  "Describe diagrams and flowcharts in prose, plus a Mermaid code block when helpful. " +
  "Keep logos and images as descriptive alt-text. Do not summarize, infer, or omit any slide.";

function apiKey(): string {
  const key = process.env.LLAMA_CLOUD_API_KEY;
  if (!key) throw new Error("LLAMA_CLOUD_API_KEY is not configured.");
  return key;
}

export type LlamaParseStatus = "PENDING" | "SUCCESS" | "ERROR" | "CANCELED" | string;

// Upload a document and start an agentic parse job. Returns the job id. `instruction`
// is the LlamaParse `parsing_instruction`; it defaults to the pitch-deck wording so
// the inbound deck pipeline (the other caller) is unchanged, while the clarity data
// room can pass a per-document-type instruction (cap table / financials / legal).
export async function startParseJob(
  bytes: Buffer | Uint8Array,
  filename: string,
  contentType: string,
  instruction: string = DECK_INSTRUCTION,
): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([bytes as unknown as BlobPart], { type: contentType }), filename);
  form.append("parse_mode", MODE);
  form.append("result_type", "markdown");
  form.append("high_res_ocr", "true");
  form.append("adaptive_long_table", "true");
  form.append("outlined_table_extraction", "true");
  form.append("output_tables_as_HTML", "true");
  form.append("parsing_instruction", instruction);

  const res = await fetch(`${BASE}/api/v1/parsing/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`LlamaParse upload failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as { id?: string; status?: string };
  if (!json.id) throw new Error(`LlamaParse upload returned no job id: ${JSON.stringify(json)}`);
  return json.id;
}

export async function getParseStatus(jobId: string): Promise<LlamaParseStatus> {
  const res = await fetch(`${BASE}/api/v1/parsing/job/${jobId}`, {
    headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`LlamaParse status failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as { status?: string };
  return json.status ?? "PENDING";
}

// Fetch the Markdown result. Call only after status === "SUCCESS". LlamaParse
// deletes results ~48h after completion, so the caller must persist immediately.
export async function getParseMarkdown(jobId: string): Promise<string> {
  const res = await fetch(`${BASE}/api/v1/parsing/job/${jobId}/result/markdown`, {
    headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`LlamaParse result failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as { markdown?: string };
  return json.markdown ?? "";
}
