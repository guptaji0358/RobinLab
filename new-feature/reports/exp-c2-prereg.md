# Experiment C2 — pre-registered follow-up (error recovery)

Status: **pre-registered, not run.** Written after the Experiment C failure (`exp-ac-result.md`, 0.567 against 0.80).
Nothing here changes the original C result; C stays a FAIL.

## Why a follow-up

In C, the lesson priors were bounded by the design STEP (0.1 × confidence). Reflection output was
already fixed by Option A. The oracle check showed priors of ±0.2 can move transfer a lot, so the
prior size is a plausible limit for error recovery too. This is one hypothesis, tested once.

## Change from C (only this)

- STEP = **0.3** for priors in the test (MAX_PRIOR stays 0.2). Everything else is as in C:
  same injected failure (wave always disengages in C), blink engages 0.2, 100 learning activities,
  50 measured, control with priors off.

## Seeds and pass

- **Held-out seeds 21–40** (not used in C, A, or the oracle/Fix B/Option A tests on 101–120).
- Pass: repeat reduction ≥ **0.80** against control (same as C). Refutation arm: kept wave share
  ≥ control − 0.10 (same as C), wave engages 0.8.
- Any result is reported as-is; the threshold is not changed after the run.

## Implementation note

STEP is a module constant. The run will use a harness-side prior function with `step` passed in,
the same way `experiment-b-step.mjs` does, so `scripts/root/js/bot/` is not edited.
