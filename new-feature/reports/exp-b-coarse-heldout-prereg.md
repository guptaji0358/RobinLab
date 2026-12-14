# Experiment B — coarse-key variant on NEW held-out seeds (pre-registered)

Written **before** the harness is run. Status: pre-registered, not yet run.

## Why

Experiment B as specified (exact key) failed: gap 0.000 (`m4-experiment-b.md`). The coarse-key
variant (scrollBand dropped from the key) passed at 0.080 in the M4 check, but it was chosen after
the exact-key failure, on seeds 1–20, so that pass does not count. The M4 status decision needs a
coarse-key test that was chosen before the run and uses seeds never seen by that variant.

## Code under test

- Current `scripts/root/js/bot/` as in HEAD 913b3a0 plus tie fix v2 (3037a0e). Includes Option A
  (reflect.js: option_net lessons only) and the STEP 0.1 / MAX_PRIOR 0.2 constants in retrieve.js.
- No module edits. Harness: `scripts/tests/experiment-b-heldout-coarse.mjs`.

## Design (same as Experiment B, coarse key)

- Learn in C = top/short/return, 300 activities, options wave (engages 0.8) and blink (0.2).
  Learning uses the coarse key: scrollBand set to `unknown`.
- Extract lessons with `reflect.extract` (MIN_VISITS 5).
- Test in C' = bottom/short/return, first 50 choices, coarse key on retrieval too.
- Transfer learner: priors from `priorsFor(coarse lessons, coarse(C'))`. Fresh learner: no priors.
- Paired gap = mean outcome of transfer minus fresh, per seed, over the seeds.

## Seeds

- **Seeds 121–140.** Not 1–20 (A, B, C), not 21–40 (C2), not 41–60 (C follow-up), not 61–80 (tie fix
  v2), not 101–120 (Option A, oracle, Fix B, STEP). Checked against all reports and scripts before
  this file was written.

## Pass criterion (fixed now)

- Paired transfer gap (mean outcome) **≥ 0.05** over seeds 121–140.
- Reported with sd and n = 20. The exact-key arm is reported as a sanity figure only (expected 0.000).
- No threshold or constant change after the run. A failure is reported as a failure.

## What this does and does not decide

- A pass supports closing M4 Experiment B on the coarse key. It does not change the exact-key B result.
- A fail means the coarse-key B transfer is not confirmed on unseen seeds, and M4 stays open.
