// Formatting helpers + static suggestion copy for the Ask Clarity drawer.
// (Precedent: flow/inbound-format.ts holds the inbound drawer's formatting.)

import type { ActivityEvent } from "@/lib/clarity/chat/schemas";

// Relative timestamp (same shape as the wiki panel's caption).
export function timeAgo(iso: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}

// mm:ss ticking readout for a turn in flight.
export function formatElapsed(startedAtIso: string, now: number): string {
  const sec = Math.max(0, Math.floor((now - new Date(startedAtIso).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// The stage line above the live checklist, derived from the latest activity event.
export function stageLabel(activity: ActivityEvent[]): string {
  for (let i = activity.length - 1; i >= 0; i--) {
    const kind = activity[i].kind;
    if (kind === "synthesizing" || kind === "done") return "Writing the answer";
    if (kind === "plan_ready" || kind === "investigating" || kind === "tool") {
      return "Investigating";
    }
  }
  return "Sizing the question";
}

// Static, context-gated suggested questions for the empty state. Deterministic
// and instant; phrased in the house voice (no em dashes).
export function buildSuggestions(opts: {
  stage: string | null;
  docCount: number;
  hasReport: boolean;
}): string[] {
  const { stage, docCount, hasReport } = opts;
  const out: string[] = [];
  if (docCount > 0) {
    out.push(
      "What is the monthly burn and runway, and when do they need to raise?",
      "Stress-test the revenue plan. What has to be true to hit it?",
      "What are the biggest red flags across the data room?",
    );
  }
  if (hasReport) {
    out.push("What did the diligence report flag, and what is still open?");
  }
  if (stage) {
    out.push(`How does the ask compare to typical ${stage} rounds right now?`);
  }
  out.push("Who are the closest competitors, and what is the durable moat?");
  return out.slice(0, 5);
}
