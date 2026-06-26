// Adversarial round (Arm A) — the COMPILOT loop with the reward inverted.
//
// RUNTIME: a script for the Workflow tool, NOT standalone node. The tool injects
// agent/phase/parallel/log + `args`, and supports top-level await + a final return.
//   Workflow({ scriptPath: "<this file>", args: { repo, feature, contract, seen, accepted } })
//
// ONE round. Attack is STATIC (adversaries read + propose repros, they never run or
// edit anything); Verify is the SOLE executor and runs SERIALLY (one repro at a time,
// resetting any runtime state between) so parallel adversaries can't interfere with
// each other or with shared state. You (the main agent) own the outer loop: run this,
// run Arm B by hand, fix what is confirmed, carry `seen` forward, re-run until two
// consecutive non-invalid rounds come back dry.

export const meta = {
  name: 'adversarial-round',
  description: 'One round of code-logic adversaries: fan out statically over the feature, verify each proposed flaw serially, return the confirmed (blocking) flaws',
  phases: [{ title: 'Attack' }, { title: 'Verify' }],
}

// Fail fast: silent placeholder defaults would attack a nonexistent path and report garbage.
if (!args?.repo || !args?.feature || !args?.contract)
  throw new Error('adversarial-round requires args: { repo, feature, contract }')
const REPO = args.repo
const FEATURE = args.feature                                   // files / entrypoints / spec under attack
const CONTRACT = args.contract                                 // invariants + quality bar that must always hold
const norm = (s) => String(s).toLowerCase().replace(/[-_\s]+/g, ' ').trim()  // canonicalize separators so slug drift can't defeat dedup
const SEEN = (Array.isArray(args.seen) ? args.seen : []).map(norm)        // signatures already found/fixed
const ACCEPTED = new Set((Array.isArray(args.accepted) ? args.accepted : []).map(norm))  // WONTFIX signatures

// One lens per adversary; mirrors references/attack-lenses.md (the authoritative list). Trim/extend per feature.
const LENSES = [
  'boundary & degenerate inputs (empty, null, 0, 1, negative, max, huge, duplicate, unicode)',
  'invariant violation (name a must-always-hold property, then break it)',
  'state, ordering & retries (out-of-order, double-submit, retry of a half-applied write, races)',
  'scale & limits (large N, deep nesting, long strings, timeouts, pagination edges)',
  'error & partial-failure paths (a dependency fails/garbles/times out mid-operation)',
  'spec vs behavior (the input where the code quietly does something other than asked)',
  'regression in neighbors (an adjacent feature that shares state or code)',
  'numerical / units / time (off-by-one, rounding, float, sign, currency, timezone)',
  'lifecycle (create -> update -> delete -> re-create; use-after-delete; tombstone resurrection)',
]

const FLAW = {
  type: 'object', additionalProperties: false,
  properties: {
    found: { type: 'boolean' },
    lens: { type: 'string' },
    severity: { type: 'string', enum: ['critical', 'major', 'minor'] },
    signature: { type: 'string', description: 'short stable slug for THIS bug (e.g. divide-by-zero-empty-report); used to dedup across rounds' },
    title: { type: 'string' },
    repro: { type: 'string', description: 'exact input/steps a verifier can run' },
    expected: { type: 'string' },
    actual: { type: 'string' },
    suspect: { type: 'string', description: 'file:line or code path' },
  },
  required: ['found', 'lens', 'severity', 'signature', 'title', 'repro', 'expected', 'actual', 'suspect'],
}
const VERDICT = {
  type: 'object', additionalProperties: false,
  properties: { confirmed: { type: 'boolean' }, evidence: { type: 'string' } },
  required: ['confirmed', 'evidence'],
}

const sigOf = (f) => norm(f.signature ?? '') || norm(`${f.suspect}|${f.lens}`)   // fall back when the slug is empty

// Uniform "round aborted" result, so an orchestrator can read the same keys on any return.
const cleanReturn = (reason) => ({ confirmed: [], dry: false, invalid: true, reason, lensesRun: LENSES.length, adversariesCompleted: 0, adversariesErrored: 0, unconfirmed: [] })
// Clean-tree check by the model's own judgment: string-sniffing stdout breaks when emptiness is
// rendered as prose ("(no output)"), which would falsely invalidate every clean happy-path round.
const treeClean = async (label, ph) => {
  try {
    return (await agent(
      `In ${REPO} run exactly: git status --porcelain\nSet clean=true ONLY if it printed nothing at all (a truly pristine tree; untracked files count as dirty). Put raw stdout in out.`,
      { label, phase: ph, schema: { type: 'object', additionalProperties: false, properties: { clean: { type: 'boolean' }, out: { type: 'string' } }, required: ['clean', 'out'] }, effort: 'low' })).clean
  } catch { return false }   // a failed check counts as "not clean": abort the round structurally, never crash it
}

// Fail fast on a dirty tree: the round RUNS code; a stray write on uncommitted work would lose it.
phase('Attack')
if (!(await treeClean('tree-check-pre', 'Attack'))) return cleanReturn('working tree not clean before the round; commit or stash the feature first')

