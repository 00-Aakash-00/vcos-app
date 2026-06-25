// Sends a VCOS-controlled live inbound test email.
// Run: `pnpm inbound:test-email -- --to <mailbox-address>`.

import { existsSync, readFileSync } from "node:fs";
import { Resend } from "resend";

function loadEnv(path = ".env.local") {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    let value = m[2].trim();
    const comment = value.match(/^([^"']*?)\s+#/);
    if (comment) value = comment[1].trim();
    process.env[m[1]] = value.replace(/^["']|["']$/g, "");
  }
}

function argValue(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

function domainOf(email: string): string {
  return email.split("@").pop()?.toLowerCase() ?? "";
}

loadEnv();

const to = argValue("--to");
if (!to) throw new Error("Usage: pnpm inbound:test-email -- --to <mailbox-address>");

const inboundDomain = requireEnv("INBOUND_DOMAIN").toLowerCase();
const toDomain = domainOf(to);
if (toDomain !== inboundDomain && !toDomain.endsWith(".resend.app")) {
  throw new Error(
    `Refusing to send outside VCOS-controlled inbound domains. Got ${to}; expected @${inboundDomain} or @*.resend.app.`,
  );
}

const qaLabel = "VCOS QA 2026-06-25";
const resend = new Resend(requireEnv("RESEND_API_KEY"));
const { data, error } = await resend.emails.send({
  from: requireEnv("RESEND_FROM_EMAIL"),
  to,
  subject: `${qaLabel} - BSide Assist seed pitch`,
  text: `Hi VCOS team,

${qaLabel}

Sharing BSide Assist for inbound review.

Company: BSide Assist
Website: https://bsideassist.com
Description: BSide Assist builds AI workflow support for service teams handling high-volume customer requests.
Business model: SaaS
Stage: seed
Location: San Francisco, CA
Founded: 2024
Team: Priya Shah, Founder and CEO; Mateo Ortiz, CTO
Traction: 14 pilot customers, $18k MRR, and a 31% month-over-month qualified pipeline increase across the last quarter.
Funding ask: $1.5M seed at an $8M post-money valuation.
Use of funds: product engineering, onboarding automation, and customer success.

This is dummy QA data for VCOS local Resend inbound testing. Do not contact the company.
`,
});

if (error || !data) {
  throw new Error(`Resend send failed: ${JSON.stringify(error ?? "no data")}`);
}

console.log(`Sent inbound QA email ${data.id} to ${to}`);
