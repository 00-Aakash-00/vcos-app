// Closed-loop + best-of-N workflow template (the COMPILOT method).
//
// RUNTIME: this is a script for the Workflow tool, NOT standalone node. The tool
// injects the globals used below (agent, phase, log) and supports top-level await
// plus a final top-level `return`. agent(prompt, opts) spawns a subagent; with
// opts.schema it returns a validated object, else its final text. opts:
// { label, phase, schema, effort }. Run it with: Workflow({ scriptPath: "<this file>" }).
// Candidates are SERIAL on purpose: they share one working tree, so they cannot
// run in parallel without git-worktree isolation (not done here).
//
// FILL every spot marked FILL: REPO, GATE, REWARD, the UNITS list, and SEARCH if
// you want best-of-N. The workers PROPOSE; the loop GATES then REWARDS then
// REFINES; you (the orchestrator) re-verify yourself after it returns.
// ASSUMES a clean working tree at entry (best-of-N commits + resets; unrelated
// uncommitted changes would be swept into its wip commits). Commit or stash first.

export const meta = {
  name: 'closed-loop-delivery',
  description: 'Implement units in a closed loop: propose -> gate -> reward -> refine until green; best-of-N for the uncertain ones',
  phases: [{ title: 'Deliver' }, { title: 'Best-of-N' }, { title: 'Final gate' }],
}

const REPO = '/path/to/repo'                          // FILL
const GATE = 'pnpm typecheck && pnpm lint && pnpm build' // FILL: legality ONLY. Must NOT run tests/evals — those are the reward.
const REWARD = 'pnpm test'                            // FILL: proves it does the thing
const PATCHDIR = '/tmp/cl-patches-' + meta.name       // OUTSIDE the repo (so `git clean -fd` cannot delete it); cleaned up at the end

const UNITS = [                                       // FILL
  { key: 'unit-a', prompt: 'Implement <X>. Success: <a check that can fail>.' },
  { key: 'unit-b', prompt: 'Implement <Y>. Success: <a check that can fail>.' },
]
const SEARCH = [                                      // FILL (leave [] to skip best-of-N)
  // Each item: its OWN reward + a rubric saying what "better" means.
  // { key: 'tune-prompt', n: 3, noisy: true,
  //   prompt: 'Rewrite the extraction system prompt so the recycling clause is captured.',
  //   reward: 'pnpm tsx scripts/extract-eval.mts --only recycling',
  //   rubric: 'score = number of the 3 runs that extract recycling correctly (0-3); higher is better.' },
]

const VAL = { type: 'object', additionalProperties: false,
  properties: { pass: { type: 'boolean' }, summary: { type: 'string' }, errors: { type: 'string' } },
  required: ['pass', 'summary', 'errors'] }
const SCORE = { type: 'object', additionalProperties: false,
  properties: { score: { type: 'number' }, detail: { type: 'string' } }, required: ['score', 'detail'] }
const OUT = { type: 'object', additionalProperties: false,
  properties: { out: { type: 'string' }, ok: { type: 'boolean' } }, required: ['out', 'ok'] }

// Typed pass/fail gate (never a bare "failed").
const gate = (label, phase) => agent(
  `In ${REPO} run exactly:\n  ${GATE}\nReport pass=true ONLY if it exits 0 with zero errors. ` +
  `On failure, pass=false and put the exact error lines (file:line + message) into errors. Do NOT edit files; only run and report.`,
  { label, phase, schema: VAL, effort: 'low' })

// Deterministic-as-we-can git via a dedicated low-effort agent (the script has no
// shell). It reports ok=false if the command failed, so callers can fail loudly.
const git = (cmd, label, phase) => agent(
  `In ${REPO} run exactly this; report stdout in "out" and ok=true only if it exited 0:\n  ${cmd}`,
  { label, phase, schema: OUT, effort: 'low' })

// ---- Deliver: per-unit closed loop, gate before reward, typed-feedback refine ----
phase('Deliver')
const units = []
for (const u of UNITS) {
  let feedback = '', green = false
  for (let attempt = 1; attempt <= 5; attempt++) {     // budget; agent attempts are expensive
    await agent(
      (feedback ? `PRIOR FAILURE, fix exactly this and nothing else:\n${feedback}\n\n` : '') +
      `In ${REPO}: ${u.prompt}\nMatch existing style. Then STOP; a gate will check it.`,
      { label: `${u.key}#${attempt}`, phase: 'Deliver' })
    const g = await gate(`gate:${u.key}#${attempt}`, 'Deliver')   // gate BEFORE reward
    if (!g.pass) { feedback = g.errors; continue }
    const r = await agent(`In ${REPO} run the reward: ${REWARD}\nReport pass + failing test/eval names in errors.`,
      { label: `reward:${u.key}#${attempt}`, phase: 'Deliver', schema: VAL, effort: 'low' })
    if (r.pass) { green = true; log(`${u.key} GREEN on attempt ${attempt}`); break }
    feedback = r.errors
  }
  units.push({ key: u.key, green, lastErrors: green ? '' : feedback })
  if (!green) log(`${u.key} UNMET after budget`)
}