// ---- Attack: STATIC, parallel; a thrown adversary becomes a sentinel so one failure can't hide as "clean" ----
const knownList = [...SEEN, ...ACCEPTED]
const known = knownList.length ? `Already known or accepted (do NOT re-report these; hunt something NEW):\n- ${knownList.join('\n- ')}` : 'Nothing known yet.'
const safe = (thunk) => thunk().catch(() => ({ found: false, errored: true }))
const proposed = (await parallel(LENSES.map((lens) => () => safe(() => agent(
  `You are an adversary breaking a feature by LOGIC AND LIMITS (not security). Lens: ${lens}.\n` +
  `Repo: ${REPO}. Feature: ${FEATURE}. Contract it must always hold: ${CONTRACT}.\n` +
  `(Judge by the logic/limits contract only; ignore any LLM-output quality bar — that is Arm B's, judged by hand.)\n${known}\n\n` +
  `STATIC analysis only: read the complete logic and PROPOSE one concrete, reproducible flaw through your lens. Do NOT run code and do NOT edit anything. ` +
  `Give an exact repro a verifier can run, expected vs actual, the suspect file:line, and a short stable signature slug. ` +
  `If after a real attempt you find nothing, set found=false. Never invent a flaw.`,
  { label: `attack:${lens.split(' ')[0]}`, phase: 'Attack', schema: FLAW })))))
  .filter(Boolean)

const errored = proposed.filter((f) => f.errored).length
const ran = proposed.length - errored
const seenSet = new Set(SEEN)
const selfSeen = new Set()
const fresh = []
for (const f of proposed) {
  if (!f.found || f.errored) continue
  const s = sigOf(f)
  if (seenSet.has(s) || ACCEPTED.has(s)) continue           // cross-round dedup: bare signature
  const selfKey = `${s}¦${norm(f.title)}`                    // intra-round: keep two DISTINCT flaws that share a slug
  if (selfSeen.has(selfKey)) { log(`dropped duplicate proposal: ${f.title}`); continue }
  selfSeen.add(selfKey)
  fresh.push({ ...f, sig: s, uid: selfKey })
}

// ---- Verify: the SOLE executor, SERIAL; reproduce each fresh flaw, reset RUNTIME state only ----
// Re-check the tree first: a static adversary that disobeyed "do not edit" must abort the round, not be
// executed against. (Isolating the test DB / external services is the caller's job — the round runs
// model-supplied repros with full tool access, so point it only at an isolated environment.)
phase('Verify')
if (!(await treeClean('tree-check-mid', 'Verify'))) return cleanReturn('an adversary wrote to the tree during Attack; aborting before any repro runs')
const confirmed = []
for (const f of fresh) {
  const v = await agent(
    `In ${REPO} you are the SOLE executor. Reproduce this proposed flaw by running its repro EXACTLY (you may execute; do NOT edit source and do NOT run git). ` +
    `Run only against an isolated/local test DB and stubbed external services; afterwards reset the runtime side effects you created (truncate the test DB, remove temp files) so the next check starts clean. Never use git to reset; the source must be left untouched.\n` +
    `signature: ${f.sig}\nrepro: ${f.repro}\nexpected: ${f.expected}\nactual: ${f.actual}\nsuspect: ${f.suspect}\n\n` +
    `confirmed=true ONLY if you observe the failure yourself; evidence = exactly what you saw.`,
    { label: `verify:${f.sig.slice(0, 24)}`, phase: 'Verify', schema: VERDICT })
  if (v.confirmed) confirmed.push({ ...f, evidence: v.evidence })
}

// A DRY round is untrustworthy if a lens errored (the missing lens might have been the one to break it),
// or if nothing ran at all. A round that FOUND flaws stands regardless of one flaky lens.
const invalid = ran === 0 || (errored > 0 && confirmed.length === 0)
return {
  confirmed,                                   // blocking flaws (SEEN + ACCEPTED already excluded)
  dry: !invalid && confirmed.length === 0,     // hint only; YOU judge dryness against what you actually fixed
  invalid,
  lensesRun: LENSES.length,
  adversariesCompleted: ran,
  adversariesErrored: errored,
  unconfirmed: fresh.filter((f) => !confirmed.some((c) => c.uid === f.uid)).map((f) => f.title),
}
// YOU decide dryness, not `dry` (the signature dedup is best-effort): filter `confirmed` against what
// you actually fixed/accepted. Run Arm B by hand (drive the real app, judge every LLM output), fix the
// confirmed flaws surgically + pin each (deterministic oracle / judge-eval / hostile-input — never a
// keyword or semantic-similarity test), add their signatures to `seen` (or `accepted` for WONTFIX), and
// re-run until two consecutive non-invalid rounds find no new blocking flaw. Re-run any `invalid` round;
// it is not dry. Cap the outer loop (~6 rounds) so a pathological feature cannot spin forever.
