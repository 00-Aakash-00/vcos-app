// The Monday brief: a portfolio heat list ordered by pure code, plus a cited
// one-pager per company. Single-agent + skeptic (sequential synthesis, never a
// swarm), then two code audits — quotes must ground verbatim in verified
// material, numerals must trace to the display-rounded audit reference. One
// constrained repair, then the deterministic template. The writer only ever
// sees confirmed cells, computed state, flags, and the wiki — never raw
// founder text or unconfirmed observations.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { auditNumerals, auditQuotes, buildAllowedNumerals, lintPulseProse } from "./audit";
import { collapseLedger } from "./compute";
import type { LedgerMathOutput } from "./ledger-math";

type Db = ReturnType<typeof createServiceClient>;

// A brief page that has held its claim longer than this is re-claimable.
const PAGE_STUCK_AFTER_MS = 10 * 60 * 1000;
const PAGE_BATCH = 3;
// Bound on the staleness sweep's candidate scan (the sweepStaleWikis bound).
const PAGE_SWEEP_CANDIDATES = 200;

export const HEAT_LIST_DISCLOSURE =
  "Ordered by implied runway, shortest first. Not a quality ranking.";

// ---- heat list (pure) ------------------------------------------------------------------

export interface HeatEntry {
  companyId: string;
  name: string;
  runwayMonths: number | null;
  criticalFlags: number;
  warnFlags: number;
  lastUpdateAt: string | null;
}

// Open criticals first, then implied runway ascending (unknown last), then
// staleness (oldest update first). Pure code; the UI prints the disclosure.
export function orderHeatList(entries: HeatEntry[]): HeatEntry[] {
  return [...entries].sort((a, b) => {
    if (a.criticalFlags !== b.criticalFlags) return b.criticalFlags - a.criticalFlags;
    const ra = a.runwayMonths ?? Number.POSITIVE_INFINITY;
    const rb = b.runwayMonths ?? Number.POSITIVE_INFINITY;
    if (ra !== rb) return ra - rb;
    const ua = a.lastUpdateAt ?? "";
    const ub = b.lastUpdateAt ?? "";
    return ua.localeCompare(ub);
  });
}

// ---- per-company context (code-gathered) -------------------------------------------------

export interface BriefContext {
  companyName: string;
  ledgerTable: string; // code-built markdown
  computedLines: string[];
  flagLines: string[];
  evidence: string[]; // confirmed-cell verbatim quotes
  wiki: string | null;
  auditRef: Record<string, string>;
  values: number[];
  dates: string[];
}

