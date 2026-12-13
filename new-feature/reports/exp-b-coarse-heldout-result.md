# Experiment B, coarse key, held-out seeds 121–140 — result (pre-registered in exp-b-coarse-heldout-prereg.md)

Script: `scripts/tests/experiment-b-heldout-coarse.mjs`. Current code (Option A, tie fix v2), STEP 0.1, MAX_PRIOR 0.2.
Learn in C = top/short/return (300 activities, scrollBand coarsened to `unknown`), test in C' = bottom/short/return, first 50 choices, 20 seeds.

## Coarse-key transfer

| Learner | good-share | mean outcome |
| --- | --- | --- |
| Transfer (coarse-key priors from C) | 0.761 | 0.322 |
| Fresh (no priors) | 0.699 | 0.266 |

- Paired transfer gap (mean outcome): **0.056** (sd 0.061, n = 20). Threshold ≥ 0.05.
- Result: **PASS**, but the margin is small (0.006 above threshold). Standard error is about 0.014 (0.061 / √20),
  so the 95% interval on the gap is roughly 0.03 to 0.08 (t ≈ 4.1 against zero).
- Priors seen for C' on seed 121: wave +0.083, blink −0.083.

## Sanity (not a pass criterion)

- Exact key (scrollBand kept): gap **0.000** (sd 0). Same as the earlier exact-key result: no lesson matches C'.

## Reading and status

- This is the first coarse-key B pass on seeds that were not used to choose the coarse key. It is a pass against
  the pre-registered criterion.
- The exact-key B as written in `05-evaluation.md` still FAILS (gap 0.000). Reporting it as a pass would require
  the coarse key to be accepted as the spec; that is the owner's decision.
- M4 "done" status is **open**, pending the owner's decision (see `m4-acceptance.md`). This result is one input to it.
- No threshold, constant or code was changed for this run.

## Status note (added 2026-12-13)

- **UNVERIFIED.** Baseline and execution provenance are not established: the run timestamp is not recorded, and
  the harness and this result are uncommitted. Do not combine with pre-v2 results. See `v2-provenance-audit.md` §7.
- Code state: HEAD `913b3a0`; `bandit.js` as committed in `3037a0e`.

## Correction (appended 2026-12-13, see provenance-investigation-2026-12-13.md)

- This result was run on v2 code (`3037a0e`). It is conditional on the owner's v2 decision. If v2 is rejected, it must be re-run on pre-v2 code (`3037a0e^`) before it can be compared to the baseline.
- The harness and this result are untracked. They are not committed-state evidence.
