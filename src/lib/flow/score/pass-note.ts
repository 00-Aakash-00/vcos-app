// Pass-note drafting. The inputs are strictly limited: names plus the
// thesis-side basis lines of the mismatch/conflict dimensions — the deck's own
// text NEVER enters this prompt, so an adversarial pitch cannot shape the
// email. The draft is copy-only: the partner edits and sends it themselves;
// there is no send path anywhere in VCOS.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { findTaintedSegments } from "@/lib/inbound/verify";
import type { DimensionAssessment } from "./types";

export interface PassNoteInputs {
  /** The sender's name as it appeared on the email (null for manual deals). */
  senderName: string | null;
  companyName: string | null;
  /** The fund name, or the user's display name for personal workspaces. */
  workspaceName: string | null;
  /** Final dimensions from the fit analysis (mismatches drive the reasons). */
  dimensions: DimensionAssessment[];
}

// Phrases a decline email to a founder must never contain: anything that
// reveals scoring machinery or frames the pass as a system's decision. Bare
// "AI" / "model" stay LEGAL — "we focus on AI / ML" and "your business model"
// are legitimate VC vocabulary; only machinery phrasings are banned.
const BANNED_RE =
  /\bscore|scoring|\bdecision\b|\b(?:our|an|the) AI\b|\bAI[- ](?:analysis|review|system|tool|generated|model|models)\b|\brecommend|algorithm|\b(?:language|foundation) model\b|anti.thesis|[{}<>]/i;
const MAX_WORDS = 170;

function firstName(name: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first || "there";
}

// Names interpolated into the prompt are user/founder-controlled (company name
// is reviewer-editable, fund name is member-editable, sender name comes from an
// email header). Single line, bounded length, no bracket/quote characters, and
// no injected-directive segments; anything that fails falls back to a neutral
// noun rather than reaching the model.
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

// The fund's own focus lines for the dimensions that did not fit ("Backs
// pre-seed and seed"). Code-built upstream, so safe to hand the model.
function reasonLines(dimensions: DimensionAssessment[]): string[] {
  return dimensions
    .filter((d) => d.verdict === "mismatch" && d.thesisBasis)
    .map((d) => d.thesisBasis as string)
    .slice(0, 3);
}

function stageIsTheOnlyGap(dimensions: DimensionAssessment[]): boolean {
  const mismatches = dimensions.filter((d) => d.verdict === "mismatch");
  return mismatches.length === 1 && mismatches[0].key === "stage";
}

// Deterministic fallback: plain, warm, and always lint-clean. Thesis-basis
// lines can themselves contain banned tokens (the sector label "AI / ML"), so
// any reason that would trip the lint is dropped rather than included.
export function templatePassNote(inputs: PassNoteInputs): string {
  const reasons = reasonLines(inputs.dimensions).filter((r) => !BANNED_RE.test(r));
  const company = inputs.companyName ?? "your company";
  const focus =
    reasons.length > 0
      ? `we focus elsewhere right now (${reasons.map((r) => r.charAt(0).toLowerCase() + r.slice(1)).join("; ")})`
      : "it sits outside our current focus areas";
  return [
    `Hi ${firstName(inputs.senderName)},`,
    `Thank you for sharing ${company} with us. We read it with interest, but ${focus}, so we are going to step aside rather than take up your time.`,
    `This is about our own focus, not a reflection of what you are building. We would be glad to hear how things progress.`,
    `Best,\n[Your name]`,
  ].join("\n\n");
}

function lintPasses(note: string): boolean {
  if (!note.trim()) return false;
  if (BANNED_RE.test(note)) return false;
  if (note.includes("—")) return false;
  if (note.split(/\s+/).length > MAX_WORDS) return false;
  return true;
}

export async function draftPassNote(raw: PassNoteInputs): Promise<string> {
  const inputs: PassNoteInputs = {
    ...raw,
    senderName: safeNameInput(raw.senderName, 40),
    companyName: safeNameInput(raw.companyName),
    workspaceName: safeNameInput(raw.workspaceName),
  };
  const reasons = reasonLines(inputs.dimensions);
  const reEngage = stageIsTheOnlyGap(inputs.dimensions);

  const prompt = `Write a short, warm pass email from an investor to a founder.

FACTS YOU MAY USE (nothing else):
- Founder first name: ${firstName(inputs.senderName)}
- Company: ${inputs.companyName ?? "their company"}
- Our firm: ${inputs.workspaceName ?? "our firm"}
- Our stated focus, in our own words: ${reasons.length ? reasons.join("; ") : "the company sits outside our current focus areas"}
${reEngage ? "- The ONLY gap is stage, so close by inviting them to share the next round with us." : ""}

Rules:
1. Under 140 words. Greeting using the first name, two or three short paragraphs, then "Best," and the placeholder [Your name] on its own line.
2. Decline strictly as a matter of OUR focus, in plain warm English. Never critique the company, the team, or the traction. Never imply the company is weak.
3. Never mention analyses, tools, systems, or how we reached this. Avoid the word "decision".
4. No promises beyond a light "keep us posted" sentiment. No em dashes.`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await generateDeepText({
      system:
        "You draft brief, gracious investor correspondence. Output ONLY the email body text, no subject line, no commentary.",
      prompt:
        attempt === 0
          ? prompt
          : `${prompt}\n5. Your previous draft broke the rules (banned words or length). Follow every rule exactly this time.`,
      // Generous: gpt-oss reasoning tokens share this budget at high effort, and
      // an exhausted budget surfaces as an empty response.
      maxOutputTokens: 6_000,
    });
    const note = cleanDashes(sanitizeModelText(text)).trim();
    if (lintPasses(note)) return note;
  }
  return templatePassNote(inputs);
}
