"use client";

import { Bot, Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Modal } from "@/components/ui/modal";
import { monoFont } from "@/lib/brand-styles";
import { CodeBlock } from "./code-block";

// The public intake endpoint. Falls back to the production app URL so the guide is
// never blank in environments without the env var set.
const ENDPOINT = `${process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.vcosai.com"}/api/intake`;

type Lang = "html" | "curl" | "python" | "node" | "nextjs" | "react";

const LANGS: { id: Lang; label: string }[] = [
  { id: "html", label: "HTML" },
  { id: "curl", label: "cURL" },
  { id: "python", label: "Python" },
  { id: "node", label: "Node.js" },
  { id: "nextjs", label: "Next.js" },
  { id: "react", label: "React" },
];

// Snippets are built from line arrays (joined with \n) to avoid template-literal
// escaping headaches with the inner backticks / ${} in the server examples.
function snippet(lang: Lang, key: string): string {
  switch (lang) {
    case "html":
      // Client-side form. The key is visible in page source - fine for a
      // write-only intake key, but the Next.js tab shows the safer proxy pattern.
      return [
        `<form action="${ENDPOINT}" method="post" enctype="multipart/form-data">`,
        `  <input type="hidden" name="api_key" value="${key}" />`,
        `  <input type="hidden" name="source" value="website" />`,
        ``,
        `  <!-- required -->`,
        `  <input type="text" name="company_name" placeholder="Company name" required />`,
        ``,
        `  <!-- optional -->`,
        `  <input type="url" name="website" placeholder="Website" />`,
        `  <input type="email" name="email" placeholder="Your email" />`,
        `  <textarea name="message" placeholder="What are you building?"></textarea>`,
        `  <input type="file" name="deck" accept=".pdf,.ppt,.pptx,.key,.doc,.docx" />`,
        ``,
        `  <!-- any extra field is captured automatically -->`,
        `  <input type="text" name="stage" placeholder="Stage (e.g. Pre-seed)" />`,
        `  <input type="text" name="raising" placeholder="Amount raising" />`,
        ``,
        `  <button type="submit">Submit pitch</button>`,
        `</form>`,
      ].join("\n");
    case "curl":
      return [
        `curl -X POST "${ENDPOINT}" \\`,
        `  -H "Authorization: Bearer ${key}" \\`,
        `  -F "company_name=Acme Robotics" \\`,
        `  -F "website=https://acme.example" \\`,
        `  -F "message=Pre-seed, building warehouse automation." \\`,
        `  -F "source=api" \\`,
        `  -F "stage=Pre-seed" \\`,
        `  -F "deck=@/path/to/deck.pdf"`,
      ].join("\n");
    case "python":
      return [
        `import requests`,
        ``,
        `with open("deck.pdf", "rb") as deck:`,
        `    res = requests.post(`,
        `        "${ENDPOINT}",`,
        `        headers={"Authorization": "Bearer ${key}"},`,
        `        data={`,
        `            "company_name": "Acme Robotics",`,
        `            "website": "https://acme.example",`,
        `            "message": "Pre-seed, building warehouse automation.",`,
        `            "source": "api",`,
        `            "stage": "Pre-seed",   # any extra field is captured`,
        `        },`,
        `        files={"deck": ("deck.pdf", deck, "application/pdf")},`,
        `    )`,
        ``,
        `print(res.status_code, res.json())`,
        `# 200 {"ok": True, "id": "...", "source": "api"}`,
      ].join("\n");
    case "node":
      return [
        `import { readFile } from "node:fs/promises";`,
        ``,
        `const form = new FormData();`,
        `form.set("company_name", "Acme Robotics");`,
        `form.set("website", "https://acme.example");`,
        `form.set("message", "Pre-seed, building warehouse automation.");`,
        `form.set("source", "api");`,
        `form.set("stage", "Pre-seed"); // any extra field is captured`,
        ``,
        `const deck = await readFile("./deck.pdf");`,
        `form.set("deck", new Blob([deck], { type: "application/pdf" }), "deck.pdf");`,
        ``,
        `const res = await fetch("${ENDPOINT}", {`,
        `  method: "POST",`,
        `  headers: { Authorization: "Bearer ${key}" },`,
        `  body: form,`,
        `});`,
        `console.log(await res.json());`,
      ].join("\n");
    case "nextjs":
      // Recommended: a Route Handler holds the key in an env var, so your public
      // form posts to YOUR domain and the key is never exposed to the browser.
      return [
        `// app/api/pitch/route.ts  -  your site posts here; key stays server-side`,
        `export async function POST(req: Request) {`,
        `  const form = await req.formData(); // company_name, deck, + any fields`,
        `  form.set("source", "website");`,
        ``,
        `  const res = await fetch("${ENDPOINT}", {`,
        '    method: "POST",',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: literal code sample shown to the user
        "    headers: { Authorization: `Bearer ${process.env.VCOS_API_KEY}` },",
        `    body: form,`,
        `  });`,
        `  return Response.json(await res.json(), { status: res.status });`,
        `}`,
      ].join("\n");
    case "react":
      return [
        `// Posts to your own /api/pitch route above - the key never reaches the client.`,
        `function PitchForm() {`,
        `  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {`,
        `    e.preventDefault();`,
        `    const res = await fetch("/api/pitch", {`,
        `      method: "POST",`,
        `      body: new FormData(e.currentTarget),`,
        `    });`,
        `    const data = await res.json();`,
        `    if (data.ok) alert("Pitch submitted");`,
        `  }`,
        `  return (`,
        `    <form onSubmit={onSubmit} encType="multipart/form-data">`,
        `      <input name="company_name" placeholder="Company name" required />`,
        `      <input name="website" placeholder="Website" />`,
        `      <textarea name="message" placeholder="What are you building?" />`,
        `      <input type="file" name="deck" />`,
        `      <button type="submit">Submit pitch</button>`,
        `    </form>`,
        `  );`,
        `}`,
      ].join("\n");
  }
}

