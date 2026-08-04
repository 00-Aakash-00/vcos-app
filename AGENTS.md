# Project Instructions — VCOS_App (Platform)

This repository is **VCOS_App**, the actual VCOS product/platform. The marketing
site lives in the sibling `vcosai.com` repo. Branding, color palette, and font
hierarchy are shared with `vcosai.com`; the operative surface direction for this
app is the **Locked Brand Reference** below.

- **Package Manager:** Always use `pnpm` for package management.
- **Linter/Formatter:** Use `biome` (not ESLint/Prettier). `pnpm check` formats + lints + organizes imports.
- **Styling:** Tailwind CSS v4 (PostCSS plugin, `@theme` tokens in `globals.css`).
- Any instruction that would otherwise reference `CLAUDE.md` should be treated as a reference to `AGENTS.md`.

## Workflow Orchestration

### 1. Plan Node Default

- Enter plan mode for any non-trivial task (3+ steps or architectural decisions).
- If something goes sideways, stop and re-plan immediately.
- Use plan mode for verification steps, not just building.
- Write detailed specs up front to reduce ambiguity.

### 2. Subagent Strategy

- Use subagents liberally to keep the main context window clean.
- Offload research, exploration, and parallel analysis to subagents.
- For complex problems, throw more compute at them via subagents.
- One task per subagent for focused execution.

### 3. Self-Improvement Loop

- After any correction from the user, update `tasks/lessons.md` with the pattern.
- Write rules for yourself that prevent the same mistake.
- Iterate on these lessons until mistake rate drops.
- Review lessons at session start for the relevant project.

### 4. Verification Before Done

- Never mark a task complete without proving it works.
- Diff behavior between main and your changes when relevant.
- Ask: "Would a staff engineer approve this?"
- Run tests, check logs, and demonstrate correctness.

### 5. Demand Elegance (Balanced)

- For non-trivial changes, pause and ask if there is a more elegant way.
- If a fix feels hacky, implement the elegant solution.
- Skip this for simple, obvious fixes; do not over-engineer.
- Challenge your own work before presenting it.

### 6. Autonomous Bug Fixing

- When given a bug report, fix it directly without hand-holding.
- Point at logs, errors, and failing tests, then resolve them.
- Require zero context switching from the user.
- Fix failing CI tests without being told how.

## Skills

These skills encode how non-trivial work gets built, hardened, and styled here. Use them deliberately; copy and image-generation skills (`page-cro`, `copywriting`, Higgsfield) are referenced in their own domain sections below.

- **`closed-loop-orchestration`** — reach for it before writing code past a trivial one-liner (a feature, refactor, migration, bug hunt, audit, eval or prompt tuning), when fanning work out to subagents, or when you must independently verify a result or finding before trusting it. Stand up a legality gate (`pnpm build` + `pnpm check`) and a reward (tests, evals, or a browser run), then drive implement → gate → reward → refine until green, and finally re-run the gate and reward yourself to verify (verify with something other than what produced the work). Skip it only for a one-line fix, a config tweak, or a plain question.
- **`adversarial-workflow-loop`** — harden, don't build: use it AFTER `closed-loop-orchestration` has a non-trivial change green, before calling it done. Break it by logic and limits (not security): a code-logic adversary fan-out over the complete logic, plus your own hands-on browser pass. For LLM output you are the judge (LLM-as-judge), and never gauge an LLM feature's correctness with a keyword or semantic-similarity test, judge it or pin the grounded part deterministically (quality over cost, per Karpathy). Fix every confirmed flaw (or explicitly accept it as out-of-scope), then re-run until two consecutive rounds find no new blocking flaw.
- **`frontend-design` + `emil-design-eng` (Emil Kowalski)** — load BOTH before ANY UI change: a component, page, layout, animation, or anything a user sees or interacts with, however small. The one-line-fix skip above does NOT apply here; even a single-line visual or interaction change loads both. They govern craft and interaction polish (the **Locked Brand Reference** below still wins). Browser-verify per Quality Gates Before Shipping.

## Task Management

1. **Plan First:** Write plan to `tasks/todo.md` with checkable items.
2. **Verify Plan:** Check in before starting implementation.
3. **Track Progress:** Mark items complete as you go.
4. **Explain Changes:** High-level summary at each step.
5. **Document Results:** Add review section to `tasks/todo.md`.
6. **Capture Lessons:** Update `tasks/lessons.md` after corrections.

