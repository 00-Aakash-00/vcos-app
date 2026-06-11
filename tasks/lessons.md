# Lessons

Patterns captured after corrections. Per `AGENTS.md` › Self-Improvement Loop. Review at session start.

## Supabase RLS multi-tenancy (funds)

- **A member-SELECT policy returns co-members' rows too.** `fund_members` SELECT is
  `fund_id in (select private.user_fund_ids())`, so any member can read *all* rows of
  funds they belong to. A "my funds / my role" query MUST filter `.eq("user_id", uid)`
  explicitly — otherwise it returns other members and you pick the wrong role.
  (Surfaced as: an invited viewer rendering the admin settings view.)
- **`ON DELETE CASCADE` fires child row triggers.** Deleting a `funds` row cascades to
  `fund_members`, firing the per-row `guard_last_admin` BEFORE DELETE trigger, which then
  aborts the delete (it sees the fund's last admin being removed). A sole admin could
  never delete their own fund. Fix: in the guard, allow the delete when the parent fund
  no longer exists (`not exists (select 1 from funds where id = old.fund_id)`) — that
  uniquely identifies a fund-delete cascade vs. a direct leave/remove.
- **Anti-recursion = SECURITY DEFINER helpers in a `private` schema, never `FORCE` RLS.**
  Plain `ENABLE` (not `FORCE`) RLS lets the `postgres`-owned definer functions bypass RLS,
  which is exactly what keeps `fund_members` policies from recursing. Grant `USAGE` on the
  `private` schema to `authenticated` so policies can call the helpers; do NOT revoke their
  EXECUTE from `authenticated`.

## gpt-oss-120b on Groq + Vercel AI SDK (Clarity DD engine)

- **High reasoning_effort breaks CONSTRAINED generation.** At `reasoningEffort: 'medium'|'high'`,
  gpt-oss-120b spontaneously emits invalid/extra tool calls (its harmony `commentary`/browser
  channel) that Groq rejects with non-retryable 400s ("Tool choice is none, but model called a
  tool", "parameters did not match schema", "Parsing failed"). This breaks BOTH tool-calling
  (`generateText` + tools) AND structured output (`generateObject`), and it's input-dependent so
  retries on the same call don't fix it. **Fix:** run the tool-gathering loop and JSON-structuring
  at `reasoningEffort: 'low'` (clean tool calls), and get depth from a separate FREE-TEXT analysis
  pass that pursues high effort first then steps down (high→medium→low) — free text has no
  schema/tool surface to violate. See `generateDeepText` in `src/lib/ai/sdk.ts`. Simpler tool
  schemas (drop optional params) also cut the glitch rate.
- **Inject Python inputs as base64 JSON, not a Python literal.** `INPUTS = ${JSON.stringify(x)}`
  breaks in Python on `false`/`true`/`null`. Use `json.loads(base64.b64decode("...").decode())`.
  See `src/lib/clarity/valuation/run.ts`.
- **The AI SDK's auto tool-loop can't be made fully reliable for gpt-oss** because of the above;
  wrap every model call in `withGroqRetry` (retries the broad family of gpt-oss glitch messages,
  with a CAPPED backoff `min(700*2^i, 8000)` so a glitch loop can't add minutes) and add graceful
  degradation so a workstream never hard-fails.
- **Effort split is validated, not just theoretical.** Measured on the same 10-workstream DD run:
  high reasoning_effort on EVERY step = ~9.6 min with 1/4 gathers degrading; high only on the
  free-text analysis/memo/verification steps + low on the mechanical tool-gather and JSON-structure
  steps = ~3.3 min with the SAME analysis depth. Reasoning effort on the mechanical steps adds zero
  analytical value and only triggers the gpt-oss tool-call glitch. So: max effort where the model
  REASONS (free text), low where it just routes tools or formats JSON.

## Multi-format data-room ingestion (Clarity)

- **Parse by strategy, not one pipeline.** `detectStrategy(filename, contentType)` routes to
  text / tabular / rich / rejected. Text (.txt/.md/.json) is read inline; spreadsheets get
  deterministic extraction; everything else goes to LlamaParse. See
  `src/lib/clarity/documents/doc-types.ts`.
- **Read spreadsheets literally, with the right tool per format - never via a vision parser.**
  Real cap tables / models have no consistent structure (title banners, merged headers, multiple
  tables, blank rows, hidden model sheets, formulas, %/date formats). `.xlsx/.xlsm` -> **openpyxl**
  with `data_only=True` (computed formula values, falling back to the formula text when there is no
  cached value), **merged cells unmerged** by filling the top-left value, **number formats honored**
  (a percent cell of 0.583 -> "58.3%", never misread; dates -> ISO), **every sheet incl. hidden**,
  empty rows/cols trimmed, numbers printed without scientific notation. `.xls` -> **xlrd**.
  `.csv/.tsv` -> **pandas** (delimiter sniff + encoding fallback). An **engine cascade** handles
  mislabeled files. See `src/lib/clarity/documents/tabular.ts`; regression test
  `scripts/clarity-ingestion-eval.mts`.
- **For the markdown header, score rows by DISTINCT values, not cell count** - a merged banner
  repeats one value across the row (count high, distinct = 1), so distinct-count treats it as
  context and finds the real header.
- **Give the agents the spreadsheet tool, not just the prose.** A `read_table(documentId, sheet?)`
  tool returns the exact per-sheet cells so subagents read precise numbers and compute with
  run_python, instead of re-parsing a flattened table. Store `structured` jsonb on the row, plumb it
  into `DocEntry`, expose via `read_table`. Per-type comprehension guidance (`DOC_TYPE_GUIDANCE`) is
  injected into every read_document/read_table result and the company briefing.
- **Share-with-care a parser default.** `startParseJob` is used by BOTH the clarity data room and
  the inbound deck pipeline. Adding the per-type instruction as an OPTIONAL param defaulting to the
  deck wording keeps the inbound caller byte-for-byte unchanged. Always grep callers before changing
  a shared signature.
- **Browser test gotcha:** `mcp__claude-in-chrome__file_upload` no longer accepts host paths, and a
  File synthesised in-page from `atob` corrupted one byte (breaking the xlsx zip). The real pipeline
  was clean (storage round-trip + on-disk parse both byte-perfect). For a byte-clean browser upload,
  stage the file under `public/` and have the page `fetch()` it into a File - no base64 round-trip.

## In-app preview modals (Clarity data room)

- **Per-type renderers, lazy-fetched.** The list query stays lean (metadata only); a
  `getClarityDocumentPreview(id, source)` action fetches `markdown`/`structured` + a signed URL only
  when the modal opens. Route by data: `structured` -> sheet-tabbed table; PDF -> iframe; web image ->
  `<img>`; else markdown -> the existing `Markdown` renderer; else download fallback. See
  `src/components/clarity/investment/document-preview.tsx`.
- **Render PDFs/images from the URL before parsing finishes.** They only need the signed URL, so do
  NOT gate the fetch on `parse_status='parsed'` - an image previews instantly while its OCR still runs.
  Only Office/text fall back to a "still reading" state until their markdown lands.
- **emil-correct modal:** centered, `transform-origin: center`, content `scale(0.96)->1` + opacity,
  backdrop opacity-only, easing `cubic-bezier(0.23,1,0.32,1)`, ~200ms. For a real animated EXIT (not
  just enter), retain the doc in local state and unmount on a timeout (`EXIT_MS`) after `open` flips
  false; add `pointer-events-none` on the exiting overlay so a click during the exit passes through.
  `prefers-reduced-motion` -> opacity only (`motion-reduce:transform-none`).
- **`h-full` does not resolve in a `flex items-center` parent** the way you expect - the modal
  collapsed to content height. Use a definite cap (`max-h-[88dvh]`) on the modal and give each renderer
  its own height/scroll (`max-h-[68dvh] overflow-auto` for the sheet, `h-[80dvh]` for the iframe). This
  also makes the modal hug small content instead of leaving an empty box.
- **Spreadsheet table polish:** detect the header row by DISTINCT-value count (same as the extractor)
  so a merged banner becomes a caption, not the header; right-align numeric/percent/currency cells with
  `tabular-nums`; strip a midnight time from ISO datetimes for display (`...T00:00:00` -> date).

## AI document understanding + per-company wiki (Clarity, Karpathy LLM-Wiki)

- **Two cheap layers beat one big one.** Per-document enrichment (classify + summary +
  key_points/entities/period) runs as ONE `generateObject` at `reasoningEffort 'low'` (the reliable
  path for gpt-oss constrained output); the per-company **wiki** is ONE `generateDeepText` (free text,
  high effort) over the per-doc SUMMARIES, not the raw docs. The wiki re-synthesizes on every data-room
  change and is prepended to the DD agents' `companyContext` (which is also their degrade fallback, so
  the wiki hardens the weakest link). See `src/lib/clarity/documents/enrich.ts`.
- **`source` is NOT classification provenance.** `clarity_documents.source` has a CHECK
  `('upload','email')` - writing `'ai'` to it throws. Classification provenance lives in a NEW
  `doc_type_source` column (`heuristic` -> `ai` -> `user`). Always grep a column's CHECK before reusing it.
- **Don't clobber a user override - guard at the DB, not in code.** The AI's `doc_type` write is an
  atomic conditional update: `.update({doc_type, doc_type_source:'ai'}).eq('id',id).neq('doc_type_source','user')`.
  No read-then-write race. The summary/analysis fields write unconditionally; only `doc_type` carries the guard.
  The override action sets `doc_type_source:'user'`, which makes the guard sticky forever.
- **The cron staleness sweep is the convergence guarantee.** A per-doc "rebuild only when nothing is
  mid-analysis" guard has a TOCTOU hole (two docs finishing in overlapping txns can both skip the final
  rebuild). Make that guard advisory and add a cron sweep that rebuilds any wiki whose `updated_at` <
  its newest enriched doc's `updated_at` (or `status in (building,failed)`), skipping profiles still
  mid-analysis. This also self-heals out-of-band doc changes (verified: a direct DB edit bumped a doc's
  `updated_at` and the very next cron tick rebuilt that wiki). Fold it into the existing `/api/cron/dd`
  via `Promise.all([processPendingRuns(), processPendingDocs()])` - no new vercel.json cron.
- **Decouple enrichment from the LlamaParse poll.** `processClarityDocument`'s parse loop can run ~180s
  in one `after()`; schedule `enrichClarityDocument` in its OWN nested `after()` after each parsed-update
  (Next.js explicitly supports nested `after`, see node_modules/next/.../after.md). On serverless they
  share the invocation budget, but the cron backstops any killed task.
- **Make key_points carry numbers.** The wiki can only flag a cross-document contradiction if the
  conflicting figures survived into two summaries, so the enrichment prompt must capture headline metrics
  WITH values (ARR/MRR, raise, burn, top-customer %). Validated: the wiki caught a founder note's "$1.2M
  ARR" vs "$87.6k derived from the customer CSV" and listed it under Flags.
- **Browser upload without the host-path gotcha:** stage the file under `public/`, then in-page
  `fetch('/file')` -> `new File([blob], name)` -> set a hidden `<input type=file>`'s `.files` via a
  `DataTransfer` and dispatch a bubbling `change` event. This drives the real upload server action
  byte-clean. (`mcp__claude-in-chrome` screenshots cap at a fixed logical width; check `window.innerWidth`
  to know the true CSS viewport - here a "1440" resize still rendered at 390px until the OS window grew.)
- **A no-flicker rebuild still has to drive the UI to refresh.** First version kept the live wiki
  visible during a rebuild by leaving `status='ready'` (only the FIRST build set `building`). Result,
  caught only by live manual testing: every SUBSEQUENT rebuild was invisible until a manual reload (the
  panel polls only while `status='building'`, and the data-room poll stops the moment the doc goes Ready,
  which is exactly when the rebuild starts). Fix: mark `status='building'` at the START of every rebuild
  AND at enrichment start (and synchronously in the override/delete actions), writing ONLY `status` so the
  existing markdown stays visible (no flicker); the panel renders the live content with an "updating"
  caption and polls while `status==='building'` OR while any document is still parsing/analyzing
  (`docsWorking`, passed down) - the latter covers the user sitting on the Wiki tab before the first poll
  observes `building`. The cron stale-wiki sweep gained an age guard so a fresh in-flight build is not
  redundantly re-triggered. Validated live: uploaded a 3rd doc and the Wiki tab went "updating" ->
  "updated just now" with the new doc, zero manual reload.

- **Never run `pnpm build` (or a 2nd `pnpm dev`) while a `pnpm dev` server is live - they share `.next`.**
  During browser QA I ran `rm -rf .next && pnpm build` while the user's `next dev` was running. They write
  the same `.next/dev` Turbopack persistent cache, which corrupted it: `Persisting failed: Unable to write
  SST file`, `Another write batch or compaction is already active`, and missing `middleware-manifest.json`
  -> the dev server served `Internal Server Error` on every route. A single in-flight server action POST also
  got orphaned (client stuck "Adding") because HMR recompiled its module mid-request. Lessons: (1) for
  browser verification, build ONCE then serve the PRODUCTION build with `next start` (no dev persistent-cache
  layer, stable, and it is what deploys) rather than fighting `next dev`; (2) if you must touch `.next`, stop
  ALL `next` processes first (`pgrep -f next-server | xargs kill -9`; the worker's process title is
  `next-server`, so a path-based `pkill -f VCOS_App` misses it); (3) the production `next build` is the
  authoritative compile/typecheck signal - a flaky Turbopack DEV cache is an environment issue, not a code defect.
- **gpt-oss (harmony) leaks tool-call artifacts into FREE TEXT, so sanitize at the render choke point too.**
  Findings/reports were `cleanDeep`'d, but the leak surfaced because (a) an empty deep-analysis pass fell back
  to the internal `[tool] -> {json}` evidence digest as the displayed body, and (b) the model emits a bare
  `{"tool":...,"arguments":...}` / `<|channel|>commentary` as text. Fix the source (never display the digest)
  AND scrub at render. The scrubber MUST be conservative + markdown-aware: anchor transcript detection to the
  ACTUAL tool names (or it eats brand `[LTV] -> [CAC]` transformation arrows), protect ``` fences / inline
  `code` (or it eats legitimate JSON/config samples), and handle multi-line + token-truncated (unbalanced)
  tool-call blocks (a balanced-bracket scan alone misses the truncated tail). An adversarial multi-agent
  review caught all of these edge cases that a single pass missed - verify scrubbers against false positives,
  not just leaks.
- **A KPI spreadsheet is a SERIES, not a value: group extraction votes by (metric, period), never by metric.**
  The first Pulse grouping keyed votes on metric alone with first-mention-wins, so a 3-month MRR table kept
  March and silently dropped April/May. Uniqueness had to move with it: pulse_observations went from
  (update, metric) to (update, metric, as_of) NULLS NOT DISTINCT, and backfill auto-entry threads each
  accepted point into the in-memory history so month N+1 checks against month N from the same run.
- **Contiguous substring grounding cannot verify table cells; add line-scoped ordered-token grounding.**
  In `| MRR | 88000 | 95000 |` the label and the April value are both verbatim but never adjacent, so the
  model's honest quote "MRR | 95000" failed `quoteGrounds` across all three temps. `quoteGroundsInLine`
  (every quote token present IN ORDER within a single source line) keeps the security boundary — cross-row
  stitches and fabricated values still die — while letting table evidence ground.
- **Sibling-row uniques can break the second half of a two-write action: degrade the metadata, keep the audit.**
  Confirm-with-edits wrote the ledger row, then 23505'd updating the observation's as_of (its period-less
  twin already held that (update, metric, as_of) slot) — the figure was IN the ledger but still showed
  "needs review". When a unique can collide on the cosmetic half of a write pair, retry without the
  colliding field rather than failing or reordering: the ledger row is the authority; the observation
  just needs its reviewed status.
- **Live-clicking a reflowing queue: act bottom-up.** Confirm/skip removes rows and shifts everything below
  the cursor up one slot; a top-down click sequence hits the WRONG row on the second click (we skipped the
  dated burn instead of its period-less twin). Bottom-up actions leave upper rows' coordinates stable —
  or re-screenshot between actions.
- **Never leave a literal NUL byte in source: it silently blinds every grep after it.** A group-key
  separator written as a RAW 0x00 byte made ugrep classify extract.ts as binary, so greps over the file
  returned empty with no warning - which fooled two review agents (one reported redactTainted "never
  called") and a manual sweep alike. GitHub diffs would have shown the file as binary too. Write control
  characters as escape sequences (backslash-u0000 inside the template literal); same runtime string,
  text-clean file. When a grep over a file you KNOW has content returns nothing, check `file <path>`
  before trusting the result.