// ---- Best-of-N ----
// Ordering is load-bearing: commit the delivered work FIRST so per-candidate
// `reset --hard` returns to the DELIVERED state, never wiping it. The wip commit
// MUST succeed or we refuse to reset. Patches live OUTSIDE the repo so `git clean`
// cannot delete them, and diffs are captured staged + binary so NEW files survive.
// (Squash these wip commits later.)
phase('Best-of-N')
const droppedWinners = []
let canSearch = (SEARCH ?? []).length > 0
if (canSearch) {
  const c = await git('git add -A && git commit -m "wip: delivered units" --no-verify --allow-empty', 'commit-deliver', 'Best-of-N')
  if (!c.ok) { log('ABORT best-of-N: could not commit delivered work; refusing to reset and risk it'); canSearch = false }
  else await git(`mkdir -p "${PATCHDIR}"`, 'mk-patchdir', 'Best-of-N')
}
for (const s of (canSearch ? SEARCH : [])) {
  const base = (await git('git rev-parse HEAD', `${s.key}:base`, 'Best-of-N')).out.trim()
  const reset = `git reset --hard ${base} && git clean -fd`
  const reward = s.reward ?? REWARD
  const runs = s.noisy ? 3 : 1                          // noisy reward -> median of an odd number
  const scored = []
  for (let i = 1; i <= (s.n ?? 3); i++) {
    await agent(`In ${REPO}, attempt #${i}: take a DISTINCT strategy from the other attempts (they cannot see each other, so commit to a clearly different approach). ${s.prompt} Apply the change.`,
      { label: `${s.key}:cand${i}`, phase: 'Best-of-N' })
    const g = await gate(`${s.key}:gate${i}`, 'Best-of-N')      // gate before scoring
    if (!g.pass) { await git(reset, `${s.key}:reset${i}`, 'Best-of-N'); scored.push({ i, score: -Infinity, patch: null }); continue }
    const sc = await agent(
      `In ${REPO}, measure the applied candidate for "${s.key}" by running ${reward} ${runs} time(s). ` +
      `${s.rubric ?? 'Score it on the reward; higher is better.'} Report score = the median and detail = what you saw.`,
      { label: `${s.key}:score${i}`, phase: 'Best-of-N', schema: SCORE })
    const patch = `${PATCHDIR}/${s.key}-cand${i}.patch`
    // Stage everything so NEW files are captured, then diff the index against base, binary-safe.
    await git(`git add -A && git diff --cached --binary ${base} > "${patch}"`, `${s.key}:save${i}`, 'Best-of-N')
    await git(reset, `${s.key}:reset${i}`, 'Best-of-N')                  // revert to the committed base
    scored.push({ i, score: sc.score, patch })
    log(`${s.key} candidate ${i}: ${sc.score}`)
  }
  scored.sort((a, b) => b.score - a.score)
  const best = scored[0]
  if (best?.patch) {
    const ap = await git(`git apply --binary "${best.patch}"`, `${s.key}:restore`, 'Best-of-N')   // restore the winner, not re-generate
    if (ap.ok) {
      // Commit the winner so the NEXT search item's base includes it (else its resets would wipe it).
      // Check the commit like the delivered-units one (line ~91): an unkept winner is a dropped winner.
      const keep = await git(`git add -A && git commit -m "wip: best-of-N ${s.key}" --no-verify --allow-empty`, `${s.key}:keep`, 'Best-of-N')
      if (keep.ok) log(`${s.key}: restored + kept candidate ${best.i} (score ${best.score})`)
      else { droppedWinners.push(s.key); log(`${s.key}: WARNING could not commit restored winner; resolve by hand`) }
    } else { droppedWinners.push(s.key); log(`${s.key}: WARNING git apply failed; winner DROPPED, resolve by hand`) }
  } else { droppedWinners.push(s.key); log(`${s.key}: no candidate built; nothing kept`) }
}

// ---- Final gate + reward (you STILL re-verify independently after this returns) ----
phase('Final gate')
const fg = await gate('final-gate', 'Final gate')
const fr = fg.pass
  ? await agent(`In ${REPO} run the full reward: ${REWARD}\nReport pass + failures.`, { label: 'final-reward', phase: 'Final gate', schema: VAL, effort: 'low' })
  : { pass: false, errors: 'gate red' }
if (canSearch) await git(`rm -rf "${PATCHDIR}"`, 'cleanup-patches', 'Final gate')   // remove the throwaway candidate diffs
return {
  finalPass: fg.pass && fr.pass && droppedWinners.length === 0,
  gateErrors: fg.errors,
  rewardErrors: fr.errors,
  units,
  unmet: units.filter((u) => !u.green).map((u) => u.key),
  bestOfNDropped: droppedWinners,   // non-empty means a best-of-N winner was lost; not a clean pass
}
// Step 5: do not trust this self-report. Re-run GATE and REWARD yourself, and
// adversarially verify any findings, before accepting the work.