## Core Principles

- **Simplicity First:** Make every change as simple as possible and keep impact minimal.
- **No Laziness:** Find root causes and avoid temporary fixes.
- **Minimal Impact:** Touch only what is necessary and avoid introducing bugs.

## API Docs First

- Before any implementation, always pull the latest API docs, read them, and only then implement.
<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# Engineering Rules

These four rules govern how code gets written in this repo. They are hard constraints.

## 1. Think Before Coding

Don't assume. Don't hide confusion. Surface tradeoffs.

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

Minimum code that solves the problem. Nothing speculative.

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

Touch only what you must. Clean up only your own mess.

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

Define success criteria. Loop until verified.

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

# VCOS Brand & Design Guidelines

These guidelines are shared with `vcosai.com`. They originated for marketing surfaces;
for this platform, the **Locked Brand Reference** (next section) governs surfaces and
takes precedence wherever the two conflict (e.g. surface color: this app uses warm
off-white `#F8F7F3`, never pure white).

## 1. Product One-Liner

> **The operating system for AI-first venture capital.**

Use this exact phrasing on the landing page hero, OG metadata, and page title. Variants are acceptable in body copy when the context already established the category.

## 2. Voice & Tone

- **Confident.** Plainspoken. A little dry. Built by operators for operators.
- **Direct over clever.** If you have to choose between clear and creative, choose clear.
- **Specific over vague.** "6–8 hrs reclaimed weekly" beats "boost productivity."
- **Active over passive.** "VCOS scores every cold deck" not "Decks are scored."
- **Sentence fragments are fine.** Lowercase headlines are fine.
- Reference the **`page-cro`** and **`copywriting`** skills when writing copy.

### Words to Use

conviction · signal · thesis · deal flow · portfolio · LP report · fund admin · capital call · follow-on · IRR

### Words to Avoid

synergy · leverage (as verb) · revolutionary · seamless · cutting-edge · paradigm shift · world-class · streamline · optimize · innovative

### Punctuation Rules

- **Em dashes (`—`) are banned in all marketing copy.** Replace with periods or commas. Example: "your fund — so partners stay" → "your fund. Partners stay".
- En dashes (`–`) are fine for numeric ranges (`6–8 hrs`).
- Arrow glyphs (`→`) are encouraged for transformations (`12 → 1`).
- Periods over semicolons. Hard stops over soft connectors.

## 3. Color Palette

| Token | Hex | Usage |
|---|---|---|
| `--color-foreground` / black | `#000000` | Primary text, dark sections, primary buttons |
| `--color-background` / surface | `#f8f7f3` | App surface (warm off-white). Never pure white |
| `--color-surface-dark` | `#0a0a0a` | Inverted (near-black) surfaces |
| `--color-brand-orange` | `#ffaa40` | Single accent moment per frame (treat as ink) |
| `--color-brand-purple` | `#9c40ff` | Single emphasized word / chart segment per frame |
| `--color-brand-green` | `#00c758` | Status indicators only (live dot, success state) |
| Black at 25% (`black/25`) | `rgba(0,0,0,0.25)` | Dashed borders on light surfaces |
| White at 25% (`white/25`) | `rgba(255,255,255,0.25)` | Dashed borders on dark surfaces |

**Rule:** Dark surfaces stay **flat near-black only**. No noise overlays, no decorative backgrounds, no glow.

**Gradient accent (orange → purple → orange):** reserved for *one* word or short phrase per section, applied via `bg-clip-text`. Never apply gradient to body copy. (The Locked Brand Reference prefers accents used as ink over gradient fields.)

## 4. Typography

Self-hosted variable fonts via `next/font/local` (see `src/app/fonts.ts`). All files live in `public/fonts/<family>/`.

| Family | CSS variable | Use for |
|---|---|---|
| **Geist** | `--font-sans` (via `--font-geist`) | All UI body, headlines, default sans |
| **Geist Mono** | `--font-mono` (via `--font-geist-mono`) | Labels, eyebrows, stats, numerals, "fig. 01" captions |
| **Playfair Display Italic** | `--font-serif` (via `--font-playfair`) | Italic accent words only ("conviction.", "your fund.") |
| **Inter** | `--font-inter` | Loaded as sans fallback in the `--font-sans` chain |

