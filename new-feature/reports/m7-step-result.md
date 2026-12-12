# M7 — result of the pre-registered STEP test

Plan: `new-feature/reports/m7-step-prereg.md` (written before the run, not changed after).
Script: `scripts/tests/experiment-b-step.mjs`. Run: `node scripts/tests/experiment-b-step.mjs`.

## Primary test (pre-registered)

Coarse key, STEP = 0.3, held-out seeds 101–120, first 50 choices in C' = bottom/short/return.

| Measure | Value |
| --- | --- |
| Transfer gap (paired mean outcome) | **0.016** (sd 0.051, n = 20) |
| Threshold | ≥ 0.05 |
| Result | **FAIL** |

Exact key, STEP = 0.3, same seeds: gap **0.000**, as expected (no lesson matches C' under the exact key).

## Exploratory dose-response (seeds 1–20, coarse key; not used for pass)

| STEP | Gap (mean) | sd |
| --- | --- | --- |
| 0.1 (design value) | 0.016 | 0.048 |
| 0.2 | 0.012 | 0.061 |
| 0.3 | 0.010 | 0.059 |
| 0.5 | −0.006 | 0.044 |

The STEP = 0.1 row reproduces the M4 follow-up exactly, so the harness matches the earlier run.

## Reading

- A larger STEP does not close the gap. It flattens and then reverses at 0.5.
- So prior size is not the lever either. The earlier explanation in `m7-gate-check.md`
  (prior too small) is **not supported** by this run.
- The likely reason: the fresh learner learns the good option (`wave`) within the same
  50 choices, so the head start from a prior has little to add. That is a property of this
  test's window and visitor model, not something a retrieval or embedding change would fix.

## Decision

- M7 part 1 (embeddings): **closed.** Neither matching (exact/coarse key) nor prior size
  (STEP 0.1–0.5) reaches the 0.05 threshold. Embeddings would only change matching.
- M7 part 2 (LLM reflection): still blocked on the owner decision and privacy/cost review.
- No constants or files under `scripts/root/js/bot/` were changed.

## Caveats

- One test window (first 50 choices) and one visitor profile. A longer window or a different
  profile could show a different gap; that would be a new pre-registered experiment.
- A bug in my first draft of the new script (missing `visit` field on rows) gave zero lessons
  and was fixed before the reported run. `experiment-b.mjs` was not affected.
