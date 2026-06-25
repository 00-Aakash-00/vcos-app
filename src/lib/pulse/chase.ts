// Chase-email drafting for silent founders (the pass-note doctrine): inputs
// are strictly limited to cleaned names and the fund's OWN negotiated cadence
// and information rights — internal flags and ledger figures never enter the
// prompt, so a draft can never leak "we noticed your burn spiked" to a
// founder. Copy-only: no send path exists anywhere in Pulse.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { findTaintedSegments } from "@/lib/inbound/verify";

export interface ChaseInputs {
  founderName: string | null; // best-known founder contact name
  companyName: string;
  workspaceName: string | null;
  cadence: "monthly" | "quarterly";
  cadenceDueDays: number;
  /** The fund's own notes on negotiated information rights (fund-authored). */
  rightsNotes: string | null;
  /** Days since the last update, computed in code. */
  silentDays: number | null;
}

// Everything a nudge to a founder must never contain: internal machinery,
// internal observations about their numbers, or pressure language.
const CHASE_BANNED_RE =
  /\bscore|scoring|\bflag(?:ged|s)?\b|\bour AI\b|\bAI[- ](?:analysis|review|system|tool|generated)\b|algorithm|\bwe noticed\b|\bburn\b|\brunway\b|\bconcern(?:ed|ing)?\b|\boverdue\b|\bbreach\b|\bviolat|\bdemand\b|[{}<>]/i;
const MAX_WORDS = 150;

function founderFirstName(name: string | null): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first || null;
}

// Greeting target: the founder's first name when known, else the company team,
// else a neutral fallback. Keeps the salutation personal without inventing a name.
function greetingTarget(founderName: string | null, company: string): string {
  const first = founderFirstName(founderName);
  if (first) return first;
  return company && company !== "your company" ? `${company} team` : "there";
}

// The pass-note safeNameInput doctrine: single line, bounded, no brackets or
// quotes, no injected-directive segments; failures fall back to neutral nouns.
function safeNameInput(raw: string | null, maxLen = 60): string | null {
  if (!raw) return null;
  const oneLine = raw
    .replace(/[\r\n"'`[\]{}<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!oneLine || oneLine.length > maxLen) return null;
  if (findTaintedSegments([oneLine]).length > 0) return null;
  return oneLine;
}

const cadenceWord = (c: "monthly" | "quarterly") => (c === "monthly" ? "monthly" : "quarterly");

// Deterministic fallback: warm, brief, always lint-clean.
export function templateChaseEmail(inputs: ChaseInputs): { subject: string; body: string } {
  const company = safeNameInput(inputs.companyName) ?? "your company";
  const fund = safeNameInput(inputs.workspaceName) ?? "our side";
  return {
    subject: `Checking in on ${company}`,
    body: [
      `Hi ${greetingTarget(safeNameInput(inputs.founderName, 40), company)},`,
      `It has been a little while since your last investor update reached us, and we want to make sure nothing got lost in transit. When you have a moment, we would love the usual ${cadenceWord(inputs.cadence)} note.`,
      `Anything you can share on the numbers and the headlines is helpful on ${fund}. Thanks as always.`,
      `Best,\n[Your name]`,
    ].join("\n\n"),
  };
}

function lintPasses(body: string): boolean {
  if (!body.trim()) return false;
  if (CHASE_BANNED_RE.test(body)) return false;
  if (body.includes("—")) return false;
  if (body.split(/\s+/).length > MAX_WORDS) return false;
  return true;
}

export async function draftChaseEmail(
  raw: ChaseInputs,
): Promise<{ subject: string; body: string; basis: Record<string, unknown> }> {
  const inputs: ChaseInputs = {
    ...raw,
    founderName: safeNameInput(raw.founderName, 40),
    companyName: safeNameInput(raw.companyName) ?? "your company",
    workspaceName: safeNameInput(raw.workspaceName),
    rightsNotes: safeNameInput(raw.rightsNotes, 200),
  };
  const basis = {
    cadence: inputs.cadence,
    dueDays: inputs.cadenceDueDays,
    rightsSource: inputs.rightsNotes ? "company settings" : null,
    silentDays: inputs.silentDays,
  };

  const greet = greetingTarget(inputs.founderName, inputs.companyName);
  const prompt = `Write a short, warm check-in email from an investor to a founder whose regular update has not arrived.

FACTS YOU MAY USE (nothing else):
- Greeting name: ${greet}
- Company: ${inputs.companyName}
- Our firm: ${inputs.workspaceName ?? "our firm"}
- The agreed update rhythm: ${cadenceWord(inputs.cadence)}, within ${inputs.cadenceDueDays} days
${inputs.rightsNotes ? `- The information rights we agreed on, in our own words: ${inputs.rightsNotes}` : ""}

Rules:
1. Under 120 words. Open with "Hi ${greet}," then two short paragraphs, then "Best," and the placeholder [Your name] on its own line.
2. Warm and assumption-free: the update may simply be in flight. Never imply anything about their performance, numbers, or our internal views.
3. Reference the agreed rhythm lightly; never quote contracts at them, never pressure.
4. Never mention analyses, tools, or systems. No em dashes.`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await generateDeepText({
      system:
        "You draft brief, gracious investor correspondence. Output ONLY the email body text, no subject line, no commentary.",
      prompt:
        attempt === 0
          ? prompt
          : `${prompt}\n5. Your previous draft broke the rules (banned words or length). Follow every rule exactly this time.`,
      maxOutputTokens: 6_000,
    });
    // The model follows the greeting instruction only most of the time; pin the
    // salutation deterministically so a draft is never generic ("Hi there,").
    const body = cleanDashes(sanitizeModelText(text))
      .trim()
      // Function replacement: a literal "$" in greet must not be read as a
      // String.replace backreference ($&, $1, $$, ...).
      .replace(/^Hi\b[^\n]*/i, () => `Hi ${greet},`);
    if (lintPasses(body)) {
      return { subject: `Checking in on ${inputs.companyName}`, body, basis };
    }
  }
  const t = templateChaseEmail(inputs);
  return { ...t, basis };
}
