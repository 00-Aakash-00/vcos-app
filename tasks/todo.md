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