async function gatherBriefContext(db: Db, companyId: string): Promise<BriefContext | null> {
  const [
    { data: company },
    { data: state },
    { data: flags },
    { data: ledgerRows },
    { data: confirmed },
    { data: wiki },
  ] = await Promise.all([
    db.from("pulse_companies").select("name").eq("id", companyId).maybeSingle(),
    db
      .from("pulse_company_state")
      .select("computed, brief_audit_ref")
      .eq("pulse_company_id", companyId)
      .maybeSingle(),
    db
      .from("pulse_flags")
      .select("severity, details")
      .eq("pulse_company_id", companyId)
      .eq("status", "open"),
    db
      .from("pulse_ledger")
      .select("id, metric_key, as_of, value, unit, supersedes_entry_id, entered_at")
      .eq("pulse_company_id", companyId),
    db
      .from("pulse_observations")
      .select("evidence, grain, as_of")
      .eq("pulse_company_id", companyId)
      .eq("status", "confirmed")
      .not("evidence", "is", null)
      .order("created_at", { ascending: false })
      .limit(40),
    db
      .from("pulse_company_wiki")
      .select("markdown")
      .eq("pulse_company_id", companyId)
      .maybeSingle(),
  ]);
  if (!company) return null;

  const computed = (state?.computed as LedgerMathOutput | null) ?? null;
  const { live } = collapseLedger(
    (
      (ledgerRows ?? []) as {
        id: string;
        metric_key: string;
        as_of: string;
        value: number;
        unit: string;
        supersedes_entry_id: string | null;
        entered_at: string;
      }[]
    ).map((r) => ({ ...r, value: Number(r.value) })),
  );

  // Code-built ledger table: metric x recent points.
  const byMetric = new Map<string, { as_of: string; value: number; unit: string }[]>();
  for (const r of live) {
    const list = byMetric.get(r.metric_key) ?? [];
    list.push({ as_of: r.as_of, value: Number(r.value), unit: r.unit });
    byMetric.set(r.metric_key, list);
  }
  const tableLines: string[] = [];
  const values: number[] = [];
  const dates: string[] = [];
  for (const [key, points] of byMetric) {
    points.sort((a, b) => a.as_of.localeCompare(b.as_of));
    const recent = points.slice(-6);
    const label = computed?.metrics[key]?.label ?? key;
    tableLines.push(
      `${label}: ${recent.map((p) => `${p.as_of} = ${p.value}${p.unit === "pct" ? "%" : ""}`).join(" | ")}`,
    );
    for (const p of points) {
      values.push(p.value);
      dates.push(p.as_of);
    }
  }

  const computedLines: string[] = [];
  if (computed) {
    for (const [key, s] of Object.entries(computed.metrics)) {
      if (s.latest && s.delta_pct != null) {
        computedLines.push(
          `${s.label} moved ${s.delta_pct}% between ${s.prior?.as_of} and ${s.latest.as_of}.`,
        );
        values.push(s.delta_pct);
      }
      if (s.latest) values.push(s.latest.value);
      void key;
    }
    if (computed.net_burn.value != null) values.push(computed.net_burn.value);
    if (computed.runway_months != null) {
      computedLines.push(
        `Implied runway is ${computed.runway_months} months (cash divided by net burn).`,
      );
      values.push(computed.runway_months);
    }
    for (const d of computed.derived) {
      if (d.value != null) {
        computedLines.push(`${d.label}: ${d.value} (${d.basis}).`);
        values.push(d.value);
      }
    }
    computedLines.push(...computed.data_quality);
  }

  const flagLines = ((flags ?? []) as { severity: string; details: { copy?: string } | null }[])
    .map((f) => (typeof f.details?.copy === "string" ? `[${f.severity}] ${f.details.copy}` : null))
    .filter((x): x is string => !!x);

  const evidence = (
    (confirmed ?? []) as { evidence: string | null; grain: string | null; as_of: string | null }[]
  )
    .map((o) => o.evidence)
    .filter((e): e is string => !!e);
  for (const o of (confirmed ?? []) as { as_of: string | null }[]) {
    if (o.as_of) dates.push(o.as_of);
  }

  return {
    companyName: company.name,
    ledgerTable: tableLines.join("\n"),
    computedLines,
    flagLines,
    evidence,
    wiki: wiki?.markdown ?? null,
    auditRef: ((state?.brief_audit_ref as Record<string, string> | null) ?? {}) as Record<
      string,
      string
    >,
    values,
    dates,
  };
}

// ---- the deterministic template (always audit-clean) ---------------------------------------

export function templateBriefPage(ctx: BriefContext): string {
  const lines: string[] = [`## ${ctx.companyName}`, ""];
  if (ctx.ledgerTable) {
    lines.push("Confirmed figures:", "", ctx.ledgerTable, "");
  } else {
    lines.push("No confirmed figures in the ledger yet.", "");
  }
  if (ctx.computedLines.length) lines.push(...ctx.computedLines.map((l) => `- ${l}`), "");
  if (ctx.flagLines.length) lines.push("Open flags:", ...ctx.flagLines.map((l) => `- ${l}`), "");
  lines.push("Built from the ledger directly this week.");
  return lines.join("\n");
}

// ---- the written page -------------------------------------------------------------------------