// A copy-paste prompt for AI coding tools (Cursor, Claude, v0, Copilot, ...).
// Designed per prompt-engineering best practices: an explicit role, the full
// context/contract the agent can't infer, hard security guardrails, concrete
// requirements, a reference snippet, acceptance criteria, and a "share a plan /
// ask if ambiguous" instruction so it doesn't guess the stack.
export function buildAiPrompt(key: string): string {
  return [
    `You are a senior full-stack engineer adding a "Submit your pitch" form to THIS codebase. It sends company submissions to VCOS (an AI deal-flow platform) that extracts a structured profile from the deck and details, then routes it into our deal flow.`,
    ``,
    `Work within the existing project: detect the framework and language (Next.js, React, Remix, SvelteKit, Vue/Nuxt, Astro, Rails, Django, plain HTML, etc.), reuse the site's existing components, styling, and conventions, and read enough of the codebase to fit in cleanly. If the stack or where the form should live is ambiguous, ask me first and share a short plan before writing any code.`,
    ``,
    `# API contract (fixed - do not change)`,
    `- Request: POST ${ENDPOINT} with Content-Type multipart/form-data`,
    `- Auth: header  Authorization: Bearer ${key}   <-- SECRET. See Security.`,
    `- Fields:`,
    `  - company_name : string, REQUIRED`,
    `  - deck         : file, optional (.pdf .ppt .pptx .key .doc .docx; allow up to ~25MB)`,
    `  - website      : string URL, optional`,
    `  - email        : string, optional (submitter's email)`,
    `  - name         : string, optional (submitter's name)`,
    `  - message      : string, optional (free-text pitch / summary)`,
    `  - any extra field (e.g. stage, sector, location, traction, raising, data_room_url) is captured automatically; include the ones that fit our form`,
    `- Success: 200  {"ok": true, "id": "...", "source": "website"}`,
    `- Errors : 400  {"ok": false, "error": "company_name is required."}`,
    `           401  {"ok": false, "error": "Invalid or revoked API key."}`,
    ``,
    `# Security (do this exactly)`,
    `- NEVER expose the API key in client-side code or the browser bundle.`,
    `- Store it in a server-side env var named VCOS_API_KEY (value: ${key}). Add it to .env / .env.local and the deploy environment; never commit it.`,
    `- Create a small SERVER endpoint in this app (e.g. a Next.js Route Handler, an Express route, or a serverless function) that: reads the submitted multipart form, adds the header Authorization: Bearer <VCOS_API_KEY> and a field source=website, forwards the request to ${ENDPOINT}, and returns the JSON result to the client.`,
    `- The browser form must POST to YOUR endpoint, never to VCOS directly.`,
    `- Only if this is a purely static site with no server: post directly with the key in a hidden input, and clearly warn me that the key will be public and should be moved behind a server proxy + rotated.`,
    ``,
    `# Requirements`,
    `1. An accessible, on-brand form that matches this site's design system: company name (required), website, email, a short "what are you building?" message, and a pitch-deck file picker. Add client-side validation and clear loading / success / error states.`,
    `2. The secure server proxy described above.`,
    `3. Document the VCOS_API_KEY env var setup in the README or .env.example.`,
    `4. Handle the multipart file upload correctly. A 200 means "received" (extraction runs asynchronously on our side) - show a success confirmation, not a fake "analyzed" state.`,
    `5. Production quality: typed if the project uses TypeScript, real error handling, no secrets in the client bundle, no leftover console logs.`,
    ``,
    `# Reference (server-side forward)`,
    `  const form = await req.formData();`,
    `  form.set("source", "website");`,
    `  const res = await fetch("${ENDPOINT}", {`,
    `    method: "POST",`,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal code sample inside the prompt
    "    headers: { Authorization: `Bearer ${process.env.VCOS_API_KEY}` },",
    `    body: form,`,
    `  });`,
    `  // await res.json() -> { ok, id, source }`,
    ``,
    `# Done when`,
    `- Submitting the form returns HTTP 200 with ok:true, the API key lives ONLY on the server, the UI matches the site and is accessible, file uploads work, and every error case is handled gracefully.`,
    ``,
    `First, tell me which framework you detected and your implementation plan. Then build it.`,
  ].join("\n");
}

