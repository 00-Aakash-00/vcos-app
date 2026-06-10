// Normalize the fancy Unicode dashes LLMs love to emit (em/en dash, figure &
// non-breaking hyphens, minus sign) to plain ASCII, per the brand's "no em dashes"
// rule. Em/horizontal-bar become ", " (punctuation); the rest become "-".

const EM = /[—―]/g; // em dash, horizontal bar
const HYPHENS = /[‐‑‒–−]/g; // hyphen, NB-hyphen, figure dash, en dash, minus

export function cleanDashes(s: string): string {
  return s.replace(EM, ", ").replace(HYPHENS, "-");
}

// ---------------------------------------------------------------------------
// Tool-call / agent-transcript scrubbing.
//
// gpt-oss (Groq, harmony format) intermittently leaks machine artifacts into its
// free TEXT output, and the DD engine's internal evidence digest can leak through a
// fallback. None of it must ever reach the UI. The three artifact classes:
//   1. The internal evidence-digest line from dd/subagent.ts digestSteps():
//        "[read_document] -> {...}"  /  "[web_search] → [{...}]"
//   2. A raw tool call the model emitted AS TEXT (its harmony "commentary" channel
//      leaking), e.g.  { "tool": "web_search", "arguments": { "query": "..." } }
//      or  {"name":"...","arguments":{...}}  or  {"tool_calls":[...]}.
//   3. Harmony control tokens / routing preambles: <|channel|>, <|message|>,
//      "to=functions.web_search", etc.
//
// This scrubber is deliberately CONSERVATIVE: it strips only artifacts that are
// unmistakably tool-call/transcript shaped, leaving real prose, markdown, tables,
// and legitimately quoted values intact. It is idempotent (safe to run twice, and
// safe at both generation/storage time and render time).
// ---------------------------------------------------------------------------

// Harmony control tokens like <|channel|>, <|start|>, <|message|>, <|end|>.
const HARMONY_TOKEN = /<\|[^|>]*\|>/g;
// Harmony tool-routing preamble lines, e.g. "commentary to=functions.web_search json".
const HARMONY_ROUTING =
  /^[ \t>*-]*(?:assistant|commentary|analysis|final)?\s*to=functions\.[\w.-]+.*$/gim;

// The engine's ACTUAL tool names (see lib/clarity/tools.ts + lib/clarity/chat/tools.ts).
// The transcript scrubber is anchored to exactly these so a brand-encouraged
// transformation line like "[LTV] -> [CAC] ratio is 4.1x" is never mistaken for a
// tool transcript and deleted.
const TOOL_NAMES =
  "read_document|read_table|web_search|get_page_contents|find_competitors|run_python|search_documents|read_dd_report|read_valuations";
// A line that opens an evidence-digest transcript entry: "[read_document] -> ..."
// (also → and =>), with an optional markdown list/quote prefix.
const TRANSCRIPT_HEAD = new RegExp(`^[ \\t>*-]*\\[(?:${TOOL_NAMES})\\]\\s*(?:->|→|=>)\\s*`, "i");

// Top-level keys that mark a JSON object as a leaked tool call (vs. legitimate data).
const TOOLCALL_KEY =
  /"(?:tool|tool_name|name|function|recipient|arguments|parameters|tool_call|tool_calls)"\s*:/;
// A name-like key whose value is a bare tool-style identifier (e.g. {"name":"web_search"}).
const NAME_TO_BAREWORD =
  /"(?:tool|tool_name|name|function|recipient)"\s*:\s*"[a-z][a-z0-9_.]{1,40}"/;

function looksLikeToolCall(snippet: string): boolean {
  const explicit = /"(?:tool_call|tool_calls)"\s*:/.test(snippet);
  const hasName = /"(?:tool|tool_name|name|function|recipient)"\s*:/.test(snippet);
  const hasArgs = /"(?:arguments|parameters)"\s*:/.test(snippet);
  return explicit || (hasName && hasArgs) || NAME_TO_BAREWORD.test(snippet);
}

// Index of the bracket that closes the one opened at `start` (string-aware), or -1 when
// the block is unbalanced (e.g. a token-capped, truncated leak that runs to EOF).
function matchBracket(s: string, start: number): number {
  const open = s[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

// Single pass that removes, from a code-free string:
//   - evidence-digest transcript entries "[tool] -> ..." (JSON payload consumed whole,
//     across newlines, even if truncated to EOF; bare-string payload: just its line),
//   - standalone leaked tool-call JSON objects/arrays (balanced or truncated-at-EOF).
// Handling "[tool] -> {json}" as ONE unit means no orphaned "[tool] ->" prefix is left.
function stripTranscriptsAndToolCalls(s: string): string {
  let out = "";
  let i = 0;
  const n = s.length;
  while (i < n) {
    if (i === 0 || s[i - 1] === "\n") {
      const m = TRANSCRIPT_HEAD.exec(s.slice(i, i + 256));
      if (m) {
        const payloadAt = i + m[0].length;
        const pch = s[payloadAt];
        if (pch === "{" || pch === "[") {
          const end = matchBracket(s, payloadAt);
          i = end > payloadAt ? end + 1 : n; // balanced -> after close; truncated -> EOF
        } else {
          const nl = s.indexOf("\n", i); // bare payload: drop only this line
          i = nl === -1 ? n : nl + 1;
        }
        continue;
      }
    }
    const ch = s[i];
    if (ch === "{" || ch === "[") {
      const head = s.slice(i, i + 4000);
      if (TOOLCALL_KEY.test(head) && looksLikeToolCall(head)) {
        const end = matchBracket(s, i);
        i = end > i ? end + 1 : n; // balanced -> drop block; truncated tail -> drop to EOF
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

// Strip tool-call / transcript / harmony artifacts from model free text. Markdown-aware:
// fenced ``` blocks and inline `code` spans are protected so legitimate JSON/code samples
// and tool-name mentions (`web_search`) survive. Idempotent (safe at storage AND render).
export function sanitizeModelText(input: string | null | undefined): string {
  if (!input) return "";
  let s = input.replace(HARMONY_TOKEN, "").replace(HARMONY_ROUTING, "");

  // Protect code regions from the tool-call scan with a sentinel built at runtime
  // (a NUL, which never occurs in model text); no literal control char in the source.
  const sep = String.fromCharCode(0);
  const code: string[] = [];
  const stash = (m: string) => `${sep}${code.push(m) - 1}${sep}`;
  s = s.replace(/```[\s\S]*?```/g, stash).replace(/`[^`\n]+`/g, stash);

  s = stripTranscriptsAndToolCalls(s);

  s = s.replace(new RegExp(`${sep}(\\d+)${sep}`, "g"), (_, k) => code[Number(k)] ?? "");
  s = s.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

// Recursively clean every string in a JSON-shaped value (report / findings objects).
// Normalizes dashes and scrubs any leaked tool-call / transcript artifacts.
export function cleanDeep<T>(value: T): T {
  if (typeof value === "string") return sanitizeModelText(cleanDashes(value)) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = cleanDeep(v);
    return out as T;
  }
  return value;
}