function writerPrompt(ctx: BriefContext): string {
  return `Write the Monday one-pager for ${ctx.companyName}, a portfolio company, for the partners of a venture fund.

VERIFIED MATERIAL (everything you may use; nothing else exists):

Confirmed ledger:
${ctx.ledgerTable || "(no confirmed figures yet)"}

Computed by the fund's own arithmetic:
${ctx.computedLines.map((l) => `- ${l}`).join("\n") || "(none)"}

Open flags (facts, stated by the system's rules):
${ctx.flagLines.map((l) => `- ${l}`).join("\n") || "(none)"}

Founder statements you may quote, verbatim only:
${ctx.evidence.map((e) => `- "${e}"`).join("\n") || "(none)"}

${ctx.wiki ? `Company knowledge base:\n${ctx.wiki.slice(0, 6_000)}\n` : ""}
RULES:
1. 150 to 280 words of plain prose under a "## ${ctx.companyName}" heading. Short paragraphs. No bullet spam, no tables (the ledger table lives elsewhere).
2. Every number you write must come from the verified material above, exactly as written there (you may echo display roundings like $1.3M only if they appear above).
3. Quote founder statements ONLY from the list above, verbatim, in double quotes. Never paraphrase inside quotation marks.
4. Describe; never advise. No recommendations, no "should", no investment judgments. State what changed, what the flags say, and what is unknown.
5. If material is thin, say so plainly ("One confirmed update so far."). Never pad.
6. No em dashes. No mention of models, tools, or systems.`;
}

const SKEPTIC_SYSTEM =
  "You are a rigorous reviewer of investor reporting. You hunt for claims not supported by the listed material, numbers that appear from nowhere, paraphrases dressed as quotes, and advice dressed as description. Output a terse list of problems, or the single word CLEAN.";

export interface BriefPageResult {
  markdown: string;
  status: "ready" | "fallback";
  audit: { quoteFailures: string[]; numeralFailures: string[]; skeptic: string; repaired: boolean };
}

export async function writeBriefPage(db: Db, companyId: string): Promise<BriefPageResult | null> {
  const ctx = await gatherBriefContext(db, companyId);
  if (!ctx) return null;

  // Nothing verified to describe: say it once. The writer's 150-word floor
  // turns an empty week into ten sentences all restating the same absence.
  // ctx.wiki counts: a just-promoted company has a Clarity knowledge base and no
  // ledger yet, which is exactly when a grounded page is most useful.
  if (
    !ctx.ledgerTable &&
    !ctx.wiki &&
    ctx.computedLines.length === 0 &&
    ctx.flagLines.length === 0 &&
    ctx.evidence.length === 0
  ) {
    return {
      markdown: `## ${ctx.companyName}\n\nNo confirmed figures in the ledger yet.`,
      status: "ready",
      audit: { quoteFailures: [], numeralFailures: [], skeptic: "", repaired: false },
    };
  }

  const allowed = buildAllowedNumerals({
    auditRef: ctx.auditRef,
    values: ctx.values,
    dates: ctx.dates,
    evidence: ctx.evidence,
  });
  const corpus = [...ctx.evidence, ctx.ledgerTable, ...ctx.computedLines, ...ctx.flagLines];

  let skepticNote = "";
  let repaired = false;
  let prompt = writerPrompt(ctx);

  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await generateDeepText({
      system:
        "You write concise, factual portfolio briefs for venture partners. Output ONLY the markdown, no preamble.",
      prompt,
      maxOutputTokens: 8_000,
    });
    const prose = cleanDashes(sanitizeModelText(text)).trim();
    if (!prose || !lintPulseProse(prose)) {
      prompt = `${prompt}\n7. Your previous draft broke the rules (advice language or banned words). Follow every rule exactly.`;
      repaired = true;
      continue;
    }

    const quotes = auditQuotes(prose, corpus, []);
    const numerals = auditNumerals(prose, allowed);

    if (quotes.ok && numerals.ok) {
      // Skeptic pass: advisory; its findings only feed the single repair.
      const { text: skeptic } = await generateDeepText({
        system: SKEPTIC_SYSTEM,
        prompt: `MATERIAL:\n${corpus.join("\n")}\n\nBRIEF:\n${prose}\n\nProblems?`,
        maxOutputTokens: 4_000,
      });
      skepticNote = skeptic.trim().slice(0, 1_000);
      const skepticClean = !skepticNote || /^clean\b/i.test(skepticNote);
      if (skepticClean || attempt === 1) {
        return {
          markdown: prose,
          status: "ready",
          audit: { quoteFailures: [], numeralFailures: [], skeptic: skepticNote, repaired },
        };
      }
      repaired = true;
      prompt = `${writerPrompt(ctx)}\n7. A reviewer found these problems in your previous draft; fix every one without inventing new material:\n${skepticNote}`;
      continue;
    }

    // Constrained repair: name the failing spans and the nearest verified lines.
    repaired = true;
    const failing = [...quotes.failures, ...numerals.failures].slice(0, 10);
    prompt = `${writerPrompt(ctx)}\n7. Your previous draft used these unverifiable quotes or numbers: ${failing.map((f) => JSON.stringify(f)).join(", ")}. Use ONLY figures and quotes from the verified material, exactly as written there.`;
  }

  const fallback = templateBriefPage(ctx);
  return {
    markdown: fallback,
    status: "fallback",
    audit: { quoteFailures: [], numeralFailures: [], skeptic: skepticNote, repaired },
  };
}