const RESPONSES = [
  `// 200 OK`,
  `{ "ok": true, "id": "b1a2c3d4-…", "source": "website" }`,
  ``,
  `// 400 Bad Request - missing required field`,
  `{ "ok": false, "error": "company_name is required." }`,
  ``,
  `// 401 Unauthorized - bad or revoked key`,
  `{ "ok": false, "error": "Invalid or revoked API key." }`,
].join("\n");

interface FieldDef {
  name: string;
  type: string;
  required: boolean;
  desc: string;
}

const FIELDS: FieldDef[] = [
  {
    name: "company_name",
    type: "text",
    required: true,
    desc: "The company's name. Alias: company.",
  },
  {
    name: "deck",
    type: "file",
    required: false,
    desc: "Pitch deck - PDF, PPTX, PPT, Keynote, DOC. Aliases: pitch_deck, file.",
  },
  { name: "website", type: "text", required: false, desc: "Company URL. Alias: url." },
  {
    name: "message",
    type: "text",
    required: false,
    desc: "A note or pitch summary. Alias: notes.",
  },
  { name: "email", type: "text", required: false, desc: "Submitter email. Alias: contact_email." },
  { name: "name", type: "text", required: false, desc: "Submitter name. Alias: contact_name." },
  { name: "source", type: "text", required: false, desc: `"website" (default) or "api".` },
  {
    name: "…anything else",
    type: "text",
    required: false,
    desc: "Captured as a custom field on the deal and fed to the AI extractor.",
  },
];

