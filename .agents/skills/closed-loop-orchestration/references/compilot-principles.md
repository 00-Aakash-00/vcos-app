# COMPILOT: the method and the evidence

Source: Merouani, Kara Bernou, Baghdadi, *Agentic Auto-Scheduling: An Experimental Study of LLM-Guided Loop Optimization* (COMPILOT), arXiv:2511.00592 (PACT 2025). This file backs the steps in `SKILL.md` with the paper's mechanism and numbers, so the loop's shape is an argument from evidence, not taste.

## The mechanism

COMPILOT pairs an off-the-shelf LLM (no fine-tuning) with a compiler in a closed loop. The LLM proposes a sequence of loop transformations; the compiler checks them and reports back; the LLM refines using the accumulated dialogue as episodic memory. One pass of the loop:

1. **Propose** — the LLM emits reasoning then a schedule, in a structured block the parser can extract.
2. **Lightweight pre-filter** — a cheap, compiler-independent check for syntax, valid identifiers, and preconditions (e.g. perfect nesting before an interchange). Catches malformed proposals before paying for the expensive check.
3. **Formal legality** — polyhedral dependence analysis proves the transformation preserves semantics. Only legal schedules proceed.
4. **Execute and measure** — the transformed program is compiled, run, and timed; the reward is `original_time / transformed_time`.
5. **Typed feedback** — one of five categories (below) goes back into context; the LLM adapts.

This is the source of the two-tier idea in SKILL.md step 1+3 (**gate before reward**): a cheap legality filter, then a rigorous one, then — only for what survives — the costly reward measurement.

## The five feedback categories

Feedback is *typed*, never a bare "failed". Each category tells the model something different and steers the next attempt:

1. **Invalid schedule** — syntactically malformed or violates a precondition. (The cheap pre-filter caught it.)
2. **Illegal schedule** — well-formed but breaks a data dependency. (The formal legality check caught it.)
3. **Solver failure** — the compiler could not compute parameters (e.g. skewing factors).
4. **Compiler crash** — an unexpected failure, returned with the error message.
5. **Successful execution** — legal and ran; returns the measured speedup or slowdown.

Lesson for SKILL.md step 3: feedback must carry the *category and specifics* (which check failed, where, why), because that is what lets the next iteration fix the cause rather than guess.

## The numbers that justify each step

- **Closing the loop is the big lever.** With feedback vs. without (open-loop "propose and hope"), gemini-2.0-flash at T=30: +23% single-run (2.66x vs 2.01x) and +28% best-of-5 (the paper reports the delta, not an absolute without-feedback best-of-5 figure); ~40% single-run with GPT-4o. *Backs: build the instruments, then loop.*
- **Do not trust a self-check.** When the LLM generated code directly and verified its own output, ~17.6% of the *best (outperforming)* schedules produced wrong output on re-test, and ~17.9% of *all* schedules that passed the initial check were illegal under random inputs. The narrower 17.6% is the sharper point: the schedules the loop would have shipped were the wrong ones. Delegating correctness to an independent checker (the compiler) is what made results trustworthy, and direct generation also cost ~5.3x more tokens. *Backs: verify with a second pair of eyes (step 5).*
- **Best-of-N helps, then saturates.** K=1 -> 2.66x, K=5 -> 3.54x (a real jump from exploring diverse paths), then it decelerates sharply: K=10 -> 3.75x, K=13 -> 3.82x. So N around 5 captures most of the benefit; 3-5 is an engineering call, not a paper-derived constant. *Backs: best-of-N (step 4).*
- **More iterations help with diminishing returns.** T=1 -> 1.41x, T=10 -> 2.15x, T=30 -> 2.68x, T=75 -> 3.06x. A budget around 30 captured most of the gain. *Backs: loop under an attempt budget (step 3).*
- **The model quits too early.** It stopped after a big jump (conservatism) or after repeated failures (stuck in a local optimum). Performance comparable to the standard T=30 run only returned after the loop handler pushed it past its *fifth* quit attempt. *Backs: do not stop early (step 6).*
- **Reasoning first earns its keep.** Removing the upfront program analysis cost ~8% (single) / ~4% (best-of-5); removing per-iteration reasoning cost ~11% (GPT-4o single). *Backs: analyze before proposing; make the worker reason, not just emit.*
- **Not everything helps.** Adding hardware specs to the prompt made no statistically significant difference — the empirical feedback dominated any upfront hint. *Lesson: trust the measured loop over clever priors.*

## Translating compiler terms to general engineering

| COMPILOT | Your loop |
|---|---|
| Compiler legality check (dependence analysis) | The **gate**: build + typecheck + lint |
| Measured speedup vs. baseline | The **reward**: tests, evals, browser/e2e |
| Lightweight pre-filter | Cheap checks before expensive ones |
| Five typed feedback categories | Structured `{pass, failureType, details}` fed back |
| Best-of-K = the MAX of K independent runs (median is only the cross-resample reporting estimator) | Best-of-N candidates scored on the reward, keep the max |
| Compiler as independent oracle | An independent verifier, never the producer's self-report |
| Push past the 5th quit | Hold the loop open until ground-truth-green |