// ---- staleness sweep ----------------------------------------------------------------------------

// A page written before its company's ledger last moved describes a ledger the
// rest of the screen has already left behind, so it contradicts its own header.
// The sweepStaleWikis shape: upstream stamp newer than the artifact = rebuild.
// pulse_company_state is content-addressed (compute.ts only upserts when the
// ledger fingerprint changes), so computed_at is stable while nothing changes
// and a rebuild stamps finished_at after it — a settled page is never
// re-queued. Only the newest page per company is live; earlier weeks are the
// record of that week and are never rewritten.
async function requeueStaleBriefPages(db: Db, limit: number): Promise<void> {
  const { data: recent } = await db
    .from("pulse_brief_pages")
    .select("id, pulse_company_id, status, finished_at")
    .order("created_at", { ascending: false })
    .limit(PAGE_SWEEP_CANDIDATES);
  const newest = new Map<string, { id: string; status: string; finished_at: string | null }>();
  for (const p of recent ?? []) {
    if (!newest.has(p.pulse_company_id)) newest.set(p.pulse_company_id, p);
  }
  if (newest.size === 0) return;

  const { data: states } = await db
    .from("pulse_company_state")
    .select("pulse_company_id, computed_at")
    .in("pulse_company_id", [...newest.keys()]);

  let requeued = 0;
  for (const s of states ?? []) {
    if (requeued >= limit) break;
    if (!s.computed_at) continue; // never computed: nothing to be behind
    const page = newest.get(s.pulse_company_id);
    // Terminal-and-written only: an in-flight page rebuilds itself, a 'failed'
    // one waits for the partner's Refresh rather than retrying every tick.
    if (!page || (page.status !== "ready" && page.status !== "fallback")) continue;
    // Compare as instants, matching sweepStaleWikis, rather than as ISO strings.
    if (
      page.finished_at &&
      new Date(page.finished_at).getTime() >= new Date(s.computed_at).getTime()
    ) {
      continue;
    }
    await db
      .from("pulse_brief_pages")
      .update({ status: "queued", started_at: null })
      .eq("id", page.id)
      .in("status", ["ready", "fallback"]);
    requeued++;
  }
}

// ---- brief drain (called from the Pulse cron tick) ----------------------------------------------

