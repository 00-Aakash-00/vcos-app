# Deploying VCOS_App to Vercel

This app builds and runs on Vercel, but it is **not** a Hobby-tier app: it relies on
five cron jobs that tick every minute and on background functions that can run for
several minutes. Read the prerequisites before you deploy.

## 1. Hosting plan (required)

`vercel.json` declares five cron jobs at `* * * * *` (every minute), and four of the
cron route handlers export `maxDuration = 800` (`/api/cron/dd`, `/api/cron/terms`,
`/api/cron/pulse`, `/api/cron/quarter`; `/api/cron/process-inbound` uses 60s).

- **Vercel Pro (or Enterprise) is required.** Hobby caps cron jobs at one run per day
  and at most two jobs, and functions at 60s — it cannot run this app's pipelines.
- **Fluid Compute must be enabled** for the 800-second function duration. Without it,
  long DD / Terms / Pulse / Quarter runs are killed mid-flight (the minutely cron still
  re-claims stale runs, but each attempt is truncated).

The crons are the correctness backstop for every async pipeline (inbound extraction,
diligence runs, thesis-fit scoring, terms analysis, pulse extraction, quarter assemble).
Server actions kick work immediately via a self-`POST` to `NEXT_PUBLIC_SITE_URL`; the
minutely cron drain guarantees nothing is stranded.

## 2. Build settings

- **Package manager:** pnpm (`packageManager` is pinned in `package.json`). Vercel
  auto-detects it.
- **Node:** `>= 20.9.0` (set in `engines`). Use Node 20 or 22 in the Vercel project.
- **Build command:** `pnpm build` (default). **Install:** `pnpm install`.
- Middleware entrypoint is `src/proxy.ts` (this Next 16 renamed `middleware.ts`); no
  config needed, Next picks it up.

## 3. Environment variables

Set every variable from `.env.example` in the Vercel project (Production + Preview).
`NEXT_PUBLIC_*` values are inlined at build time, so set them before the first build.

| Variable | Scope | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public | `sb_publishable_…` key |
| `SUPABASE_SECRET_KEY` | server | `sb_secret_…`; bypasses RLS, server-only |
| `RESEND_API_KEY` | server | transactional + inbound email |
| `RESEND_FROM_EMAIL` | config | must use a Resend-verified domain |
| `RESEND_WEBHOOK_SECRET` | server | from the prod `email.received` webhook (see §5) |
| `GROQ_API_KEY` | server | `openai/gpt-oss-120b` |
| `LLAMA_CLOUD_API_KEY` | server | deck/document parsing |
| `LLAMAPARSE_MODE` | server | optional; defaults to `parse_page_with_agent` |
| `EXA_API_KEY` | server | company research (primary) |
| `TAVILY_API_KEY` | server | company research (fallback) |
| `E2B_API_KEY` | server | sandboxed Python (valuations, fund math, doc render) |
| `CRON_SECRET` | server | random token; Vercel Cron sends it as `Authorization: Bearer` |
| `INBOUND_DOMAIN` | config | catch-all domain for inbound mailboxes |
| `NEXT_PUBLIC_SITE_URL` | public | the deployed origin, e.g. `https://app.example.com` |

`SUPABASE_DB_PASSWORD` is only for the Supabase CLI (migrations); it is not needed in
the Vercel runtime.

## 4. Supabase

- Point at a Supabase project with **all migrations in `supabase/migrations/` applied**
  (`supabase db push`), with auth email confirmations disabled (immediate session on
  sign-up), and the storage buckets created by the migrations
  (`inbound-attachments`, `clarity-documents`, plus the pulse and quarter buckets).
- The app's design uses RLS for client access; the service key is server-only.

## 5. Resend inbound webhook

After the first deploy, create (or repoint) the Resend `email.received` webhook to
`https://<your-domain>/api/inbound/resend`, copy its signing secret into
`RESEND_WEBHOOK_SECRET`, and redeploy. The webhook route verifies the Svix signature
on the raw body, so it must reach the deployed HTTPS endpoint (localhost needs a tunnel;
see `pnpm inbound:local`).

## 6. Pre-deploy checklist

- [ ] `pnpm build` is green and `pnpm run ci` (biome) is clean.
- [ ] Vercel project is Pro with Fluid Compute enabled.
- [ ] All env vars from §3 are set for Production.
- [ ] Supabase migrations applied; buckets exist.
- [ ] `CRON_SECRET` generated and set.
- [ ] After deploy: Resend webhook repointed to the live `/api/inbound/resend` and its
      secret set; redeploy.
