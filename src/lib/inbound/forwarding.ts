import { type ParsedAddress, parseEmailAddress } from "./mailbox";

// Deterministic reconstruction of the forwarding chain (Person1 -> Person2 -> ...
// -> us). This is CODE, never the LLM: who-sent-what is a structural fact that
// must come from headers and quoted blocks, not be hallucinated (Karpathy:
// validate structural facts deterministically). The LLM may later only *label*
// roles it can't infer, as low-confidence.

export type ChainRole = "sender" | "forwarder" | "original";

export interface ChainHop {
  name: string | null;
  email: string;
  role: ChainRole;
}

// Matches the quoted-attribution lines Gmail/Outlook/Apple Mail insert when a
// message is forwarded or replied to:
//   "From: Jane Doe <jane@x.com>"
//   "On Mon, Jan 1, 2026 at 9:00 AM Jane Doe <jane@x.com> wrote:"
const FROM_LINE = /^\s*(?:[*>\s]*)from:\s*(.+)$/gim;
// A reply attribution line ("On <date> <Name> <email> wrote:") — the address sits
// BEFORE "wrote:". We match the whole line, then pull the address out of it.
const ON_WROTE = /\bon\b[^\n]{1,260}?\bwrote\b\s*:?/gi;
const ANGLE_ADDR = /([^<>\n]*?)<\s*([^<>@\s]+@[^<>\s]+)\s*>/;
const BARE_ADDR = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;
// Date/time tokens that can cling to the front of a name pulled from an attribution.
const NAME_LEADING_NOISE = /^(?:am|pm|gmt|utc|at|on|wrote|[\d:.\s,/-]+)+\s*/i;

// Extract a {name, email} from an arbitrary attribution segment (handles the
// "...Carol Connector <carol@x>..." shape where the name precedes the address).
function addressIn(segment: string): ParsedAddress | null {
  const angle = segment.match(ANGLE_ADDR);
  if (angle) {
    const rawName = angle[1].replace(/["']/g, "").trim();
    const tail = rawName.match(/([A-Za-z][\w'.-]*(?:\s+[A-Za-z][\w'.-]*){0,3})$/);
    const name = (tail ? tail[1] : rawName).replace(NAME_LEADING_NOISE, "").trim();
    return { name: name || null, email: angle[2].trim().toLowerCase() };
  }
  const bare = segment.match(BARE_ADDR);
  if (bare) return { name: null, email: bare[1].toLowerCase() };
  return null;
}

function pushUnique(hops: ChainHop[], addr: ParsedAddress | null, role: ChainRole) {
  if (!addr?.email?.includes("@")) return;
  if (hops.some((h) => h.email === addr.email)) return;
  hops.push({ name: addr.name, email: addr.email, role });
}

// Reconstruct the chain from the immediate sender + any quoted "From:"/"On ...
// wrote:" attributions found in the plain-text body. Returns oldest -> newest
// (the immediate sender, role 'sender', is last). When nothing is quoted, the
// chain is just the single sender.
export function reconstructChain(opts: {
  fromName: string | null;
  fromEmail: string;
  bodyText: string | null;
  bodyHtml: string | null;
}): ChainHop[] {
  const body = opts.bodyText?.trim() ? opts.bodyText : stripHtml(opts.bodyHtml ?? "");

  // Collect quoted attributions in the order they appear in the body. Forwarded
  // mail quotes the *older* hops below the newer ones, so first-seen ~ newer;
  // we reverse at the end to get oldest -> newest.
  const quoted: ChainHop[] = [];
  for (const m of body.matchAll(FROM_LINE)) {
    pushUnique(quoted, parseEmailAddress(stripTrailingMeta(m[1])), "forwarder");
  }
  for (const m of body.matchAll(ON_WROTE)) {
    pushUnique(quoted, addressIn(m[0]), "forwarder");
  }

  const sender: ChainHop = {
    name: opts.fromName,
    email: opts.fromEmail.toLowerCase(),
    role: "sender",
  };

  // quoted are the people referenced inside the thread (older), reversed so the
  // deepest-quoted (original author) comes first. Drop any that equal the sender.
  const older = quoted.filter((h) => h.email !== sender.email).reverse();
  if (older.length > 0) {
    older[0] = { ...older[0], role: "original" };
  }

  const chain = [...older, sender];
  // De-dup by email while preserving order (the sender wins its slot).
  const seen = new Set<string>();
  const out: ChainHop[] = [];
  for (const h of chain) {
    if (seen.has(h.email)) continue;
    seen.add(h.email);
    out.push(h);
  }
  return out;
}

// Strip a trailing date/time that some clients append after the address on the
// same "From:" line (rare, but keeps parseEmailAddress clean).
function stripTrailingMeta(s: string): string {
  return s.replace(/\s{2,}.*$/, "").trim();
}

// Minimal HTML -> text for when only an HTML body is present. Not a full parser;
// enough to surface quoted "From:" lines for chain reconstruction.
//
// Exported because it is the only stripper here that preserves line breaks, which
// makes it the one usable for DISPLAY. (stripHtmlBasic in actions.ts collapses every
// newline into a space; it feeds the extractor and must stay that way.) The drawer's
// email view reuses this rather than adding a fourth stripper to the codebase.
export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/(p|div|br|tr|li|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n");
}