export async function processPendingBriefs(): Promise<{ briefs: number; pages: number }> {
  const db = createServiceClient();
  const result = { briefs: 0, pages: 0 };
  const nowIso = new Date().toISOString();
  const cutoff = new Date(Date.now() - PAGE_STUCK_AFTER_MS).toISOString();

  // Claim queued (or stale-running) briefs: build the heat list + page rows.
  const { data: queued } = await db
    .from("pulse_briefs")
    .select("id, user_id, fund_id, status, started_at")
    .or(`status.eq.queued,and(status.eq.running,started_at.lt.${cutoff})`)
    .limit(2);
  for (const b of queued ?? []) {
    // Fence on the PREVIOUS started_at (the claimExtractions doctrine): two
    // workers that both selected this row race the UPDATE, and only the first
    // matches the old fence value.
    let briefFence = db
      .from("pulse_briefs")
      .update({ status: "running", started_at: nowIso })
      .eq("id", b.id)
      .in("status", ["queued", "running"]);
    briefFence = b.started_at
      ? briefFence.eq("started_at", b.started_at)
      : briefFence.is("started_at", null);
    const { data: won } = await briefFence.select("id");
    if ((won?.length ?? 0) === 0) continue;

    let companiesQuery = db
      .from("pulse_companies")
      .select(
        "id, name, last_update_at, pulse_company_state(computed), pulse_flags(severity, status)",
      )
      .eq("status", "active");
    companiesQuery = b.fund_id
      ? companiesQuery.eq("fund_id", b.fund_id)
      : companiesQuery.eq("user_id", b.user_id ?? "");
    const { data: companies } = await companiesQuery;

    const entries: HeatEntry[] = (
      (companies ?? []) as unknown as {
        id: string;
        name: string;
        last_update_at: string | null;
        pulse_company_state:
          | { computed: LedgerMathOutput | null }
          | { computed: LedgerMathOutput | null }[]
          | null;
        pulse_flags: { severity: string; status: string }[] | null;
      }[]
    ).map((c) => {
      const state = Array.isArray(c.pulse_company_state)
        ? c.pulse_company_state[0]
        : c.pulse_company_state;
      const open = (c.pulse_flags ?? []).filter((f) => f.status === "open");
      return {
        companyId: c.id,
        name: c.name,
        runwayMonths: state?.computed?.runway_months ?? null,
        criticalFlags: open.filter((f) => f.severity === "critical").length,
        warnFlags: open.filter((f) => f.severity === "warn").length,
        lastUpdateAt: c.last_update_at,
      };
    });
    const heat = orderHeatList(entries);

    await db
      .from("pulse_briefs")
      .update({ heat_list: heat as unknown as Json })
      .eq("id", b.id);
    for (const e of heat) {
      const { error } = await db
        .from("pulse_brief_pages")
        .insert({ brief_id: b.id, pulse_company_id: e.companyId, status: "queued" });
      if (error && error.code !== "23505") {
        console.error("[pulse/brief] page enqueue failed:", error);
      }
    }
    result.briefs++;
  }

  // Pages the ledger has moved past re-enter the queue below.
  await requeueStaleBriefPages(db, PAGE_BATCH);

  // Drain queued pages (fence-claimed, bounded).
  const { data: pages } = await db
    .from("pulse_brief_pages")
    .select("id, brief_id, pulse_company_id, status, started_at")
    .or(`status.eq.queued,and(status.eq.running,started_at.lt.${cutoff})`)
    .limit(PAGE_BATCH);
  for (const p of pages ?? []) {
    // Same started_at fence as the brief claim: only the first of two racing
    // workers matches the previous value, so writeBriefPage never runs twice.
    let pageFence = db
      .from("pulse_brief_pages")
      .update({ status: "running", started_at: nowIso })
      .eq("id", p.id)
      .in("status", ["queued", "running"]);
    pageFence = p.started_at
      ? pageFence.eq("started_at", p.started_at)
      : pageFence.is("started_at", null);
    const { data: won } = await pageFence.select("id");
    if ((won?.length ?? 0) === 0) continue;
    try {
      const page = await writeBriefPage(db, p.pulse_company_id);
      await db
        .from("pulse_brief_pages")
        .update(
          page
            ? {
                status: page.status,
                markdown: page.markdown,
                citation_audit: page.audit as unknown as Json,
                model: "openai/gpt-oss-120b",
                finished_at: new Date().toISOString(),
              }
            : { status: "failed", error: "company missing", finished_at: new Date().toISOString() },
        )
        .eq("id", p.id);
      result.pages++;
    } catch (e) {
      // Terminal, not stranded: a throwing page parks 'failed' (the partner's
      // Refresh re-runs it); only a dead worker leaves 'running' for the
      // stale-fence reclaim.
      console.error(`[pulse/brief] page failed for ${p.id}:`, e);
      await db
        .from("pulse_brief_pages")
        .update({
          status: "failed",
          error: e instanceof Error ? e.message.slice(0, 500) : String(e),
          finished_at: new Date().toISOString(),
        })
        .eq("id", p.id);
    }
  }

  // Promote briefs whose pages are all terminal.
  const { data: running } = await db
    .from("pulse_briefs")
    .select("id")
    .eq("status", "running")
    .limit(10);
  for (const b of running ?? []) {
    const { count: pending } = await db
      .from("pulse_brief_pages")
      .select("id", { count: "exact", head: true })
      .eq("brief_id", b.id)
      .in("status", ["queued", "running"]);
    if ((pending ?? 0) === 0) {
      await db
        .from("pulse_briefs")
        .update({ status: "ready", finished_at: new Date().toISOString() })
        .eq("id", b.id);
    }
  }

  return result;
}
