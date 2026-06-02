// Email-address helpers shared by the webhook (routing) and the ingest job
// (sender/forwarding-chain parsing). Deterministic string work only.

export interface ParsedAddress {
  name: string | null;
  email: string;
}

// Parse `Display Name <user@host>` or a bare `user@host` into name + lowercased
// email. Handles quoted display names. Never throws.
export function parseEmailAddress(raw: string | null | undefined): ParsedAddress {
  const s = (raw ?? "").trim();
  if (!s) return { name: null, email: "" };
  const angle = s.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (angle) {
    const name = angle[1].replace(/^["']|["']$/g, "").trim();
    return { name: name || null, email: angle[2].trim().toLowerCase() };
  }
  return { name: null, email: s.toLowerCase() };
}

// Localpart (before @) of an email address, lowercased.
export function localpartOf(email: string): string {
  return (email.split("@")[0] ?? "").toLowerCase();
}

// Domain (after the last @) of an email address, lowercased.
export function domainOf(email: string): string {
  const i = email.lastIndexOf("@");
  return i >= 0 ? email.slice(i + 1).toLowerCase() : "";
}
