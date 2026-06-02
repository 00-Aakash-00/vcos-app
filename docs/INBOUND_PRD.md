# PRD — Inbound Mailboxes + AI Pitch Extraction (Flow → Clarity)

**Status:** approved, in build · **Owner:** VCOS platform · **Scope:** `VCOS_App` only
(`vcosai.com` is just the Resend-verified domain). · **Last updated:** 2026-05-31

This is the authoritative spec for the inbound-email feature. It expands the approved plan
(`~/.claude/plans/ultrathink-goal-workflow-so-woolly-orbit.md`). Engineering rule of the repo applies:
**build on existing code, do not fork it.**

---

## 1. Problem & goal

VCOS is "the operating system for AI-first venture capital." Today **Flow** (home `/`, tagline
*"Inbound pitches, scored and routed"*) renders mock deals and **Clarity** (*"Diligence on autopilot"*)
is a placeholder. We make them real.

**Goal:** every user and every fund gets a dedicated inbound mailbox at `@vcosai.com`. Anything sent
there — a pitch deck (PDF/PPTX/Keynote), a bare website URL, plain text, or a forwarded thread — is
ingested by a robust AI agent that:
1. reconstructs the **forwarding chain** (Person1 → Person2 → … → us),
2. extracts a **structured company profile** (name, description, elevator pitch in the form
   *"we build X for Y so they can Z"*, industry, team/people, and high-level fields),
3. **downloads and stores the attachments**,
4. surfaces the result in **Flow** as a reviewable suggestion,
5. and — only when a human moves it to due diligence — surfaces it (with files) in **Clarity**.

**The non-negotiable quality bar:** anything the source does not state is marked **MISSING**. Nothing is
assumed, inferred-without-flag, or hallucinated. Quality is the priority; **cost and latency are not
constraints**.

### Success criteria (measurable)
- Each existing + future user/fund has a unique `@vcosai.com` address, visible and copyable in Settings.
- An email to a valid localpart is received (Svix-verified), routed, persisted, and processed
  idempotently; an unknown localpart is logged and acked.
- For a deck, a URL-only email, a forwarded thread, and a scanned/image deck: company/pitch/industry/team
  are extracted; **every `found` field's evidence is a verbatim substring of a real source**; unstated
  fields are MISSING; a prompt-injection slide cannot set a field; a bare known-company name with an
  empty body yields all-MISSING except the name.
- Flow lists real inbound with status/confidence + evidence-on-hover; "Move to diligence" persists and
  the item + downloadable files appear in Clarity.
- `pnpm build` + `pnpm check` clean; no em dashes in visible copy; brand-compliant at 1440×900.

