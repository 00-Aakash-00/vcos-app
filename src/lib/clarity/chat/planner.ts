// The planner sizes one chat turn (Karpathy's autonomy slider, decided per
// question). One low-effort generateObject with NO tools: planning is mechanical
// routing, low effort is the codebase's only reliable structured path on gpt-oss,
// and strict json_schema is incompatible with tools anyway. Code clamps the
// output and a deterministic fallback guarantees a turn never dies in planning.

import { generateObject } from "ai";
import { ddModel, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDeep } from "@/lib/clarity/text";
import type { ChatTurnContext } from "./context";
import { promptHead } from "./context";
import { PLANNER_SYSTEM } from "./prompts";
import { type ChatPlan, ChatPlanSchema } from "./schemas";

const MAX_INVESTIGATIONS = 6;

// The leash: a generalist single-investigation plan used whenever the planner
// itself cannot produce a valid one.
function fallbackPlan(question: string): ChatPlan {
  return {
    rationale: "Planner unavailable; running a single grounded investigation.",
    mode: "quick_lookup",
    investigations: [
      {
        title: "Answer the question",
        question,
        method:
          "Search the documents first with search_documents, read what you find, then check the web if needed; compute any numbers with run_python.",
      },
    ],
  };
}

// Investigation titles key the live status checklist; make them unique so a
// duplicate-titled plan can't leave one row stuck at "pending".
function dedupeTitles<T extends { title: string }>(investigations: T[]): T[] {
  const seen = new Map<string, number>();
  return investigations.map((inv) => {
    const n = (seen.get(inv.title) ?? 0) + 1;
    seen.set(inv.title, n);
    return n === 1 ? inv : { ...inv, title: `${inv.title} (${n})` };
  });
}

// Normalize whatever the model emitted into an executable plan (control flow
// stays in code: slices, coercions, and downgrades are deterministic).
function clampPlan(plan: ChatPlan, question: string): ChatPlan {
  const investigations = dedupeTitles(plan.investigations.slice(0, MAX_INVESTIGATIONS));
  if (plan.mode === "conversational") {
    return { ...plan, investigations: [] };
  }
  if (investigations.length === 0) {
    return { ...fallbackPlan(question), rationale: plan.rationale };
  }
  if (plan.mode === "deep_dive" && investigations.length === 1) {
    return { ...plan, mode: "quick_lookup", investigations };
  }
  if (plan.mode === "quick_lookup" && investigations.length > 1) {
    return { ...plan, investigations: investigations.slice(0, 1) };
  }
  return { ...plan, investigations };
}

export async function planTurn(ctx: ChatTurnContext): Promise<ChatPlan> {
  try {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: ChatPlanSchema,
        schemaName: "chat_turn_plan",
        system: PLANNER_SYSTEM,
        prompt: `${promptHead(ctx)}\n\nTHE INVESTOR'S NEW QUESTION:\n${ctx.question}\n\nSize this question and emit the plan.`,
        maxOutputTokens: 4_000,
        temperature: 0.1,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    return clampPlan(cleanDeep(object), ctx.question);
  } catch (e) {
    console.error(
      "[chat] planning failed; using fallback plan:",
      e instanceof Error ? e.message : e,
    );
    return fallbackPlan(ctx.question);
  }
}