// Compact header button: copies the full AI integration prompt to the clipboard.
// Lives at the extreme right of the guide's title row (no inline wall of text).
export function CopyAiPromptButton({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      toast("AI prompt copied", {
        description: "Paste it into Cursor, Claude, v0, or any AI tool.",
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn't copy. Try again.");
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-black/20 bg-transparent px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.97]"
      style={monoFont}
    >
      {copied ? (
        <Check size={14} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
      )}
      {copied ? "Copied" : "Copy AI prompt"}
    </button>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="block text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </span>
  );
}

// The guide content. Rendered both inside the standalone IntegrationGuide modal and
// the token-reveal modal so a freshly created key shows usable, copyable snippets.
export function GuideBody({ apiKey, scope }: { apiKey?: string; scope: "personal" | "fund" }) {
  const key = apiKey ?? "YOUR_API_KEY";
  const destination = scope === "fund" ? "this fund's Flow" : "your Flow";
  const [lang, setLang] = useState<Lang>("html");

  return (
    <div className="flex flex-col gap-7">
      <p className="text-sm leading-snug text-black/65">
        Add a form to your website so companies can submit pitches straight into {destination}. Send{" "}
        <span style={monoFont}>multipart/form-data</span> to the endpoint below with your key. We
        store the deck, extract a structured profile, and route it to {destination}. In a hurry? Hit{" "}
        <span className="text-black/70">Copy AI prompt</span> (top right) and paste it into Cursor,
        Claude, v0, or any AI tool to wire it up for you.
      </p>

      {/* Endpoint + auth */}
      <div className="flex flex-col gap-2">
        <Eyebrow>Endpoint</Eyebrow>
        <div
          className="overflow-x-auto border border-black/25 border-dashed bg-black/[0.02] px-3 py-2.5 text-sm text-black/80"
          style={monoFont}
        >
          <span className="text-black/45">POST</span> {ENDPOINT}
        </div>
        <p className="text-xs leading-snug text-black/55">
          Authenticate with <span style={monoFont}>Authorization: Bearer {key}</span> (recommended,
          server-side) or an <span style={monoFont}>api_key</span> form field for plain HTML forms.
          Keys are write-only (they can only submit pitches) and revocable. To keep a key off your
          public pages, proxy through your own backend (see the Next.js tab).
        </p>
      </div>

      {/* Request fields */}
      <div className="flex flex-col gap-2.5">
        <Eyebrow>Request fields</Eyebrow>
        <div className="overflow-x-auto border border-black/15 border-dashed">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-[0.2em] text-black/45">
                <th
                  className="border-black/15 border-b border-dashed px-3 py-2 font-normal"
                  style={monoFont}
                >
                  Field
                </th>
                <th
                  className="border-black/15 border-b border-dashed px-3 py-2 font-normal"
                  style={monoFont}
                >
                  Type
                </th>
                <th
                  className="border-black/15 border-b border-dashed px-3 py-2 font-normal"
                  style={monoFont}
                >
                  Req
                </th>
                <th
                  className="border-black/15 border-b border-dashed px-3 py-2 font-normal"
                  style={monoFont}
                >
                  Description
                </th>
              </tr>
            </thead>
            <tbody>
              {FIELDS.map((f) => (
                <tr key={f.name} className="align-top">
                  <td
                    className="whitespace-nowrap border-black/10 border-b border-dashed px-3 py-2 text-black/80"
                    style={monoFont}
                  >
                    {f.name}
                  </td>
                  <td
                    className="border-black/10 border-b border-dashed px-3 py-2 text-black/55"
                    style={monoFont}
                  >
                    {f.type}
                  </td>
                  <td className="border-black/10 border-b border-dashed px-3 py-2 text-black/55">
                    {f.required ? (
                      <span className="text-black/80" style={monoFont}>
                        yes
                      </span>
                    ) : (
                      <span className="text-black/35">no</span>
                    )}
                  </td>
                  <td className="border-black/10 border-b border-dashed px-3 py-2 text-black/65">
                    {f.desc}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs leading-snug text-black/55">
          Add any fields you like. <span style={monoFont}>stage</span>,{" "}
          <span style={monoFont}>sector</span>, <span style={monoFont}>location</span>,{" "}
          <span style={monoFont}>traction</span>, a data-room link, founder names. They're stored on
          the submission and used as grounding, so richer forms produce richer profiles.
        </p>
      </div>

      {/* Code examples - tabbed by language */}
      <div className="flex flex-col gap-2.5">
        <Eyebrow>Example request</Eyebrow>
        <div className="flex flex-wrap gap-0.5 border-black/15 border-b border-dashed">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLang(l.id)}
              className={`-mb-px border-b-2 px-3 py-2 text-[11px] uppercase tracking-[0.15em] transition-colors ${
                lang === l.id
                  ? "border-black text-black"
                  : "border-transparent text-black/40 hover:text-black/70"
              }`}
              style={monoFont}
            >
              {l.label}
            </button>
          ))}
        </div>
        <CodeBlock
          label={LANGS.find((l) => l.id === lang)?.label ?? "Code"}
          code={snippet(lang, key)}
        />
      </div>

      {/* Responses */}
      <div className="flex flex-col gap-2.5">
        <Eyebrow>Responses</Eyebrow>
        <CodeBlock label="JSON" code={RESPONSES} />
        <p className="text-xs leading-snug text-black/55">
          Submissions are acknowledged immediately; extraction runs in the background, so the deal
          appears in {destination} shortly after.
        </p>
      </div>
    </div>
  );
}

// Reused right after a key is created (token passed in) and from a standalone
// "View integration guide" link (apiKey omitted => YOUR_API_KEY placeholder).
export function IntegrationGuide({
  open,
  onClose,
  apiKey,
  scope,
}: {
  open: boolean;
  onClose: () => void;
  apiKey?: string;
  scope: "personal" | "fund";
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Integration guide"
      eyebrow="VCOS / API"
      widthClassName="max-w-4xl"
      headerAction={<CopyAiPromptButton prompt={buildAiPrompt(apiKey ?? "YOUR_API_KEY")} />}
    >
      <GuideBody apiKey={apiKey} scope={scope} />
    </Modal>
  );
}
