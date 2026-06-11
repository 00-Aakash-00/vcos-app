// Deterministic company attribution for the updates mailbox. PURE string work
// (the webhook-routing doctrine: never a classifier in the hot path). An update
// that matches nothing stays unassigned and waits for the partner on /pulse —
// assignment there teaches the sender so the next one routes itself.

import type { ChainHop } from "@/lib/inbound/forwarding";
import { domainOf } from "@/lib/inbound/mailbox";

export interface RoutableCompany {
  id: string;
  name: string;
  domain: string | null;
  founderEmails: string[];
}

export interface PulseMatch {
  companyId: string | null;
  matchedBy: "email" | "domain" | null;
  matchedValue: string | null;
}

// Mass-mail domains that can never identify a company.
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "mail.com",
  "gmx.com",
  "gmx.net",
  "yandex.com",
  "zoho.com",
  "hey.com",
  "fastmail.com",
  "qq.com",
  "163.com",
]);

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL_DOMAINS.has(domain.toLowerCase());
}

const normDomain = (d: string | null): string | null => {
  const v = (d ?? "")
    .toLowerCase()
    .replace(/^www\./, "")
    .trim();
  return v || null;
};

// Attribution precedence: (a) exact hop-email match against founder_emails —
// earliest hop wins, so the original author beats a forwarder; (b) hop-email
// DOMAIN match against the company domain, free-mail excluded, and only when
// exactly one company matches (a shared domain is ambiguous, not a guess).
export function matchPulseCompany(chain: ChainHop[], companies: RoutableCompany[]): PulseMatch {
  const none: PulseMatch = { companyId: null, matchedBy: null, matchedValue: null };
  if (chain.length === 0 || companies.length === 0) return none;

  const emailIndex = new Map<string, string>(); // founder email -> company id
  for (const c of companies) {
    for (const e of c.founderEmails) {
      const k = e.toLowerCase().trim();
      if (k) emailIndex.set(k, c.id);
    }
  }
  for (const hop of chain) {
    const hit = emailIndex.get(hop.email.toLowerCase());
    if (hit) return { companyId: hit, matchedBy: "email", matchedValue: hop.email.toLowerCase() };
  }

  for (const hop of chain) {
    const d = normDomain(domainOf(hop.email));
    if (!d || isFreeMailDomain(d)) continue;
    const hits = companies.filter((c) => normDomain(c.domain) === d);
    if (hits.length === 1) {
      return { companyId: hits[0].id, matchedBy: "domain", matchedValue: d };
    }
  }

  return none;
}

// Founder-side emails of a forwarding chain, for seeding founder_emails at
// promotion or when a partner assigns an unassigned update. The deepest-quoted
// author ('original') is the founder side; a chain with no quoting is a direct
// email, so its lone sender qualifies. Middle 'forwarder' hops (other VCs,
// colleagues) never qualify.
export function founderEmailsFromChain(chain: ChainHop[]): string[] {
  const originals = chain.filter((h) => h.role === "original").map((h) => h.email.toLowerCase());
  if (originals.length > 0) return [...new Set(originals)];
  if (chain.length === 1) return [chain[0].email.toLowerCase()];
  return [];
}

// The hop whose text is the founder's own words (evidence attribution target).
export function founderHop(chain: ChainHop[]): ChainHop | null {
  return chain.find((h) => h.role === "original") ?? (chain.length === 1 ? chain[0] : null);
}
