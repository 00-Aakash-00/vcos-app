---
name: closed-loop-orchestration
description: 'Orchestrate substantial engineering work as a closed loop measured against ground truth, the COMPILOT method. Reach for this before writing code past a trivial one-liner (features, refactors, migrations, bug hunts, audits, eval or prompt tuning), when fanning work out to subagents or a workflow, when you need best-of-N on an uncertain step, or when you must independently verify a result or finding before trusting it. Skip a config tweak or a plain question.'
---

# Closed-loop orchestration

Run engineering work the way COMPILOT drives a compiler: as a **closed loop** where nothing is trusted until it is **measured against ground truth**. You propose, the environment judges, you refine, and you keep going until the loop turns from **red to green**. The point is *predictability* — the same disciplined process every run, instead of writing code and hoping.

Two findings from the paper (COMPILOT, arXiv:2511.00592) set the whole shape: a feedback-grounded loop beat an open-loop "propose and hope" agent by a wide, repeatedly-measured margin, and an agent that trusted its own correctness check shipped wrong work often enough to matter. The exact numbers are in `references/compilot-principles.md`; the shape they argue for is below. The one sentence to keep: **ground every step, and verify with something other than the thing that produced the work.**

## The loop

Work the steps in order. Each ends on a **checkable** criterion: if you cannot tell done from not-done, the step is not finished, and "looks done" is the trap this skill exists to prevent.

### 1. Build the instruments first

You cannot close a loop you cannot measure, so before any implementation stand up two ground-truth signals:

- **The gate** (legality) — the **tight**, binary check that the code is well-formed: build, typecheck, lint, and nothing slower. It runs every iteration, so it has to be fast, and it must not run the reward.
- **The reward** (function) — the check that the code *does the thing*: a test, an eval, a browser or end-to-end run.

If either does not exist for this task, create it now. The reward is task-shaped: for a feature, the test for its behavior; for a bug hunt, a failing test that reproduces the bug; for an audit, a per-finding "independently reproduced or refuted" check. Write that measurement *before* the fix — a loop with no measurement is just hoping with extra steps.

*Done when:* one repeatable procedure returns pass/fail for the gate, and one returns pass/fail for the reward.

### 2. Decompose into verifiable units

Cut the work into pieces that can each be judged on their own, and give each a pass/fail criterion up front. Translate the vague ask into a check: "add validation" becomes "these specific invalid inputs are rejected by this test".

*Done when:* every unit has a check that is capable of failing.

### 3. Drive each unit: propose -> gate -> reward -> refine

This is the loop itself. Offload the **propose** to an implementer subagent or a workflow so you stay the orchestrator, then:

- **Gate before reward.** Never measure function on code that will not build. Run the tight gate first; only green code earns a reward run. (COMPILOT filters malformed proposals before the costly legality check, for the same economy.)
- **Feed typed feedback back.** On a failure, return the *category and the specifics* — the file:line, the failing test name, the eval case that broke, the error class — not "it failed". A typed signal is what lets the next attempt fix the actual cause instead of guessing.
- **Loop until green**, under an attempt budget. COMPILOT's ~30 iterations were lightweight propose-and-check cycles; a subagent attempt is far heavier, so budget ~3-5 per unit, and on exhaustion stop and report the gap rather than thrashing.

*Done when:* the unit is green on both the gate and the reward.

### 4. Best-of-N on uncertain steps

When the right approach is not obvious — a prompt rewrite, a design choice, a fix with no clear root cause — do not commit to the first guess. Generate **N independent candidates**, gate each, measure the survivors against the ground-truth reward, and keep the one that scores best. For a noisy or non-deterministic reward (an LLM eval), take the median of an odd number (3+) of runs per candidate so noise does not crown a fluke. N around 5 captures most of the benefit; the paper's gains decelerate sharply past five, so 3-5 is the practical range.

*Done when:* the kept candidate is the one that measured best, restored from its own saved diff, not re-generated from scratch.

### 5. Verify with a second pair of eyes

Do not trust the implementer's "it works" — that self-report is wrong often enough to matter. Re-run the gate and the reward **yourself**, against the work rather than taking the worker's word.

For a claim or a finding (a bug is real, a risk applies, a number is right), **refute** instead of confirm. A refuter recipe: spawn a fresh skeptic with no access to the producer's reasoning — "here is the claim and its evidence; find one case that falsifies it; report the counterexample or NONE" — and keep only findings where it returns NONE. Confirmation finds reasons to agree; refutation finds the truth.

*Done when:* ground truth was re-run by you, not by whatever produced the work, and it is green; and every claim or finding either survived an independent skeptic or was dropped.

### 6. Do not stop early

You will be tempted to quit after a good jump ("good enough") or after a couple of failures ("stuck"). COMPILOT's agent did both, and only pushing it past its fifth quit attempt recovered the standard run's performance. Hold the loop open until ground truth is green across every unit, or until the budget is genuinely spent — and in that case report the remaining gap plainly rather than declaring victory.

*Done when:* every unit is green, or there is an honest written gap report.

## Choosing the shape

Default: a clear approach, a deterministic reward, and known scope -> a **single pass** (step 3 once per unit, one candidate, no median). Deviate only when one of these holds:

- The *approach* is uncertain -> best-of-N divergent candidates (step 4).
- The *reward* is noisy -> one candidate, scored by step 4's median-of-3+.
- The work is *unknown-size discovery* (how many bugs? how many call sites?) -> loop-until-dry: repeat step 3 until two rounds in a row surface nothing new, then stop.

When more than one applies, uncertainty in the approach wins: diversify candidates first, then handle reward noise within each. And scale the ceremony to the blast radius — a single-file change you can verify in one pass does not need the full loop.

## Worked example: a bug hunt

1. **Instruments** — gate is `build && lint`; reward is a failing test that reproduces the bug. Write it, watch it go red.
2. **Unit** — one: make that test pass without breaking the suite.
3. **Loop** — an implementer subagent proposes a fix; gate before reward (the repro test, then the full suite); on failure feed back the failing assertion and the stack frame, not "still broken".
4. **Best-of-N** — if the root cause is murky, three subagents fix it different ways; keep the patch that turns the repro green with no new failures.
5. **Verify** — you re-run the gate and suite; a separate agent hunts for an input that still breaks it (refute the fix).
6. **Stop** — green repro + green suite + the refuter found nothing, done; otherwise report what still fails.

## Orchestrating with workflows

Fan the **propose** and the per-candidate measurement out to subagents or a Workflow; keep the gate, the reward, and the final verify for yourself, because the verifier must be independent of the producer. `assets/workflow-template.mjs` is a closed-loop + best-of-N Workflow script ready to adapt — it shows the gate-before-reward loop, typed feedback, per-candidate diff capture so the winner is *restored* not re-generated, deterministic reverts to a committed baseline, and per-unit outcome tracking. Copy it, fill the marked spots (REPO, GATE, REWARD, the UNITS list, and SEARCH if you want best-of-N), and run it with the Workflow tool. The orchestrator integrates and verifies; the workers only propose.