The `--font-sans` / `--font-mono` / `--font-serif` Tailwind tokens are mapped in `globals.css`
(non-inline `@theme`, so they emit real CSS vars). Each chains to the `next/font` variable set
on `<html>` in `layout.tsx`. Use the Tailwind token (`font-sans`) or `var(--font-mono)` /
`var(--font-serif)` via the helpers in `src/lib/brand-styles.ts`; never reference `--font-geist`
etc. directly in components.

### Type Scale

| Element | Class |
|---|---|
| **Display headline (hero)** | `text-[2.75rem] sm:text-6xl md:text-7xl lg:text-8xl xl:text-9xl font-medium leading-[0.92] tracking-[-0.04em]` |
| **Section headline** | `text-4xl md:text-5xl lg:text-6xl font-medium leading-[0.95] tracking-[-0.15rem]` to `tracking-[-0.2rem]` |
| **Card title** | `text-3xl md:text-4xl font-medium tracking-tighter` |
| **Body large** | `text-base md:text-lg leading-snug` |
| **Body** | `text-sm md:text-base leading-snug text-black/70` (or `text-white/80` on dark) |
| **Eyebrow / label (mono)** | `text-[10px] uppercase tracking-[0.25em]` + `style={{ fontFamily: "var(--font-mono)" }}` |
| **Caption / stat** | `style={{ fontFamily: "var(--font-mono)" }}` `tabular-nums` |

### Italic Accent Pattern

Always Playfair italic, applied to a single phrase per headline:

```tsx
<span className="font-semibold italic" style={{ fontFamily: "var(--font-serif)" }}>
  conviction.
</span>
```

## 5. Layout System

- **Container:** `container mx-auto px-4 md:px-8`. Sections set their own vertical padding.
- **Dashed borders:** the brand motif. Use `border-dashed border-black/25` (light) or `border-white/25` (dark). Apply on section dividers, card frames, table dividers. Never solid 1px hairlines.
- **Border radius:** 6px on buttons (`rounded-md`), 0px (sharp) on cards and tables, fully-rounded only on small status pills.
- **Whitespace:** generous. Spacing scale: 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64.

## 6. Buttons

| Variant | Class |
|---|---|
| Primary on light | `inline-flex items-center justify-center gap-2 rounded-md bg-black px-5 h-11 text-sm font-medium text-white hover:bg-gray-800 transition-colors` |
| Secondary on light | `inline-flex items-center justify-center rounded-md border border-black/15 bg-transparent px-5 h-11 text-sm font-medium text-black hover:bg-black/5 transition-colors` |

CTA copy formula: **Action verb + what they get + qualifier.** "Book a 20-min walkthrough" not "Submit".

## 7. Animations

- **`animate-gradient`** — defined in `globals.css` as `gradient-shift` keyframes. 8s linear infinite. Pair with `--bg-size: 300%` and `backgroundSize: 300% 100%`.
- **`vcos-rise` / `vcos-rise-tight`** — editorial entrance (slide-up + fade), gated behind `prefers-reduced-motion`.
- **`animate-pulse`** — Tailwind built-in. Use only on the green status dot.
- No JS-based animations. No scroll-jacking.

## 8. Accessibility

- Body text on light surface must be at least `text-black/70` for AA contrast.
- Body text on dark must be at least `text-white/80`.
- Every icon-only `<a>` must include an `<span className="sr-only">Label</span>`.
- Every semantic `<svg>` icon must include `<title>Label</title>`; decorative icons get `aria-hidden="true"`.
- Focus states must be visible — never strip default outline without replacement.

---

# Locked Brand Reference (do not deviate)

This is the operative visual direction for the VCOS platform UI. It is locked.

- **Aesthetic:** editorial / brutalist-refined. Stripe Dashboard meets Linear. Magazine-grade typography, generous whitespace, 1px hairlines, NO drop shadows, NO bokeh, NO neon, NO purple-to-blue tech gradient.
- **Surface:** warm off-white `#F8F7F3` (light) or near-black `#0A0A0A` (dark). Never pure paper white.
- **Ink:** black `#000000` for text and primary actions. White `#FFFFFF` for inverted surfaces only.
- **Single orange accent:** `#FFAA40` — used for ONE highlighted state per frame (a single value, a single underline, one icon stroke). Treat it as ink, not a fill.
- **Single purple accent:** `#9C40FF` — used for ONE emphasized word or one chart segment per frame. Never blended into a gradient field.
- **Brand green:** `#00C758` — RESERVED for live-status dots only. Tiny, single 6×6px dot.
- **Type pairing:**
  - Geometric grotesk for UI body and labels (fallback class: "Geist", "Söhne Buch", "Inter Display"). 14–16px body, 12px labels, 11px caption.
  - Monospaced for all numerals, financial values, dates, IDs (fallback class: "Geist Mono", "Berkeley Mono", "JetBrains Mono"). Use `tabular-nums`.
  - Serif italic ONLY as accent on a single word in a headline (fallback class: "Playfair Display Italic", "Tiempos Headline Italic", "GT Sectra Italic"). Never on body.