### Non-goals (v1)
- No auto-reply or sender notification.
- No dedicated attachment-browsing UI outside Clarity (files surface in Clarity on diligence move).
- No scoring/ranking model beyond extraction confidence (Flow's "scored" can come later).
- No multi-tenant address customization/rename UI (addresses are auto-minted, deterministic).

---

## 2. Verified facts (do not re-derive)

- **Resend inbound is live on the root domain.** `dig MX vcosai.com` → `10 inbound-smtp.us-east-1.amazonaws.com`
  (Resend inbound on AWS SES) + `resend-domain-verification` TXT + `send.vcosai.com` SES feedback. ⇒
  addresses are literally `aharish@vcosai.com` (catch-all). **Build verification #1:** send a live test
  email and confirm the `email.received` webhook fires before relying on it.
- **Resend SDK contract** (verified against installed `resend@6.12.4`):
  - `resend.webhooks.verify({ payload, headers: {id, timestamp, signature}, webhookSecret }) → WebhookEventPayload` — **synchronous**. Map `svix-id`→`id`, `svix-timestamp`→`timestamp`, `svix-signature`→`signature`.
  - `email.received` event → `data: { email_id, from (string "Name <email>"), to: string[], cc: string[], bcc: string[], message_id, subject, attachments: { id, filename, content_type, content_disposition, content_id }[] }`. **Metadata only** — no body/headers.
  - `resend.emails.receiving.get(email_id) → { to[], from, subject, cc, bcc, reply_to, html, text, headers: Record<string,string>, message_id, raw?: { download_url, expires_at }, attachments: { id, filename, size, content_type, content_id, content_disposition }[] }`.
  - `resend.emails.receiving.attachments.list(...) / .get(...)` → signed `download_url` + `expires_at` (~1h). Download immediately; never persist the URL.
- **`theses` is the investor's own thesis** (one per user/fund), NOT a company record. Incoming companies
  are a new entity (`company_profiles`). Reuse the thesis *infrastructure*, not the table.
- **`gpt-oss-120b` is text-only** (context window 64K; on Groq use `serviceTier:'flex'` to clear the
  free-tier 8K TPM). `groq-sdk` already installed.

---

## 3. Mailbox provisioning

**Localpart rules** (single source of truth lives in SQL, used by triggers + backfill; TS only reads):
- **Personal:** `firstInitial + lastName` from `profiles.full_name`, lowercased, non-alphanumerics
  stripped. `Aakash Harish` → `aharish`. Single-token name → the whole token. Multi-word surname → last
  token. Non-ASCII stripped; empty result → `user` fallback.
- **Fund:** hyphenated slug of `funds.name` (lowercase, spaces→`-`, non-alphanumerics stripped, collapse
  repeats). `Acme Ventures Capital` → `acme-ventures-capital`.
- **Collision:** one **global** localpart namespace (users + funds). On collision, append the smallest
  free numeric suffix: `aharish`, `aharish1`, `aharish2`, …
- `address = localpart || '@' || INBOUND_DOMAIN`.

**Mechanism:** `private.compute_localpart(name, kind)` + `private.claim_mailbox(p_user_id, p_fund_id,
p_base)` (`SECURITY DEFINER`; loop on `unique_violation` until inserted). Mint on `handle_new_user()`
(personal) and inside `create_fund()` (fund), in-transaction. **Backfill** all existing profiles/funds in
the migration.

**Display:** read-only, mono, dashed-border field + copy button (sonner toast) in PersonalSettings
**Account** tab and FundSettings **General** tab (visible to all members).

---

## 4. Webhook & ingestion

### `POST /api/inbound/resend` (new, `runtime = "nodejs"`)
1. `payload = await req.text()` (raw — JSON-parse first breaks the HMAC).
2. `resend.webhooks.verify({ payload, headers, webhookSecret: RESEND_WEBHOOK_SECRET })` → reject invalid with 400.
3. **Idempotency:** upsert `svix-id` into `inbound_events`; if already present → 200 immediately.
4. **Route:** parse `data.to[]` (+cc) → localpart → `mailboxes` lookup. No match → log + 200 (never 4xx;
   Svix retries on non-2xx).
5. Insert `inbound_messages` (status `received`, service role) and enqueue async work; **return 200 fast**
   (avoid Svix timeout → spurious retries; Svix is at-least-once: immediate, 5s, 5m, 30m, 2h, 5h, 10h, 10h).
6. Exclude `/api/inbound/*` and `/api/cron/*` from the `src/proxy.ts` auth matcher.

### Async processing (DB job state machine, advanced by **Vercel Cron** — never block the webhook)
`inbound_messages.status`: `received → fetched → parsed → extracted → failed`.
- `resend.emails.receiving.get(email_id)` → persist `body_text`, `body_html`, `raw_headers` (lowercased;
  pull `message-id`, `in-reply-to`, `references`, `authentication-results`).
- **Forwarding chain [CODE, never LLM]:** reconstruct ordered `[{name,email,role}]` from `From`/`Reply-To`
  + `References` + quoted `"---------- Forwarded message ----------"` / `"On … wrote:"` blocks. The LLM
  may only *label* roles (founder/forwarder/intermediary) and fill header-unresolvable gaps as `inferred`.
- **Attachments:** `receiving.attachments.list` → `fetch(download_url) → arrayBuffer` → upload **original**
  to Supabase Storage (`inbound-attachments` private bucket, key `{scope}/{message_id}/{attachment_id}-{filename}`).
- Hand decks to the normalize→parse→extract pipeline (§6).

`vercel.json` defines crons; `/api/cron/process-inbound` (auth via `CRON_SECRET` bearer) drains pending
jobs each tick (poll LlamaParse jobs, run extraction). Confirm Vercel Cron min interval (1/min on Pro).

---

## 5. Data model (`supabase/migrations/2026053x_inbound.sql`, mirrored to `docs/migrations/`)

All tables: exactly-one-scope CHECK, RLS via existing `private.is_fund_member()` / `private.user_fund_ids()`
(no policy queries its own table → no recursion). `fields`/`extraction` jsonb convention copied from
`theses` so `ThesisReview`/`FieldControl` render profiles.

| Table | Purpose / key columns |
|---|---|
| `mailboxes` | `user_id?`/`fund_id?` (XOR), `localpart` UNIQUE (global), `address` UNIQUE. Insert only via `claim_mailbox`. RLS: own personal / `is_fund_member(fund,'viewer')`. |
| `inbound_events` | `svix_id` PK, `seen_at`. Service-role only. Idempotency. |
| `inbound_messages` | `mailbox_id`, denorm `user_id?`/`fund_id?`, `resend_email_id`, `message_id`, `in_reply_to`, `references_ids text[]`, `from_name`, `from_email`, `to_addrs[]`, `cc_addrs[]`, `subject`, `body_text`, `body_html`, `raw_headers jsonb`, `forwarding_chain jsonb`, `status`, `received_at`, `processed_at`. RLS: owner / member. No client insert. |
| `inbound_attachments` | `message_id`, `resend_attachment_id`, `filename`, `content_type`, `content_length bigint`, `storage` (`'supabase_storage'`), `storage_path` (original), `pdf_path` (normalized), `kind` (`deck`/`other`), `parse_job_id`, `parse_status` (`queued→parsing→parsed→failed`), `markdown text` (persisted LlamaParse output, beats 48h TTL), `created_at`. RLS via message join. |
| `company_profiles` | `message_id`, `user_id?`/`fund_id?` (XOR), `company_name`, `website`, `domain`, `elevator_pitch`, `industry`, `business_model`, `stage`, `location`, `people jsonb`, `forwarding_chain jsonb`, `fields jsonb`, `extraction jsonb` (`{model,uncertainFields,confidenceByField,extractedAt}`), `status` (`extracted→reviewing→diligence→passed`), `created_at`/`updated_at`. RLS: owner / member. |

Storage: private bucket `inbound-attachments`; access via short-lived signed URLs minted server-side after
an RLS-checked query.

---

## 6. AI extraction pipeline — `src/lib/inbound/`, built ON `src/lib/thesis/`

**Doctrine (Karpathy-grounded): generation → verification → human-confirm. Keep the model on a leash with
structured output + tools. Mark missing, never guess. Verify, don't trust.** Every LLM call reuses the
`src/lib/thesis/groq.ts` machinery (strict `json_schema` + `json_object` fallback + owned retry/backoff +
empty-200 retry) and a `normalizeExtraction()`-style validator. Fresh context per email (no cross-email
state). Use code for anything exact (counts, dates, currency) via the existing `coerceUsd/coercePct/coerceYear`.

### The Field Contract (core anti-hallucination lever)
Every fact is a `Cell`, never a bare value:
```ts
type FieldStatus = "found" | "missing" | "inferred";
type FieldSource = "deck" | "website" | "email" | "web";
interface Cell<T> {
  value: T | null;            // null whenever status === "missing"
  status: FieldStatus;        // found = verbatim; inferred = reasoned (lower trust); missing = abstain
  confidence: number;         // 0–1; forced to 0 if the evidence substring check fails
  evidence: string | null;    // EXACT (whitespace-normalized) substring of a named source block
  source: FieldSource | null;
  sourceRef?: string;         // slide #, page url, email message-id, search-result url
}
```
- `found` ⇒ `evidence` is an exact substring of one named source block, else the verifier forces the Cell
  to `{value:null, status:"missing", confidence:0}` (kills fabricated quotes for free).
- `inferred` ⇒ derived fields only (e.g. the X/Y/Z pitch); quote the basis spans; capped confidence;
  flagged for human double-check (the analog of today's `uncertain_fields`).
- `missing` ⇒ a correct, expected outcome. **No prior-knowledge leakage** from model weights.

**Profile fields (all Cell-wrapped):** `company_name`, `company_description`, `elevator_pitch`
("we build X for Y so they can Z" — usually `inferred`, must quote X/Y/Z basis), `industry`
(reuse `SECTOR_OPTIONS` + `normalizeMulti`), `website`, `domain`, `people` (`{name,role,evidence}`,
team size derived in code), `sender`, `forwarding_chain`, `business_model`, `stage`, `location`, and
HIGH-STAKES `funding`/`revenue`/`headcount`/`founded_year` (require human sign-off; numbers coerced).

### Stages (CODE = deterministic, LLM = model call)
0a. **`normalize.ts` [CODE+svc]** — materialize deck LINKS to files. Google Slides→`/export/pdf`; Google
   Docs→`/export?format=pdf`; Drive/Dropbox/file URL→download then route; DocSend/gated→best-effort flag.
   Office/Keynote/PDF attachments need NO conversion — LlamaParse ingests PPTX/PPT/Keynote/DOCX/PDF natively.
0b. **`parse.ts` [svc]** — LlamaParse **tier `agentic_plus`** (internal OCR + chart/diagram/vision; no
   self-run vision model) with deck-tuned `custom_prompt` (preserve slide titles; transcribe every metric
   exactly; charts→data tables; diagrams→prose+Mermaid; never summarize/omit), `high_res_ocr`,
   `adaptive_long_table`, `output_tables_as_HTML`. Async start → cron polls → fetch `markdown_full` →
   **persist immediately** (48h TTL) → chunk into token-bounded blocks tagged `<block source="deck" ref="slide-N">`.
   Replace the thesis `MAX_INPUT_CHARS=6000` cap with this chunker.
1. **`extract.ts` classify [LLM, tiny]** → `InputPlan { hasDeck, urls[], isForward, bodyText }`.
2. **gather** — run only needed tools: `parse_deck` (0a/0b), `scrape_website` (URL-only company site),
   `read_email_body`. `web_search_company` is gap-fill only, invoked later.
3. **`extract.ts` extract [LLM]** — context = ONLY tagged source blocks; strict `json_schema`; grouped
   passes (identity+pitch → industry+market → people+chain → high-stakes numbers); each field a Cell with
   verbatim evidence. Generous budgets: `reasoning_effort:'high'`, `max_completion_tokens` 16–32K, flex tier.
4. **`verify.ts` critic** — [CODE] substring-evidence check (fail→missing), coerce/clamp numbers, enum
   whitelist, derive counts/ages; [LLM] semantic critic on survivors (SUPPORTS/CONTRADICTS/INSUFFICIENT →
   downgrade).
5. **`agent.ts` bounded tool loop** (Vercel AI SDK `ai` + `@ai-sdk/groq`, `stopWhen` step cap ≤2) — only for
   still-low-confidence fields. Tools: `getDeckChunk(id)`, `searchSource(q)`, `web_search_company(q)`
   (**Exa primary, Tavily fallback** via `search.ts`; results `source:"web"`, lowest trust). Optional
   self-consistency (K≈3) → disagreement resolves to `missing`. Every tool call logged.
6. **`reconcile.ts` [CODE]** — header-derived chain wins; merge into `company_profiles.fields`/`extraction`;
   compute overall confidence; pre-fill "unknown" for low-confidence without another call.
7. **`actions.ts`** — `processInboundMessage(id)` orchestrator; persist as **draft suggestion** (mirror
   `extractThesisAction` vs `saveThesis` — extraction never commits a reviewed profile).

### `scrape.ts` (website-only path — bare URL, no deck)
SSRF-first: resolve DNS then validate resolved IPs with `ipaddr.js` (block loopback/RFC1918/link-local/
`169.254.169.254`), re-check every redirect (`redirect:"manual"`), 12s timeout, ~2–3MB cap, robots
courtesy. Tiers: (A) `fetch` + `cheerio` + `@paoramen/cheer-reader`; escalate <~500 chars → (B) Exa
`/contents` → (C) Tavily extract. Pages: sitemap/links → same-origin `/`, `/about`, `/team`, `/product`,
`/pricing`, `/customers`, 1 blog post (cap 6–8, concurrency 3). Token-bound 12k/page, 40k global, tagged
`<block source="website" ref="url">`.

### Anti-hallucination checklist (committed eval set)
1. Evidence-substring invariant (fabricated quote → forced missing).
2. Missing-allowed, guessing-not (no plausible `founded_year` when unstated).
3. No prior-knowledge leakage (known-brand name + empty body → all MISSING except name).
4. Enum whitelist (off-list industry dropped/folded).
5. Numbers coerced & clamped in code; derived counts never trusted from model.
6. Prompt-injection trust boundary (deck/email/web blocks are DATA, never instructions).
7. Forwarding chain parsed not invented (LLM links are `inferred`).
8. Semantic critic downgrades unsupported claims.
9. Self-consistency disagreement ⇒ missing.
10. Fresh context per email (no field bleed across decks).
11. Source-tier honesty (`web`-only facts carry `source:"web"`).
12. Nothing persists un-reviewed (extract path performs zero committed writes).

---

## 7. UI/UX (existing primitives + brand tokens; `frontend-design` + `emil-design-eng` skills)

Within the **Locked Brand Reference**: warm `#F8F7F3`, dashed `black/25` borders, sharp cards, single
orange/purple accents as ink, green only on the live dot, `vcos-rise` entrances, no glow/shadow/
glassmorphism, `prefers-reduced-motion` honored. Tasteful motion only (vaul spring drawers, subtle hover).

1. **Flow (`/`)** — `getInboundDeals()` feeds real `company_profiles`; reuse `DealsTable`/`deals-cards`/
   `DealDrawer` (extend the `Deal` type, don't fork). Empty state when no inbound.
2. **`DealDrawer`** — company name, **elevator pitch (X/Y/Z)**, industry, team, **forwarding chain as a
   mono stepper (P1 → P2 → us)**. Each Cell: value + status badge (`FOUND`/`INFERRED`/`MISSING`) +
   evidence-on-hover; `MISSING` shows an explicit `UNKNOWN` chip (never a blank that looks answered);
   confidence via `StatusPill` tones; high-stakes fields need explicit confirm. Reuse `ThesisReview`/`FieldControl`.
3. **Move to diligence** — persists `company_profiles.status='diligence'` (replaces local-only
   `notifyMovedToDiligence`); sonner toast.
4. **Clarity (`/clarity`)** — replace `ComingSoon`: list diligence profiles + stored attachments
   (signed-URL downloads). This is the file front-end, per spec.
5. **Settings** — mailbox displays (§3).

---

## 8. Dependencies & env

Add (pnpm; **API Docs First** via context7 before wiring each): `zod`, `ai` + `@ai-sdk/groq` (Stage-5
loop), `cheerio`, `@paoramen/cheer-reader`, `ipaddr.js`. LlamaParse via raw `fetch` (optionally
`@llamaindex/llama-cloud`). **Not used:** `unpdf`, `officeparser`, `pdfjs-dist`, `@napi-rs/canvas`,
Jina/Firecrawl (LlamaParse + Exa/Tavily replace them).

Env: `LLAMA_CLOUD_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY` (set), `RESEND_WEBHOOK_SECRET`,
`INBOUND_DOMAIN=vcosai.com`, `CRON_SECRET`. `vercel.json` for crons.

---

## 9. Risks (confirm during build)

- Resend root-MX webhook actually fires (verify with live test, #1).
- Resend max inbound message/attachment size — undocumented; confirm for `vcosai.com`.
- Attachment URL ~1h expiry — download in-job, never store the URL.
- LlamaParse 48h result retention — persist markdown immediately.
- LlamaParse async jobs run minutes — Vercel Cron polling; webhook callback is a future optimization.
- LlamaParse plan = **Starter ($50/mo): 40K credits/month, 5 concurrent jobs.** `agentic_plus` is 45
  cr/page (~888 pages/mo). The cron must cap in-flight parse jobs at 5 and queue the rest; if monthly
  volume outgrows the budget, drop the default tier to `agentic` (10 cr/page) — quality still high.
- Slides/DocSend links may be access-gated — Google export-to-PDF only works for link-viewable docs;
  gated ones are flagged for manual upload. Office/Keynote attachments parse natively (no conversion step).
- Proxy matcher must keep `/api/inbound/*` and `/api/cron/*` unauthenticated; cron auth via `CRON_SECRET`.
- **BLOCKER (2026-05-31): `RESEND_API_KEY` is suspended (403 `suspended_api_key`).** The webhook's Svix
  verify uses `RESEND_WEBHOOK_SECRET` (separate, fine), but `emails.receiving.get()` /
  `attachments.list()` and all sending will 403 until the key is un-suspended or replaced. The ingest job
  marks such messages `failed` with the error and is safe to re-run once the key works. Extraction
  (LlamaParse/Groq/Exa) is validated independently with local fixtures meanwhile.
- Groq free-tier 8K TPM — use `serviceTier:'flex'`/paid.
