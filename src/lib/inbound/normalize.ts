import { createServiceClient } from "@/lib/supabase/service";
import { safeFetch } from "./ssrf";

const BUCKET = "inbound-attachments";

// A founder may send a deck as a LINK rather than an attachment (Google Slides,
// a shared Doc, a Drive file, or a direct .pdf URL). We export/download each to
// a file and store it as a deck attachment, so it flows through the same
// LlamaParse pipeline as an attached deck. Office attachments themselves don't
// need conversion — LlamaParse ingests PPTX/Keynote/DOCX natively.

type DeckLinkKind = "gslides" | "gdocs" | "gdrive" | "pdf";
interface DeckLink {
  url: string;
  kind: DeckLinkKind;
  id?: string;
}

const PATTERNS: { kind: DeckLinkKind; re: RegExp }[] = [
  { kind: "gslides", re: /https?:\/\/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/g },
  { kind: "gdocs", re: /https?:\/\/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/g },
  { kind: "gdrive", re: /https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/g },
  { kind: "pdf", re: /https?:\/\/[^\s<>"')\]]+\.pdf\b/gi },
];

export function findDeckLinks(body: string): DeckLink[] {
  const out: DeckLink[] = [];
  const seen = new Set<string>();
  for (const { kind, re } of PATTERNS) {
    for (const m of body.matchAll(re)) {
      if (seen.has(m[0])) continue;
      seen.add(m[0]);
      out.push({ url: m[0], kind, id: m[1] });
    }
  }
  return out;
}

function exportUrl(link: DeckLink): string {
  switch (link.kind) {
    case "gslides":
      return `https://docs.google.com/presentation/d/${link.id}/export/pdf`;
    case "gdocs":
      return `https://docs.google.com/document/d/${link.id}/export?format=pdf`;
    case "gdrive":
      return `https://drive.google.com/uc?export=download&id=${link.id}`;
    default:
      return link.url;
  }
}

interface MaterializedDeck {
  bytes: Buffer;
  filename: string;
  contentType: string;
}

// Export/download a deck link to bytes. Returns null when the link isn't actually
// a deck (e.g. a Google export that returned an HTML login page because the doc
// isn't link-viewable) — those are skipped rather than fed garbage to LlamaParse.
async function materializeDeckLink(link: DeckLink): Promise<MaterializedDeck | null> {
  const res = await safeFetch(exportUrl(link), { maxBytes: 60 * 1024 * 1024, timeoutMs: 25_000 });
  if (res.status !== 200) throw new Error(`export HTTP ${res.status}`);
  const ct = res.contentType.toLowerCase();
  const looksPdf = ct.includes("pdf") || res.body.subarray(0, 5).toString("latin1") === "%PDF-";
  const looksOffice = /presentation|powerpoint|officedocument|msword/.test(ct);
  if (!looksPdf && !looksOffice) return null; // gated link / not a document
  const ext = looksPdf ? "pdf" : "pptx";
  return {
    bytes: res.body,
    filename: `${link.kind}-${link.id ?? "deck"}.${ext}`,
    contentType: looksPdf ? "application/pdf" : res.contentType || "application/octet-stream",
  };
}

// Scan a fetched message's body for deck links and store each as a queued deck
// attachment. Runs once, right after the message is fetched. Returns the count.
export async function materializeLinkDecks(messageId: string): Promise<number> {
  const db = createServiceClient();
  const { data: msg } = await db
    .from("inbound_messages")
    .select("id, user_id, fund_id, body_text, body_html")
    .eq("id", messageId)
    .single();
  if (!msg) return 0;

  const body = msg.body_text?.trim() ? msg.body_text : (msg.body_html ?? "");
  const links = findDeckLinks(body);
  const scope = msg.fund_id ? `fund/${msg.fund_id}` : `user/${msg.user_id}`;
  let count = 0;

  for (const link of links) {
    try {
      const deck = await materializeDeckLink(link);
      if (!deck) continue;
      const safe = deck.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${scope}/${messageId}/link-${count}-${safe}`;
      const up = await db.storage
        .from(BUCKET)
        .upload(path, deck.bytes, { contentType: deck.contentType, upsert: true });
      if (up.error) throw up.error;
      await db.from("inbound_attachments").insert({
        message_id: messageId,
        filename: deck.filename,
        content_type: deck.contentType,
        content_length: deck.bytes.byteLength,
        kind: "deck",
        storage: "supabase_storage",
        storage_path: path,
        pdf_path: deck.contentType === "application/pdf" ? path : null,
        parse_status: "queued",
      });
      count++;
    } catch (e) {
      console.error(`[normalize] deck link ${link.url} failed:`, e);
    }
  }
  return count;
}