- **Type rules:** `tracking-tight` on display sizes. `tracking-[0.25em] uppercase` on mono labels. NEVER all-caps on body.
- **Border radius:** 6px on buttons. 0px (sharp) on cards and tables. Fully-rounded only on small status pills.
- **Borders:** 1px DASHED at `black/25` opacity on light surfaces, `white/25` opacity on dark surfaces. Used for section frames, card outlines, table dividers. Never solid 1px hairlines.
- **Spacing scale:** 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64. Comfortable density on cards (24px gutters), dense density inside tables (12px row height).
- **Iconography:** 16px Lucide-style line icons, 1.5px stroke, no fills, current-color.
- **Logo:** NEVER put a box, container, chip, or background fill around the logo. Render the mark on the bare surface. The logo already reads as "VCOS", so NEVER place a separate "VCOS" text wordmark next to it.
- **Avoid:** glassmorphism, neumorphism, blurred backdrops, embossed pills, illustrated mascots, isometric 3D, glow effects, AI-generic gradients.
- **No cliché copy:** never "Lorem ipsum", "John Doe", "foo/bar", "Acme Corp". Use real-feeling fund names listed in each prompt.

## Image Generation

- For ANY image generation, use the **Higgsfield** CLI/skill with **Nano Banana Pro**, and include the Locked Brand Reference above as the brand guide for every image.
- If an image does not need text, **explicitly say so in the prompt** (e.g. "no text, no lettering").
- Generated images must obey the Locked Brand Reference: warm off-white / near-black surfaces, single orange + single purple accents used as ink (never gradient fields), green reserved for tiny status dots, no glow / 3D / glassmorphism / AI-generic gradients.

---

# Supabase & Environment

- **Project:** your own Supabase project (ref `<your-project-ref>`) — `https://<your-project-ref>.supabase.co`. The reference deployment's real ref lives only in the gitignored `.env.local` / `supabase/.temp`, never in tracked files.
- **CLI:** link your project with `supabase link --project-ref <your-project-ref>`. Use `supabase` for migrations, types, and local dev. `SUPABASE_DB_PASSWORD` (in `.env.local`) is used by `supabase link` / `supabase db`.
- **Clients** (`@supabase/ssr`, getAll/setAll pattern):
  - `src/lib/supabase/client.ts` — browser client (Client Components).
  - `src/lib/supabase/server.ts` — server client (Server Components, Route Handlers, Server Actions). `await createClient()`.
  - `src/lib/supabase/middleware.ts` + `src/proxy.ts` — refresh session cookies. (Next 16 renamed the root middleware entrypoint to `proxy.ts`; the Supabase helper keeps its `middleware.ts` name.) Never run code between `createServerClient` and `getUser()`.
- **Environment variables** (`.env.example` is the template; real values in gitignored `.env.local`):
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (new `sb_publishable_…` key format)
  - `SUPABASE_DB_PASSWORD` (CLI only)
  - `RESEND_API_KEY` / `RESEND_FROM_EMAIL` (transactional email; `vcosai.com` is the Resend-verified domain)
  - `GROQ_API_KEY` (server-only; thesis extraction via `openai/gpt-oss-120b`)
  - `NEXT_PUBLIC_SITE_URL`

---

# Quality Gates Before Shipping

Before merging any change to `src/`:

1. `pnpm build` passes.
2. `pnpm check` (biome) is clean.
3. No em dashes (`—`) in visible copy. Run `grep -rn "—" src` and confirm zero matches in JSX/strings.
4. No glow / drop-shadow / glassmorphism / AI-generic gradient on any surface (Locked Brand Reference).
5. Dev server visually verified at 1440 × 900, and at 390px when the layout changes.
