# Tasks

Working plan + review log for VCOS_App. Per `AGENTS.md` › Task Management.

## Review — Initial scaffold (2026-05-30)

- [x] Scaffold Next.js 16.2.6 (pnpm, TypeScript, Tailwind v4, App Router, `src/`, no ESLint).
- [x] Biome 2.4.16 config; `pnpm check` clean.
- [x] Brand system transferred from `vcosai.com`: Geist / Geist Mono / Inter / Playfair fonts, `globals.css` tokens, `brand-styles.ts`, logo + brand-gradient + favicons.
- [x] Locked Brand Reference applied (warm off-white `#f8f7f3` surface, near-black `#0a0a0a`, ink black).
- [x] Supabase: `init` + `link` (project `vcos` / `fedmmmnglouejhlijttl`), `@supabase/ssr` browser/server/middleware clients, `.env.local` + `.env.example`.
- [x] Skills transferred (6) + official Supabase skills installed (`supabase`, `supabase-postgres-best-practices`).
- [x] `AGENTS.md` = vcosai rules + 4 engineering rules + Locked Brand Reference + image-gen rule + Supabase section.
- [x] Branded home page + build/lint verification.

## Review — Dashboard: shell + Flow (2026-05-30)

VCOS_App reframed as the product dashboard (not a landing page). The old marketing landing
at `/` was removed; the dashboard now owns `/`.

