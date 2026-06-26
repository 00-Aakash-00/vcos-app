# Attack lenses: the adversary's playbook

How to break a feature by logic and limits. Part 1 is the code-logic fan-out (Arm A). Part 2 is your hands-on browser pass (Arm B). Part 3 is how to judge LLM output and how to pin an LLM flaw. The standing rule across all of it: a flaw is a *reproducible* failure (input or sequence, expected vs actual, suspect path), never a vague worry — and "found nothing" is an honest result, not a failure to try.

## Part 1 — Code-logic lenses (Arm A)

This is the authoritative lens set: SKILL.md only teases a few, and `assets/workflow-template.mjs` mirrors this list in its `LENSES` array — keep them in sync here. Give each adversary one lens and the complete logic. One concrete flaw beats ten hand-wavy ones.

- **Boundary & degenerate inputs** — empty, null, zero, one, negative, max, huge, duplicate, whitespace/unicode, valid-type-but-nonsense. The classic: does N=0 divide by zero, does the empty list crash the reducer.
- **Invariants** — name the property that must always hold (totals reconcile, ids are unique, a balance never goes negative, an operation is idempotent) and construct the input that violates it. Check the postcondition after a hostile precondition.
- **State, ordering & retries** — out-of-order events, double-submit, retry of a half-applied write, two operations racing, a stale read, a delete of something in use. Does replaying the same request twice change the answer.
- **Scale & limits** — large N (time, memory, timeout), pagination edges, deep nesting, long strings, rate limits. The thing that works at 10 and dies at 10,000.
- **Error & partial-failure paths** — a dependency returns garbage, times out, or fails mid-operation. Does the system corrupt state or fail safe; is a partial write left behind.
- **Spec vs behavior** — read what was actually asked, then find the input where the implementation quietly does something else. The gap between the requirement and the code is a flaw even when nothing crashes.
- **Regression in neighbors** — the new feature shares state or code with existing ones. Exercise the adjacent feature and confirm the new work did not break it.
- **Numerical, units, time** — off-by-one, rounding and leftover cents, float drift, sign, currency, timezone, DST, locale.
- **Lifecycle** — create -> update -> delete -> re-create; concurrent delete; use-after-delete; resurrection of a tombstoned record.

## Part 2 — Hands-on stances (Arm B, you in the browser)

Static review misses what only appears in use. Open the real app and run two passes:

- **Ideal user.** Walk the primary flow end to end the way a real, competent user would. Does it actually work, is the state correct after each step, does it feel right, is the copy honest. A happy path that is subtly wrong is a flaw.
- **Attacker.** Now push it: paste the 10,000-row file, submit the empty form, double-click the button, navigate back mid-flow, open two tabs and act in both, feed it the input the field clearly did not expect. Watch for wrong results, stuck states, lost work, and surprises.

Capture each flaw with the exact steps and the observed-vs-expected, the same as a code flaw.

## Part 3 — LLM-as-judge

Where an output came from a model, there is no deterministic oracle, so **you are the judge** — you read the output and rule on it. Judge for:

- **Hallucination / grounding** — every concrete claim (a number, a name, a quote, a fact) must trace to the source. A figure that is not in the input is a flaw.
- **Consistency** — the output must not contradict itself or the data it sits next to (a total that disagrees with its own table).
- **Spec & instruction-following** — it did what was asked, in the required shape, without ignoring a constraint.
- **Quality** — it is genuinely useful, not just plausible-sounding filler.
- **Over-reach** — it did not invent authority, take an action it should only have drafted, or assert certainty it does not have.

### Do not test LLM output with keyword or semantic-similarity matching

A correctness check that greps for an expected phrase passes on a hallucinated neighbor and fails on a correct paraphrase; an embedding-similarity check rewards "sounds related" over "is right". Both manufacture false confidence and are the most common way an LLM eval lies to you. Pin an LLM flaw one of three honest ways instead:

1. **Deterministic oracle on the grounded part** — extract the structured/numeric content and assert it equals a value computed in code (the figure in the prose must equal the figure the math produced). This is the strongest pin.
2. **LLM-as-judge eval** — a saved case where a judge (you, or a separate model given a rubric) rules pass/fail on the quality dimension that has no numeric oracle.
3. **Hostile-input regression** — the empty / huge / malformed case that misbehaved, asserted to no longer crash or corrupt.

For grounding specifically, require the cited **evidence to appear verbatim in the source** — that checks the claim is sourced, which is different from matching the claim against a keyword.
