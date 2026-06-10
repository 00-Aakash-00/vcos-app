// The answer pass: one high-effort, tool-free generateDeepText over ONLY the
// evidence gathered this turn (the structural anti-hallucination lever: the
// model cannot cite what was not retrieved). No validator agent, by explicit
// design; verification belongs to the human, served by the citations + tool log
// + workings the UI renders.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import type { ChatTurnContext } from "./context";
import { promptHead } from "./context";
import type { InvestigationResult } from "./investigate";
import { SYNTHESIS_SYSTEM } from "./prompts";
import type { ChatPlan } from "./schemas";

// Keep the assembled evidence inside the 131K window with the 32K answer budget:
// ~60K tokens of evidence + capped wiki (~20K) + history (~8K) + digests leaves
// real headroom under 131K. (chars / 4 ~= tokens)
const EVIDENCE_TOTAL_CAP = 240_000;

function evidenceBlock(plan: ChatPlan, results: InvestigationResult[]): string {
  if (plan.mode === "conversational" || results.length === 0) {
    return "No research was needed for this message; answer from the conversation and the briefing.";
  }
  const parts: string[] = [];
  for (const r of results) {
    if (r.analysis) {
      parts.push(`## ${r.title}\n${r.analysis}`);
    } else {
      const notes = r.fieldNotes.trim() ? `\n\nANALYST NOTES:\n${r.fieldNotes}` : "";
      parts.push(`## ${r.title}\nEVIDENCE (tool transcript with sources):\n${r.digest}${notes}`);
    }
    if (r.failed) {
      parts.push(
        `Research for "${r.title}" could not fully complete: its evidence above is raw document excerpts, not analyst findings. Answer what they support, and state plainly that this part of the question could not be fully investigated. Do not repeat this notice verbatim.`,
      );
    }
  }
  let block = parts.join("\n\n");
  if (block.length > EVIDENCE_TOTAL_CAP) {
    // Analyses are the distilled evidence; trim proportionally from the tail.
    block = `${block.slice(0, EVIDENCE_TOTAL_CAP)}\n\n[remaining evidence truncated for length]`;
  }
  return block;
}

export async function synthesizeAnswer(opts: {
  ctx: ChatTurnContext;
  plan: ChatPlan;
  results: InvestigationResult[];
}): Promise<{ markdown: string; tokens: number }> {
  const { ctx, plan, results } = opts;

  const { text, tokens } = await generateDeepText({
    system: SYNTHESIS_SYSTEM,
    prompt: `${promptHead(ctx)}\n\nEVIDENCE FROM YOUR ANALYSTS:\n${evidenceBlock(plan, results)}\n\nTHE INVESTOR'S QUESTION:\n${ctx.question}\n\nAnswer it now per your method.`,
    maxOutputTokens: 32_000,
  });

  // Fall back to the analysts' own prose (analyses, then field notes) when the
  // deep pass comes back empty after retries; NEVER the raw digest (the internal
  // tool transcript must never surface). An empty result here means the caller
  // fails the turn rather than storing an empty bubble.
  const fallback =
    results
      .map((r) => r.analysis || r.fieldNotes)
      .filter((t) => t.trim())
      .join("\n\n") || "";
  const markdown = sanitizeModelText(cleanDashes(text.trim() || fallback))
    // gpt-oss occasionally tags claims with CJK-bracketed tool notation, e.g.
    // 【read_document】; pure machine artifact, never user-facing.
    .replace(/【[^】]*】/g, "")
    .trim();
  return { markdown, tokens };
}
