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
