# Contributing to VCOS

Thanks for your interest in improving VCOS. This guide covers how to set up the project, the
conventions we hold to, and what a change needs before it can be merged. For the full engineering
and design rulebook, read [`AGENTS.md`](AGENTS.md).

## The one rule to remember

VCOS keeps its documentation and its tests in lockstep with its code. **Every new feature or
product surface must, in the same change:**

1. **Update the README** (`README.md`): the product table, plus any new environment variable,
   route, or eval.
2. **Add or extend an eval or fixture** that locks in the new behavior (see
   [Tests and evals](#tests-and-evals)).
3. **Update `docs/SUPABASE_SCHEMA.md`** if the database schema changed, and add the migration.

A feature without an eval is incomplete. A feature that is not in the README did not ship.

## Development setup

See the [Quickstart in the README](README.md#quickstart) for the full flow. The short version:

```bash
corepack enable && corepack prepare pnpm@10.18.1 --activate
pnpm install
cp .env.example .env.local        # fill in at least the Required keys
supabase db push                  # apply migrations (linked or local)
pnpm dev                          # http://localhost:3000
```

You need the prerequisites listed in the README: Node >= 20.9, pnpm 10.18.1, and the Supabase CLI.

## Tooling and style

- **pnpm only.** Never `npm` or `yarn`. The version is pinned in `package.json`.
- **Biome** for lint and format. Run `pnpm check` before committing; it formats, lints, and
  organizes imports. `pnpm ci` is the non-writing check used in CI.
- **TypeScript**, strict. Avoid `any`; use Zod for runtime validation where it earns its place.
- **Tailwind v4** with `@theme` tokens in `globals.css` and the helpers in
  `src/lib/brand-styles.ts`. Do not hardcode brand colors.
- **Match the surrounding code.** Follow the existing naming, structure, and density. Keep
  changes surgical: touch only what the change requires.

## Branches and commits

1. Fork the repository and create a branch from `main`, for example `feat/flow-anti-thesis-cap`.
2. Use [Conventional Commits](https://www.conventionalcommits.org/) with the scopes already in
   use: `flow`, `terms`, `vista`, `clarity`, `pulse`, `inbound`, `auth`, `thesis`. Examples:
   - `feat(flow): cap score when an anti-thesis conflict fires`
   - `fix(inbound): reject evidence quoted from an injected instruction`
   - `docs: document the E2B sandbox setup`
3. Keep one logical change per PR where you can.

## Quality gates

A pull request must satisfy all of these before it can merge:

- `pnpm check` (Biome) is clean.
- `pnpm build` succeeds.
- **No em dashes** in visible copy. Run `grep -rn "—" src` and confirm there are no matches in
  JSX or string literals. (Replace with periods or commas; the em dash is banned brand-wide.)
- **No glow, drop shadow, glassmorphism, or AI-generic gradient** on any surface. See the Locked
  Brand Reference in `AGENTS.md`.
- The relevant evals pass for the code you touched. Run the matching `scripts/*.mts` and, for
  inbound or extraction changes, the root suite: `npx tsx --env-file=.env.local .suite.ts`.
- If the UI changed, verify it on a desktop viewport (1440 x 900) and include a screenshot in the
  PR description.

## Tests and evals

VCOS validates AI behavior with **evals** (graded against golden fixtures), and deterministic
logic with **checks** and **probes**. There is no Jest or Vitest. See
[Testing and evaluations](README.md#testing-and-evaluations) in the README for the full catalog
and the fixture format.

To add coverage for new behavior:

1. Create a fixture directory under `fixtures/<domain>/NN-name/` and add the input files.
2. Run the matching eval filtered to your case, for example
   `pnpm dlx tsx scripts/flow-fit-eval.mts NN`.
3. Hand-verify the printed result, then write `expected.json`.
4. Re-run until it passes, and commit the fixture alongside your code.

Fund math and norms are version-pinned (`MATH_CONVENTIONS.md`, `NORMS_VERSION`,
`LPA_NORMS_VERSION`, `QC_MATH_VERSION`). If you change that behavior on purpose, bump the version
and re-derive the affected `expected.json` snapshots in the same PR.

## Reporting bugs and proposing features

Open a GitHub issue with a clear description and, for bugs, the steps to reproduce. For security
issues, do not open a public issue: follow [`SECURITY.md`](SECURITY.md) instead.

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