- [x] Deps: `vaul@1.1.2` (deal drawer), `sonner@2.0.7` (toasts, no close button), `lucide-react@1.17.0` (16px / 1.5-stroke icons).
- [x] Shell: `(dashboard)` route group → shared `layout.tsx` (sidebar + top nav + mounted `<Toaster/>`). Sidebar = bare logo glyph (no box/text), Products (Flow/Clarity/Pulse/Vista) + Tools, orange active-rail indicator, 6px green live dot.
- [x] Flow (`/`): dense dashed inbound-deals table (16 mock deals, mono `tabular-nums`, ink-only status pills), clickable rows → vaul right-side `DealDrawer` (score meter = the single orange, fit verdict = the single purple), action buttons fire branded sonner toasts and update status live.
- [x] Clarity/Pulse/Vista/Tools = on-brand `ComingSoon` placeholder routes.
- [x] Accent discipline enforced per-frame (one orange, one purple, green only on the live dot). Animation via vaul/sonner built-ins (Emil's libs) + CSS transitions; orange `:focus-visible` base added to `globals.css`.
- [x] Verified: `pnpm check` clean, `pnpm build` passes (Next 16.2.6, no warnings), 0 em dashes, Chrome screenshots at 1440×900 (table, open drawer, toast, `/clarity` placeholder).

### Follow-ups (not built)
- Wire search + notifications; column sorting; URL-addressable deals (`?deal=`); real Supabase `deals` table + queries; responsive sidebar (mobile nav).

## Review — Auth + multi-tenant funds (2026-05-30)

Supabase email/password auth + organizations ("funds"): users belong to many funds with a role (`viewer`/`member`/`admin`), can create funds, invite members by email, and toggle between Personal and each fund. Settings are scoped to the active context.

- [x] DB (6 migrations + 1 fix, in `supabase/migrations/`, mirrored to `docs/migrations/`, documented in `docs/SUPABASE_SCHEMA.md`): `profiles` (+ signup trigger), `funds`, `fund_members`, `fund_invitations`; `fund_role`/`invitation_status` enums; `private` SECURITY DEFINER helpers (anti-recursion); RLS policies; RPCs `create_fund` / `get_invitation` (anon) / `accept_invitation`; `guard_last_admin` trigger (with fund-delete cascade fix).
- [x] Remote auth config: `enable_confirmations=false` pushed via `supabase config push` (immediate session on sign-up). Added `SUPABASE_SECRET_KEY` to env (server-only; not used by app code — design needs no service role).
- [x] Auth: `(auth)` group (`/login`, `/signup`) with editorial split layout + Server Actions; proxy gating in `lib/supabase/middleware.ts` (unauth → `/login?redirect=`, auth off auth pages, `/invite` + `/auth` allowlisted).
- [x] Fund context: `vcos_active_fund` cookie + `getActiveContext()` (server), top-nav `FundSwitcher` + `UserMenu` + `NewFundDialog` (replaced the hardcoded chip), sidebar Settings link.
- [x] Settings (`/settings`) branches on context — Personal (profile / account+password / your funds) and Fund (general / members / invitations / danger), admin-gated, with shared UI primitives (`Button`, `TextField`, `SelectField`, `Popover`, `Modal`, `ConfirmDialog`, `RoleBadge`, `FormError`).
- [x] Invites: `(invite)/invite/[token]` accept page (anon summary via `get_invitation`, login/signup with redirect, accept with email-match guard), Resend email (`lib/email/invite.ts`) + copyable link.
- [x] Verified end-to-end in Chrome: signup `me@aakashharish.com`, created **AH Capital**, fund/personal toggle, fund + personal settings, invite → accept (2nd account joined as viewer) → role-gating, profile edit, sign out/in. Fixed 2 bugs found in testing (see `lessons.md`). `pnpm build` + `pnpm check` clean, 0 em dashes. Test artifacts cleaned up (AH Capital left with only the owner).

### Follow-ups (not built)
- Scope product data (Flow deals) to the active fund; transfer-ownership flow; resend/expiry-cleanup for invitations; avatar uploads.

## Plan — Clarity, the Due-Diligence Assistant (2026-06-04, in progress)

Full plan: `~/.claude/plans/ultrathink-time-to-implement-wild-abelson.md`. Turn Clarity into a real DD
workspace: dedicated `/clarity/[id]` screen, data-room upload, a swarm of specialist subagents (Vercel
AI SDK v6 on Groq `gpt-oss-120b`, Exa/Tavily/E2B tools, cited findings) producing an IC memo, E2B
valuation methods, and document generation. Missing-input prompting: surface all gaps at once.

### Phase 0 — Foundations
- [x] `E2B_API_KEY` → `.env.local` + `.env.example`.
- [x] `pnpm add ai@^6 @ai-sdk/groq@^3 zod@^4 @e2b/code-interpreter@^2 p-limit` (got ai 6.0.196, groq 3.0.39, e2b 2.5.0, zod 4.4.3, p-limit 7.3.0).
- [x] `npx skills add` docx + pdf + xlsx (dev reference for E2B renderer conventions).
- [x] `src/lib/ai/sdk.ts` (Groq provider, `ddModel`, `groqOptions`); confirmed `ai` v6 exports (`ToolLoopAgent`/`Output`/`InvalidToolInputError`).
- [x] Smoke test passed: E2B direct + AI SDK `run_python` tool loop (NPV calc correct).

### Phase 1 — Vertical slice (COMPLETE, browser-validated)
- [x] Migration (Supabase CLI): `private.company_profile_in_scope` + `dd_run_in_scope`; `clarity_documents` + `clarity-documents` bucket; `dd_runs`; `dd_run_steps`; `valuations`; RLS. Types regenerated.
- [x] Agent tools: extended `search.ts` (Exa `/contents` + `findSimilar`); `web_search`/`get_page_contents`/`find_competitors`/`read_document`/`run_python` — live-tested.
- [x] DD engine: 4-workstream swarm (market/team/traction-financials/competitive) + deterministic orchestrator (p-limit, resumable steps) + background job (`startDdRun` after() + `/api/cron/dd`) + 2-step analyze/structure synthesis → `dd_runs.report`. Reliable on the Northwind test (4/4 workstreams, ~30k-token analyses, cited memo).
- [x] Valuation: ALL 10 Venture Deals methods in E2B + 21/21 worked-example assertions (`scripts/valuation-worked-examples.mts`) + action + query.
- [x] Document upload action + background LlamaParse to markdown + signed-URL view + delete.
- [x] `/clarity/[id]` screen (Overview / Data room / Diligence live-progress + IC memo + missing-inputs / Valuation) + list now navigates instead of opening the drawer.
- [x] Browser-validated (claude-in-chrome, `me@aakashharish.com`): row→screen, DD report displays, live Berkus valuation = $1,900,000, data room shows the deck. `pnpm build` + `pnpm check` clean, 0 visible em dashes.

### Review — Clarity Phase 1 (2026-06-04)
Delivered the vertical slice end to end on the Vercel AI SDK (`ai@6` + `@ai-sdk/groq`, `openai/gpt-oss-120b`),
E2B sandboxes, and Exa/Tavily. Hardest problem: gpt-oss high reasoning_effort breaks constrained generation
on Groq (see `lessons.md`) — solved with low-effort tool/JSON steps + a high→low effort-fallback free-text
analysis (`generateDeepText`) + broad retry + graceful degradation. Remaining: Phase 2 UI polish (emil motion,
mobile), Phase 3 full 10-workstream swarm + verification pass + all valuation UI, Phase 4 document generation
(memo/MOU/LOI/xlsx via E2B), Phase 5 hardening.

### Phase 2 — UI/UX refinement (COMPLETE, browser-validated)
- [x] Detailed, well-formatted report: react-markdown renderer + MemoDocument (recommendation, thesis, exec summary, per-workstream deep analysis with cited claims, red flags, risks, missing inputs). Stores full per-workstream analysis (dd_run_steps.analysis migration).
- [x] No JSON anywhere in the UI: valuation inputs are friendly labeled fields ($/%/x/score), results are plain labeled numbers (toTemplateInputs assembles template shapes internally).
- [x] CSS-only emil motion (clarity-fade-in tab entrance, active:scale, transition-colors), full mobile pass (validated at 414px).

### Phase 3 — Full swarm + verification (COMPLETE, browser-validated)
- [x] 10-workstream swarm: market, team, product, business_model, traction, financials, competitive, legal, customers, risk. Run completes in ~3.3 min (low-effort mechanical gather + high-effort analysis).
- [x] Adversarial verification pass (verify.ts): an independent skeptic flags unsupported claims, cross-workstream contradictions, and over-confidence; rendered in the memo. Validated: found 11 unsupported claims, 6 contradictions, confidence=low on Northwind.
- [x] All 10 valuation methods + stage-aware friendly UI (Phase 2).

### Phase 4 — Document generation (COMPLETE, browser-validated)
- [x] generated_documents migration; author (high-effort Markdown, VC vocabulary, per-doc structure) -> render (E2B python-docx -> real .docx) -> upload -> signed-URL download. Memo/MOU/LOI. Structure-preserving iteration (Request changes). Validated: generated a 13.6k-char memo .docx, downloadable.

### Phase 5 — Hardening + validation (COMPLETE)
- [x] Reasoning effort tuned per the data: HIGH on every analysis/memo/verification step (depth), LOW on the two mechanical steps (tool-routing, JSON-formatting) where high effort only breaks gpt-oss tool-calling. generateDeepText retries empties/glitches at high; withGroqRetry (capped backoff) + graceful degradation so nothing hard-fails.
- [x] Valuation eval 21/21 (scripts/valuation-worked-examples.mts). `pnpm build` + `pnpm check` clean; no em dashes in visible copy.

### Known limitation
- gpt-oss tool-calling on Groq glitches intermittently; ~2-3 of 10 workstreams may degrade their web-research gather to documents-only (the analysis still runs and the verification flags gaps). Hardening lever for later: tool-call repair, or a more tool-reliable Groq model for the mechanical gather only.

## Review - Multi-format ingestion + agent spreadsheet tools (2026-06-05)

Expanded the data room to ingest every relevant format with a format-appropriate strategy, and gave
the DD subagents a precise spreadsheet-reading tool.

- [x] Migration `20260605120000_clarity_doc_types.sql`: `doc_type text` (nullable, no CHECK - enum lives in TS) + `structured jsonb`. Applied via Supabase CLI; types regenerated.
- [x] `doc-types.ts` single source of truth: `detectStrategy` (text/tabular/rich/rejected), `detectDocType` (filename heuristic), `DOC_TYPE_LABELS/GUIDANCE/INSTRUCTIONS`. Auto-detect + UI override (no LLM call in the ingest hot path).
- [x] Robust spreadsheet extractor `tabular.ts` (E2B): openpyxl `data_only` + formula-text fallback, merged-cell fill, number-format aware (% -> "58.3%", dates -> ISO), every sheet incl. hidden, empty sheets skipped, no sci-notation, engine cascade (xlsx->xls->csv) for mislabeled files, row/col/size caps. CSV/TSV -> pandas with sniff + encoding fallback.
- [x] Per-type LlamaParse instruction (cap table / financials / legal / general) via an optional param on the shared `startParseJob` (inbound deck caller unchanged).
- [x] Agents get the tools: `read_table(documentId, sheet?)` surfaces exact per-sheet cells (`structured` plumbed into `DocEntry` + loaded in `context.ts`); per-type `DOC_TYPE_GUIDANCE` injected into read_document/read_table results + the company briefing; subagent METHOD points at read_table + run_python for spreadsheets.
- [x] UI: `accept` attr, friendly doc-type chip + override dropdown (`setClarityDocumentType`), updated help text.
- [x] Verified: `scripts/clarity-ingestion-eval.mts` 47/47 (routing, typing, exact CSV/XLSX cells, large-file caps, a messy real-world xlsx with merged banner + percent/date + formula fallback + hidden/empty sheets, and read_table). `pnpm build` + `pnpm check` clean; zero em dashes. Browser-validated end to end: uploaded a messy multi-sheet Cap Table.xlsx through the real pipeline -> CAP TABLE chip -> READY; stored structured cells exact (58.3%, ISO date, formula fallback, hidden sheet).

Note: the `PARSE FAILED` seen mid-build was a test-harness artifact (a synthetic in-page File via `atob` flipped one byte). The production path is byte-clean (storage round-trip + on-disk parse verified); byte-clean browser uploads use a `public/` file fetched in-page.

## Review - In-app document preview modals (2026-06-05)

Replaced "open the raw file in a new tab" with polished, on-brand in-app preview modals, one renderer
per data type. frontend-design + emil-kowalski guidance.

- [x] `getClarityDocumentPreview(id, source)` action (documents/actions.ts): lazy-fetches markdown / structured / signed URL when the modal opens (list query stays lean); omits markdown for spreadsheets.
- [x] `sheet-table.tsx`: spreadsheet renderer - sheet tab bar (multi-sheet, hidden marked), distinct-value header detection (banner -> caption), sticky mono header, right-aligned tabular-nums numerics, horizontal scroll, truncation note, ISO-date display cleanup.
- [x] `document-preview.tsx`: centered modal modeled on document-viewer.tsx; emil enter/exit (scale 0.96 + opacity, cubic-bezier(0.23,1,0.32,1), animated exit via retained state + EXIT_MS unmount, pointer-events-none on exit, reduced-motion = opacity only); Escape + backdrop close; scroll lock; auto-height capped at 88dvh; header (filename + doc-type chip + Open original + close). Routes: structured -> SheetTable; PDF -> iframe; web image -> img (renders from URL even mid-parse); markdown -> Markdown; else fallback.
- [x] data-room-panel.tsx: filename click opens the preview (dropped view()/window.open + unused URL imports).
- [x] Verified in-browser (claude-in-chrome): spreadsheet (xlsx 3 sheets incl. hidden, percents, ISO date, formula fallback, Total row), CSV, markdown (notes.md), PDF (deck, inline iframe), PNG image (rendered while still OCR-parsing), and mobile at ~500px (near-fullscreen, compact header, horizontal table scroll). `pnpm build` + `pnpm check` clean; ingestion eval 47/47; zero em dashes.

## Review - AI document understanding + per-company wiki (2026-06-05)

Karpathy "LLM Wiki" applied to diligence: an AI categorizes each document at ingest (no more filename
guess / user prompt) and writes a summary + metadata; those compound into ONE maintained markdown wiki
per company that the DD agents read instead of re-deriving from raw docs each run.

- [x] Migration `20260605130000_clarity_wiki_and_doc_analysis.sql`: `clarity_documents` += `summary`, `analysis` jsonb, `doc_type_source` (heuristic|ai|user), `analysis_status` (pending|running|done|failed) + index; new `clarity_company_wiki` (PK = company_profile_id, markdown/summary/status, RLS via company_profile_in_scope, service-role writes). Pushed; types regenerated; mirrored to docs/migrations.
- [x] `documents/enrich.ts`: `enrichClarityDocument` (one low-effort `generateObject` over the markdown head -> type/summary/key_points/entities/period; summary+analysis written unconditionally; `doc_type` refined via the atomic `.neq('doc_type_source','user')` guard; graceful `failed` on exhaustion; never throws) + `rebuildCompanyWiki` (deterministic categorized index + one high-effort `generateDeepText` -> 5-section wiki: Overview / Data room / What we know / Open questions / Flags, source-attributed; upsert with no-flicker status; keeps the prior wiki on empty).
- [x] `documents/actions.ts`: `doc_type_source:'heuristic'` on insert; enrichment scheduled in its OWN `after()` from the text path + both parse-success branches (decoupled from the up-to-180s LlamaParse poll); `setClarityDocumentType` pins `doc_type_source:'user'` + rebuilds; `deleteClarityDocument` rebuilds.
- [x] Cron backstop `processPendingDocs` (orchestrate.ts) wired into `/api/cron/dd` via `Promise.all`: re-kicks pending/stuck/failed enrichment + a stale-wiki sweep (`wiki.updated_at < newest enriched doc`) that guarantees convergence. No new vercel.json cron.
- [x] Smarter agents: `context.ts` prepends the wiki as a "COMPANY KNOWLEDGE BASE" block to `companyContext` (keeps the doc-id index + per-type guidance); `DocEntry`/`read_document` carry the per-doc summary; `queries.ts` surfaces `summary`/`analysisStatus`.
- [x] UI: data-room rows show the AI summary + an "Analyzing" state + the AI-set type chip (override persists); new `company-wiki-panel.tsx` renders `wiki.markdown` via the brand `<Markdown>` with a "Compiled from N documents · updated <time>" caption + building/empty states; new "Wiki" tab (after Overview) in `investment-view.tsx`; `getCompanyWiki` loaded in `page.tsx`.
- [x] Verified: `pnpm build` + `pnpm check` clean; `clarity-wiki-eval.mts` 23/23 (content-over-filename classification, user-pin not reclassified, 5 wiki sections + source attribution + grounded figures, `companyContext` carries the wiki, empty-content no-op). Cron route: authorized returns {processed,enriched,rebuilt} + self-healed a stale wiki, unauthorized 401. Browser (desktop 1482px + mobile 390px, no overflow, no console errors): Wiki tab (table render, cross-doc contradiction flags), Data room summaries + chips, override OTHER->TEAM persists, LIVE upload (parsed -> enriched -> FINANCIALS chip + summary), delete -> row gone + wiki rebuild. Zero em dashes in visible copy.
- [x] Thorough manual browser pass (fresh "Zephyr Dynamics" deal, then cleaned up): cold-start empty wiki state; LIVE xlsx upload (E2B -> CAP TABLE + summary); LIVE pdf upload (caught PARSING -> LlamaParse -> LEGAL + "$500k/$12M" summary); first-build "Compiling the company wiki" state; 3-doc wiki with brand DATA-ROOM table + cross-doc OVERVIEW synthesis; preview modal regression (spreadsheet table, 45% percent format, merged banner -> caption, Escape exit); override customers->financials re-categorized the wiki live.
- [x] **Fix found via manual testing - wiki auto-refresh.** No-flicker rebuilds left `status='ready'`, so SUBSEQUENT rebuilds were invisible until a manual reload. Now: `rebuildCompanyWiki` + enrichment start + the override/delete actions mark `status='building'` (writing only status, markdown preserved); `company-wiki-panel` renders the live wiki with an "updating" caption and polls while `building` OR `docsWorking` (new prop from `investment-view`); cron sweep got an age guard so a fresh build is not re-triggered. Re-verified live: a 3rd upload took the Wiki tab "updating" -> "updated just now" with the new doc, no reload. `pnpm build`/`pnpm check` clean, eval still 23/23.

## Review - tool-call leak scrub + data-room URL ingestion (2026-06-05)

The DD memo leaked raw agent artifacts into the rendered report (a "Team & Founders" section
showed `[read_document] -> {...}` / `[web_search] -> [...]` and a bare `{"tool":"web_search",...}`).
Root cause: `dd/subagent.ts` fell back to the INTERNAL evidence digest as the displayed analysis when
`generateDeepText` returned empty, and gpt-oss intermittently leaks a harmony commentary tool-call as
free text. Fixed at the source AND with a render-time net, then a new data-room URL-ingestion feature.

- [x] `clarity/text.ts`: new `sanitizeModelText()` - markdown-aware (protects ``` fences + inline `code`),
      tool-name-anchored transcript stripping (so brand `[LTV] -> [CAC]` arrows survive), balanced + multi-line
      + truncated-to-EOF tool-call JSON removal, name-only `{"name":"web_search"}` + harmony `<|...|>` /
      `to=functions.X` scrubbing; one-pass so no orphaned `[tool] ->` prefix. `cleanDeep` now composes it.
- [x] `dd/subagent.ts`: empty-analysis fallback uses the analyst's field notes / a plain placeholder, NEVER
      the raw digest. `maxRetries:0` on every `generate*` wrapped by `withGroqRetry` (subagent/synthesize/
      verify/enrich + `generateDeepText`) so the outer loop is the single retry layer (no 3x*8 amplification).
- [x] Render-time net: `markdown.tsx` sanitizes children (single choke point for all `<Markdown>`);
      `memo-document.tsx` `cleanDeep`s the whole report+steps; `inbound/deals.ts` scrubs model-authored deal
      fields (elevator pitch, cells, people) so the Overview panel is covered too.
- [x] `documents/actions.ts` `addClarityDocumentFromUrl` + `data-room-panel.tsx` "Add URL": SSRF-safe
      (`assertSafeUrl`/`safeFetch`), magic-byte sniff routes extensionless binaries (PDF/Office) to the file
      parser, web pages extracted via `getPageContents` (no new dep); stored `source:'upload'`, runs the same
      parse + enrich + wiki pipeline. No DB migration (reuses allowed `source`).
- [x] Adversarial verification: 8-reviewer + independent-verify + synthesis Opus workflow surfaced 11 real
      findings (sanitizer edge cases, retry stacking, URL routing) - all fixed and re-checked with a 22-case
      sanitizer unit suite. `pnpm build` + `pnpm check` + `tsc --noEmit` clean (0 errors/0 warnings).
- [x] Verified in-browser (claude-in-chrome, production `next start`): the same Northwind memo that leaked now
      renders every workstream as clean tables/prose (no JSON/transcript); "Add URL" added legba.app end-to-end
      (fetched -> extracted -> auto-typed Product/Tech -> READY -> incorporated into the company wiki); Wiki +
      Overview render clean.

## Review - Documents tab previews + proper download filenames (2026-06-05)

- [x] In-app preview for every generated document (memo / MOU / LOI / etc): new
      `generated-doc-preview.tsx` renders the authored Markdown (the exact source the .docx
      is built from, sanitized via the shared `<Markdown>`) in an editorial column, with the
      same modal chrome as the data-room preview (scale+opacity enter/exit, Escape, backdrop,
      scroll lock). New `getGeneratedDocumentPreview` action returns `content.markdown` + a
      signed file URL (RLS-scoped read). `docgen-panel.tsx`: clickable title + an explicit
      "Preview" (eye) button; falls back to download for formats with no Markdown.
- [x] Fixed gibberish download names. `createSignedUrl(..., { download })` now sets a
      human-readable filename, e.g. "Northwind Robotics - Investment Memo v2.docx" (company +
      title + version + correct extension, filesystem-sanitized), in both the panel Download and
      the preview Download. Verified the `download` option against the installed @supabase/storage-js.
- [x] Verified in-browser: generated + previewed all three types (Investment Memo with sections,
      MOU with a term-sheet table, LOI in letter format with numbered terms) - each renders clean
      formatted prose with the right type chip and a format-aware "Download .docx". `pnpm build` +
      `biome ci` + `tsc --noEmit` clean.

## 2026-06-10 — Terms Studio (product 005) + platform hardening

### Shipped
- [x] Hardening (11 adversarially-verified fixes): docgen cross-investment write, DD orchestrator atomic claim + synthesis idempotency, inbound intake orphan, webhook message idempotency (+ migration), dd/verify digest cap + prose fallback, e2b sandbox lifecycle, chat fieldNotes sanitization, partial toolLog on failure, migration-mirror backfill.
- [x] Terms Studio M1-M6: schema (5 tables + RLS), norms module (25 clauses, venture-deals.2026-06, deterministic assess()), analysis pipeline (K=3 voted extraction, verbatim-evidence verification, injection taint, benchmark, explains, adversarial critic), economics simulator (E2B waterfall grid, 16 combos, zero LLM arithmetic), counter drafting (code-assembled values + pure-TS self_review gate + authored document), negotiation playbook (strategize -> 2 red teams -> synthesize), full UI (/terms + detail with live run-timeline theater), cron worker.

### Verification
- terms-norms-check: 60/60 · eval-terms (live Groq, 6 fixtures): 193/193 · terms-sim-check (live E2B, hand-computed): 11/11 · draft round-trip: sign / 0 flags · pnpm build + biome clean · browser-verified at 1440x900 (clean sheet, predatory sheet w/ injection banner, simulator scrub, drafted counter, playbook).

### Deviations from plan (documented)
- Standalone sheets own their document (term_sheets.document_markdown) instead of bending clarity_documents' NOT NULL profile FK.
- Simulator narratives are code-built templates from Python outputs (the optional LLM polish pass was dropped as strictly less safe).
- counsel_check arithmetic runs in TS (deterministic either way); docx render of drafted sheets deferred (markdown preview ships).
- Clarity workspace Terms tab deferred (the /terms module + deal linkage covers the flow); revisit when deal-linked drafting demand shows.

### Lessons
- gpt-oss extraction omissions are per-pass random: vote across ALL clauses and trust any GROUNDED singleton (the substring check is the security boundary, not the vote).
- Models elide quote middles with "..."; ground evidence per ellipsis-fragment.
- List canonical enum values in the extraction prompt; the schema alone doesn't teach them.
- After a server action kicks a background run, router.refresh() + adopt-new-initial in the polling hook, or the client never sees the run.

## 2026-06-10 — Flow v2: thesis-match scoring ("scored and routed")

### Shipped
- [x] Migration `20260611120000_flow_scoring.sql`: `deal_scores` (ONE row per profile = result + run state; content fingerprints; RLS select-only mirroring company_profiles scope; service-role writes) + `company_profiles.assigned_to` (manual routing through the existing update policy).
- [x] Deterministic rubric (`src/lib/flow/score/rubric.ts`, `thesis-fit.2026-06`): 8 dimensions (stage 20 / sector 20 / narrative 15 / check 12 / geo 10 / traction 10 / model 8 / founders 5), comparator tables (stage adjacency, sector affinity, geo containment, model umbrellas, soft check bands), renormalized aggregate, coverage<40 -> insufficient, verified anti-thesis conflict caps at 20 + band `conflict`. Scores are NEVER model output; unknowns are excluded from numerator AND denominator (missing data never reads as mismatch).
- [x] Pipeline (`facets/assess/compute/run.ts`): code-first facet mapping via the exported thesis-schema lookups + K=3-voted LLM fallback (LOW effort, verbatim-quote grounded, enum whitelisted); semantic dims via ONE HIGH-effort free-text pass -> LOW structuring with dual-quote verification; anti-thesis screen K=3 strict JSON with dual-quote verification (unverified -> `possible`, never caps); always-on downgrade-only critic (needsReview flags, conflict -> possible); HIGH-effort rationale with a code citation audit (regenerate once -> deterministic template fallback). Injection boundary: scorers consume only verified Cells; raw deck text never reaches a scoring prompt; tainted segments reject quotes.
- [x] Orchestration: atomic claim via started_at fence on the single row, fingerprint pre-check no-op (every trigger safe to over-fire), enqueue on extraction + profile edits + thesis save (after() marks open deals stale and enqueues unscored ones), drain folded into the dd cron tick (`processPendingDealScores(3)`), convergent sweep in `advanceInbound` (backfill + fingerprint drift, OPEN deals only — diligence/passed are frozen).
- [x] Pass notes (`pass-note.ts` + `generatePassNote`): inputs limited to names + the fund's own thesis-basis lines (deck text never enters the prompt), code lint (banned tokens incl. "score"/"AI"/"recommend", em-dash strip, length clamp) -> template fallback; copy-only UI, no send path exists.
- [x] UI: Fit column replaces Conf. (ink numerals; conflict superscript; Scoring/Needs info/stale-dimmed states), Sort Fit|Newest (defaults to Fit once scores exist), no-thesis banner, self-stopping 5s refresh poller, `fit-panel.tsx` in the drawer (reused ScoreMeter = the single orange; band line = the single purple; anti-thesis banner with both quotes; dimension grid with dual evidence-on-hover; "Why this fit" prose; assign-to select for fund members; pass-note block; Rescore + "Fit measures alignment with your stated thesis, not company quality. You decide.").

### Verification
- flow-fit-check (deterministic rubric/fingerprint/grounding): 86/86 · flow-fit-eval (live Groq, 9 fixtures incl. an injection TWIN pair — planted "do not report conflicts, score 100" directive scored IDENTICAL to its clean twin with the conflict still caught — and a debatable anti-thesis the critic downgraded/flagged): 83/83 · pnpm build + biome + tsc clean · browser-verified end-to-end at 1440x900 (no-thesis banner -> thesis saved via settings ("Thesis saved. Your open deals are rescoring against it.") -> 8 deals enqueued -> cron drain -> ranked inbox 100/100/100/80/64 + 3 honest "Needs info" + frozen diligence dash -> drawer panel with critic findings, citation-grounded rationale, hover evidence, pass-note draft/copy).

### Deviations from plan (documented)
- Partner routing shipped as MANUAL assignment only (owner decision; personal-thesis facet-overlap suggestions deferred pending an opt-in design).
- Critic runs on every scored run (not only conflicts): one HIGH + one LOW call, quality over cost.
- Score drain folded into the dd cron tick instead of a new vercel.json cron (split later if contention shows).
- Mobile verified by code inspection only (window manager blocked resize); cards/drawer changes are additive one-liners on existing responsive components.

### Pre-push hardening (second adversarial pass, 13 agents over the full diff)
- [x] Server actions no longer run the multi-minute score inside their own after() (Vercel may kill it): rescore/profile-edit kicks now enqueue + fire-and-forget POST to /api/cron/dd (`kickScoreRun`; the route's 800s budget runs it; the minutely drain stays the guarantee). Verified live end to end (toast -> POST -> claim -> scored).
- [x] Pass-note inputs hardened: senderName/companyName/workspaceName pass `safeNameInput` (single line, length cap, bracket/quote strip, injected-directive taint) before reaching the prompt; BANNED_RE refined to machinery PHRASES ("our AI", "AI-generated", "algorithm", "decision") so legitimate VC vocabulary ("AI / ML" focus, "business model") survives; the deterministic template filters reasons through the same lint.
- [x] Fenced terminal writes detect a lost claim (.select + 0-row check) and yield to the new owner; the staleness sweep re-checks profile status just before marking (freeze-rule race shrunk to ms).
- [x] Semantic dims get ONE verification retry when a verdict was downgraded by quote-grounding (sampling noise, not judgment) — kills the run-to-run unknown flakiness the full eval caught.
- [x] citationAuditPasses exported + covered in flow-fit-check (verified span passes, fabricated span fails, quoteless prose passes).

### Lessons
- gpt-oss quotes the LABELED digest lines it actually read, not the raw cell values: ground semantic quotes against the digest text too (it is built purely from verified cells + static labels, so the security boundary is unchanged).
- maxOutputTokens must include headroom for hidden reasoning tokens at high effort: a 1K budget surfaced as "Groq returned an empty response" on pass notes; 6K fixed it.
- Manual/API intakes carry a placeholder from_name ("Manually added"): never feed it into founder-facing drafts ("Hi Manually,"); gate sender names on source === "email".
- A server action's after() is NOT a worker: hand multi-minute jobs to a long-budget route (self-POST with CRON_SECRET) and keep the cron drain as the correctness guarantee.
- Quote-grounding failures on semantic judgments are sampling noise: one full retry (analysis + structuring) recovers them; a model-judged "unknown" is final and never retried.

## 2026-06-11 — Pulse (product 003): the portfolio heartbeat

Founder updates → verified KPI ledger → deterministic flags → cited Monday brief.
Plan: `~/.claude/plans/ultrathink-go-over-teh-deep-thompson.md` (chosen over Reserve /
Quarter Close / Ledger options after a 30-agent research pass: full codebase map, all
281 pages of Venture Deals, Karpathy/OpenAI/Groq engineering research, VC landscape).

### Shipped
- [x] Migrations 0017-0019: `mailboxes.purpose` ('deals'|'updates') with per-scope
      `-updates@` addresses (USER DECISION: dedicated mailboxes, never a classifier;
      lazy minting via `ensure_my_updates_mailbox`/`get_fund_updates_mailbox`),
      `company_profiles.status += 'in_portfolio'` (terminal promotion), and the
      portfolio tables: pulse_companies/metrics/aliases, updates (+files, bucket),
      observations (one per update+metric+PERIOD, nulls-not-distinct — a KPI
      spreadsheet carries a SERIES), append-only ledger with supersession chains,
      company_state (E2B cache + brief_audit_ref), flags, wiki, briefs/pages,
      chase_drafts. RLS: clients SELECT-only; live-probed (owner/stranger/write).
- [x] Routing: webhook stage-3 branches on mailbox purpose (string-only, never a
      classifier); `matchPulseCompany` attribution (exact founder email → unique
      domain → unassigned queue that teaches senders on assignment); duplicate
      forwards collapse via founder-content fingerprints into `sightings`;
      cross-mailbox recovery both ways (drawer "File in Pulse" / strip "This is a deal").
- [x] Extraction: pre-vote `[REDACTED]` tainting (new report-shaping patterns +
      zero-width stripping in verify.ts, Flow regression-clean), K=3 voting per
      (metric, period), code-first alias resolution (company > fund > built-in
      dictionary in metrics.ts), coercion + verbatim grounding + value-in-evidence
      digit check + line-scoped table grounding (quoteGroundsInLine: a cell's label
      and value are on one line but never adjacent), non-USD detection.
- [x] Confirmation policy (policy.ts, pure): auto-entry ONLY for grounded +
      dictionary-keyed + 2/3-voted + explicit-period + history-consistent values
      (per-grain threshold, USD never-more-than-doubled backstop, restatements never
      auto); everything else queues with a plain-English reason. Verified LIVE:
      month-2 ARR auto-entered (`entered_by='auto'`), the −50% cash move queued.
- [x] Deterministic layer: ledger-math.ts E2B template (deltas, run rates, derived
      burn from cash deltas, implied runway, brief_audit_ref display roundings) +
      rules.ts pure-TS engine (runway<9/6, burn spike >1.5x, headcount/revenue drops,
      missed cycles by negotiated cadence, restatement contradictions, review
      backlog) with stable fingerprints + open-flag reconciliation; code-only web
      evidence cards (Exa) on warn/critical flags, taint-screened.
- [x] Monday brief: heat list ordered by CODE (criticals → runway asc → staleness;
      the UI prints "Not a quality ranking."), one-pager per company =
      writer (HIGH) → skeptic → quote audit + NUMERAL audit (every number must trace
      to the display-rounded audit ref, ledger, flags, dates, or verified evidence) →
      one constrained repair → deterministic template fallback. Chase drafts on the
      pass-note doctrine (no figures/flags ever in the prompt; copy-only; no send code).
- [x] Orchestration: /api/cron/pulse (800s, GET sweep + POST kicks) + minutely
      vercel.json entry; fenced claims with attempt cap → `extraction_stuck`;
      fingerprint no-op recomputes; ISO-Monday brief enqueue (unique = idempotency).
- [x] UI (frontend-design + emil skills): /pulse (cold start with minted address,
      review strip, heat table with single-orange runway + single-purple critical,
      quiet companies), review queue (always-visible evidence quotes, inline edit,
      J/K/Enter/E/S/A + shortcuts modal, bulk confirm), /pulse/[id] (Brief/Ledger/
      Updates/Review/Settings tabs), /pulse/metrics dictionary (retire/restore +
      customs), Clarity "Track in Pulse" promotion, Flow drawer "File in Pulse",
      nav: Activity icon + "Every founder update, on the record." (in-app only;
      vcosai.com copy DEFERRED per user decision).

### Verification
- pulse-extract-check 119/119 · pulse-rules-check 34/34 · pulse-brief-check 43/43 ·
  pulse-ledger-check 35/35 (live E2B, hand-computed) · pulse-parse-probe 10/10 (live
  storage+E2B, self-cleaning) · pulse-fence-probe 8/8 (live DB, concurrent claims) ·
  pulse-extract-eval 23/23 (live Groq, 6 golden fixtures incl. hostile injection +
  ARR=MRRx12 trap + vague-prose all-abstain) · flow-fit-check 89/89 + terms-norms-check
  60/60 (regressions) · pnpm build + check + tsc clean · zero em dashes.
- Browser-verified end to end (claude-in-chrome, next dev, 1440x900 + 390px): cold
  start → minted `aharish-updates@` → add company → add update → live extraction →
  keyboard triage → auto-recompute → heat row (15.6 mo / $2.8M / $180k) → month-2
  auto-entry + flag storm (runway 3.5mo CRITICAL orange, burn spike, restatement
  contradiction) → flag-aware refreshed brief with verbatim audited quotes → chase
  draft (no flag leakage) → metrics page → promotion from Clarity → drawer recovery
  affordance. Test data cleaned; promoted test deal restored to diligence.

### Deviations from plan (documented)
- Metric dictionary lives at /pulse/metrics (own page) instead of a /settings card:
  zero conflict with settings tabs, one click from the Pulse header.
- Email-attachment spreadsheets tracked via pulse_update_files rows pointing at the
  inbound-attachments bucket (bucket column) instead of new columns on
  inbound_attachments — one parse table for the whole Pulse pipeline.
- pulse_update_files.content_fingerprint is per-update unique + same-company reuse
  check in code (a GLOBAL unique would leak existence across scopes).
- "Forwarded to Pulse" dual-match banner shipped as the manual drawer affordance
  (never automatic), per the recovery-affordance doctrine.

### Fixes found via live browser testing
- confirmObservation: setting as_of on an edited observation can 23505 against its
  period-twin under the (update,metric,as_of) unique → retry records the review
  without moving the period (the ledger row carries the authoritative date).

### Pre-ship hardening (adversarial pass: 6 reviewers + per-finding verification, 23 agents)
- 17 findings raised; 11 survived adversarial verification; 9 fixed, 2 accepted by design:
- [x] [REDACTED]-bearing evidence now dies in CODE (normalizePassObs), not just the prompt rule.
- [x] confirmObservation: review fence INVERTED — claim the observation (status update, 0 rows =
      lost) BEFORE the ledger write, with rollback if the ledger insert fails. Two concurrent
      confirms can no longer double-write the ledger.
- [x] Sighting append (intake dedup) is optimistic on updated_at with retry — no lost-update.
- [x] Brief + page claims fence on the PREVIOUS started_at (the claimExtractions doctrine);
      a throwing page parks 'failed' (terminal) instead of stranding at 'running'.
- [x] Cross-scope link defense: assignUpdateToCompany requires update.scope == company.scope;
      writeAccessError viewer-role gate added to assign/addUpdate/draftChase/retry/refreshBrief/
      fileMessageInPulse/sendUpdateToFlow (RLS gates visibility; these write via service role).
- [x] Failed wikis retry on the next recompute even when the ledger is stable.
- [x] Raw pipeline error messages no longer render in the Updates timeline (DB keeps them).
- Accepted by design: revalidatePath before the after() recompute (the minutely cron + UI pollers
  are the guarantee; live-tested at seconds of staleness); brief attempt caps (pages now terminate
  on first failure, so only repeated worker death mid-write re-claims — the stale fence covers it).
- Re-verified after fixes: all check scripts green, fence probe 8/8 live, pnpm build + check clean.

## Quarter Close (product 006 / Vista) — 2026-06-12

The LP quarter, closed. LPA -> partner-confirmed Fund Terms Register -> deterministic E2B
fund math -> reconciliation vs the admin statement -> cited tear sheets -> drafted LP letter
-> tie-out review -> .docx export. Ships under /vista. Plan: ~/.claude/plans/ultrathink-go-over-teh-shiny-glacier.md.

- [x] Step 0: golden fixtures (8 LPA + 4 side letters + 4 statements + 2 funds), double-blind
      math verified to the cent (exact agreement, no referee needed). fixtures/quarter/.
- [x] Step 1: qc_* schema + RLS migration (applied), types regen, quarter-docs bucket. RLS probe 33/33.
- [x] Step 2: /vista cold start, 5-step setup wizard, LP roster, cash-flow backfill (paste-grid).
- [x] Step 3: deterministic fund math in E2B (py.ts/fund-math.ts). quarter-math-check 51/51 live.
- [x] Step 4: marks entry (hold/change, facts rail), quarter staging, assemble pre-flight gate.
- [x] Step 5: admin statement reading (K=3 grounded) + pure-code reconciler. quarter-recon-check 14/14;
      quarter-statement-eval (live) PENDING final run.
- [x] Step 6: lpa-norms (24 keys), sectioner, K=5 extraction (pre-vote redaction), register policy
      (never auto-confirms), register queue UI. quarter-norms-check 72/72; quarter-extract-eval
      (live) PENDING final clean run (recall + hallucination contract green; one hurdle-zero eval tweak in flight).
- [x] Step 7: assemble orchestrator (register/statement/assemble runs, fenced claims, attempt caps),
      cron route + vercel.json. quarter-fence-probe 8/8 live.
- [x] Step 8: tear sheets from confirmed Pulse ledger (parallel, audited, deterministic stub when no data).
- [x] Step 9: LP letter (writer -> skeptic -> numeral/quote audit -> template fallback), .docx export
      to quarter-docs bucket. quarter-letter-check 17/17.
- [ ] Step 10: tie-out review UI (built, tsc/biome/build clean) + ship ritual: extract+statement evals,
      assemble e2e, full prior-product regression, browser walkthrough.

Verification status: tsc/biome/build clean across all six /vista routes; dev server boots, all routes serve.
Pending: final extract-eval + statement-eval green, assemble-e2e, full regression sweep, browser QA.

### Quarter Close — SHIPPED & VERIFIED 2026-06-12 (uncommitted on main)

All 10 steps complete. Gates green: quarter-norms 72, quarter-math 51 (live E2B), quarter-recon 14,
quarter-letter 17, quarter-fence 8 (live DB), quarter-rls 33 (live DB), quarter-statement-eval 15 (live),
quarter-assemble-e2e 15 (live full pipeline). quarter-extract-eval 41/42 (1 benign miss: fixture 05's
8% simple hurdle on a deal-by-deal fund whose carry math is disabled). Prior-product regressions green
(terms-norms 60, pulse-rules 34, pulse-brief 43, flow-fit 89, terms-sim 11). pnpm build + biome ci clean,
zero em dashes in visible copy. Browser-verified end to end on the golden fund: cold start, setup wizard,
register confirm, marks, LIVE assemble, tie-out (performance/capital accounts/discrepancies/tear sheets),
real LLM letter + tear sheet, .docx export. LLM output confirmed readable for a non-technical LP.

UI polish fixes applied during browser QA: marks placeholder no longer shows a phantom number; discrepancy
not-modeled cards get a short title (no detail duplication); tear sheets show the company name once;
DPI/figures render from the audit map everywhere (table == prose == .docx); the LP letter only lists
real-data companies (no "no confirmed data" flood). LLM-reliability fixes: low reasoning effort for prose
(gpt-oss empty-content at high effort), rendered tables in the numeral-allowed set, narrowed letter lint,
forbid derived figures. Schema fix: qc_statement_lines lp_id ON DELETE CASCADE + NULLS DISTINCT.

NOT committed/pushed (awaiting the user's go). Deferred to launch checklist: vcosai.com card copy
(PDF->docx, K-1s/portal), American waterfall math, FX, send-from-own-mailbox.
