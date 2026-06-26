---
name: adversarial-workflow-loop
description: 'Adversarially break a feature you just built, by logic and limits rather than security, until neither a code-logic adversary nor your own hands-on use can find a flaw. Reach for this after building any non-trivial feature, when you want to harden it, hunt logical flaws and edge cases, or judge the quality of a feature''s LLM output. Pairs with closed-loop-orchestration: build with that, harden with this.'
---

# Adversarial workflow loop

After you build a feature, try to **break it** — not as a security exercise, but by logic and limits — and keep breaking it until an independent adversary can no longer find a flaw. This is the loop from `closed-loop-orchestration` with its **reward inverted**: the measurement is "where does it fail?", and the feature is done only when the attack comes up empty twice running. Read that skill for the shared discipline (gate before reward, typed feedback as a repro plus expected-vs-actual, verify-don't-trust, don't-stop-early); this one specializes the verify phase and adds the part code review cannot reach: **you, using the real thing.**

## The two arms

Attack from both every round:

- **Arm A — code-logic adversaries (a workflow).** Fan out independent agents over the *complete* logic, each on a distinct lens (boundary inputs, broken invariants, state and ordering, and the rest — `references/attack-lenses.md` is the full list). Each returns a *concrete, reproducible* flaw, never a worry; an explicit "clean" is a valid answer; never invent a flaw to look productive.
- **Arm B — you, hands-on.** Open the real app (Claude-on-Chrome, or your in-app browser) and *use it*: first as the **ideal user**, walking the happy path end to end (is the state correct after each step, does it feel right), then as the **attacker** (the empty, the enormous, the out-of-order; watch what breaks). For every output an LLM produced **you are the judge** (LLM-as-judge): rule on whether it is correct, grounded, consistent, on-spec, and genuinely good, not whether it looks plausible. Judging *is* the trust problem, so it stays yours — handing it to a subagent only moves the problem — and the session runs in your own interactive browser. Karpathy's bar: quality over cost; a model's output is a claim, not a fact, until you have judged it.

## The loop

Each step ends on a **checkable** criterion; "looks done" is the trap.

### 0. Precondition: it builds, passes its own checks, and the tree is clean

Harden what works, not what is half-built. The feature must be green on its own gate and reward (`closed-loop-orchestration`), and the working tree committed or clean — the round reproduces flaws by *running* the code, so a dirty tree risks losing your work. Because it runs adversary-supplied repros with full tool access, run it only where the test database and external services are isolated by the environment (not by prompt); never point it at shared or production state.

*Done when:* the feature's own build and tests are green, `git status` is clean, and the run environment is isolated.

### 1. Write the contract the adversary will attack (Think Before Coding)

State up front what must ALWAYS hold: the invariants, the inputs it claims to handle, and the quality bar an LLM output must clear. Surface your assumptions here. The adversary needs a spec to violate; "break it" with no contract is vibes.

*Done when:* there is a written list of must-hold properties and the LLM-output quality bar.

### 2. Attack from both arms

Run Arm A (the workflow fan-out over the complete logic) and Arm B (your hands-on ideal-user-then-attacker pass, judging every LLM output). Quality over cost: many adversaries, many angles, a real and thorough hands-on session. A thin attack finds thin flaws.

*Done when:* every code lens has returned a concrete flaw or an explicit "clean", AND you have driven the real app through the happy path plus a hostile pass that exercised every primary input and each limit named in the contract.

### 3. Verify each flaw before you touch code

Arm A's flaws arrive already reproduced (the workflow is the sole executor); reproduce each Arm B flaw yourself. A flaw with no reproduction is a hypothesis — set it aside, do not chase it as a fact. For an LLM-output flaw, confirm it is *systematic* (it recurs across a few runs), not one unlucky sample.

*Done when:* every flaw you will fix has a reproduction you have seen fail.

### 4. Fix it surgically, by the four rules, and pin it

Fix the cause with the **smallest, simplest change that removes it — nothing speculative, touching only what the flaw requires** (Simplicity First and Surgical Changes; the whole loop is Goal-Driven and step 1 was Think Before Coding). Then pin it so it cannot return: a regression test for a code flaw; for an LLM-output flaw, a deterministic oracle on the grounded part, a judge-eval, or a hostile-input regression — **never a keyword or semantic-similarity test.** `references/attack-lenses.md` Part 3 owns the pinning taxonomy and the why.

*Done when:* each confirmed flaw has a fix that traces to it, a pin that would fail without the fix, AND the feature's own gate and tests are green again before you re-attack.

### 5. Re-attack with fresh eyes

Re-run both arms against the fixed feature — the lenses again with the updated known-flaw list (so they hunt NEW failures, not fixed ones) and a fresh hands-on pass. A fix often opens a new seam; the only way to know is to attack again.

*Done when:* a fresh round met step 2's coverage bar (every lens, plus the happy path and the limit pass) against the fixed feature.

### 6. Loop until the adversary surrenders

Stop only when **two rounds in a row find no new blocking flaw**. One clean round can be luck; two is the signal the feature is hardened. A flaw you deliberately will not fix (genuinely out of scope) is recorded as *accepted* so it stops blocking — but accepting is not a way to end the loop early; two dry rounds is.

*Done when:* two consecutive rounds surface no new blocking flaw.

## Worked example: a "summarize this report" feature (LLM + code)

- **Arm A** finds: empty report -> crash; a 5 MB report -> timeout; two reports with the same id -> silent overwrite.
- **Arm B** (you, in the browser): the happy path reads well, but judging the summary you catch a **number that is not in the source** (hallucination) and a total that disagrees with the table above it (inconsistency). Neither would be caught by a keyword check.
- **Verify**, then **fix surgically**: pin the crash / timeout / overwrite as tests; pin the hallucinated number as a deterministic check (every figure in the summary must equal a value in the source) plus a judge-eval for consistency; confirm the suite is green again.
- **Re-attack**: a fresh pass finds the fix rounded a percentage wrong; fix it; the next two rounds are dry -> hardened.

## Orchestrating with workflows

`assets/workflow-template.mjs` runs one Arm-A round. Invoke it each round, passing the feature surface and what is already known:

```
Workflow({ scriptPath: ".../adversarial-workflow-loop/assets/workflow-template.mjs",
           args: { repo, feature, contract, seen, accepted } })
```

It fails fast on a missing input or a dirty tree, fans the lenses out *statically* (they propose repros, they do not execute), then reproduces each fresh flaw *serially* as the sole executor, and returns the confirmed flaws plus `dry` and `invalid` hints. **You** own the outer loop: carry `seen` forward (previous seen plus the flaws you just fixed) and `accepted` (your WONTFIX list), and judge for yourself whether each confirmed flaw is genuinely new — you know what you fixed, so `dry` is only a hint, not the authority. Run Arm B by hand, fix, re-run. A round that comes back `invalid` (an adversary errored or the tree was dirty, so "found nothing" is untrustworthy) is not a dry round — re-run it. Treat a non-empty `unconfirmed` list (proposals the verifier could not reproduce) as "look here by hand" before trusting a dry round, not as noise. Cap the outer loop (around six rounds) so a pathological feature cannot spin forever; if you hit the cap, report the remaining flaws plainly.

## References

- `references/attack-lenses.md` — the authoritative lens list, the hands-on stances, and the LLM-as-judge rubric (and the pinning taxonomy).
- `closed-loop-orchestration` — the loop this inverts.
