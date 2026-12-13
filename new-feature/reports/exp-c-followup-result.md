# Experiment C follow-up — result (pre-registered in exp-c-followup-prereg.md)

Script: `scripts/tests/experiment-c-followup.mjs`. Current code, STEP 0.1, MAX_PRIOR 0.2. Seeds 41–60 (unused before).

## Primary: injected failure (wave always disengages in C), 50 measured choices × 20 seeds

| Arm | wave picks (of 1000) | share |
| --- | --- | --- |
| Lessons (kept) | 68 | 0.068 |
| Control (no priors) | 181 | 0.181 |

Repeat reduction **0.624**. Threshold ≥ 0.80. **FAIL.**

## Refutation: wave actually good (engages 0.8)

| Arm | wave share |
| --- | --- |
| Kept | 0.849 |
| Control | 0.774 |

Kept ≥ control − 0.10: **PASS.**

## Sanity check (not a pass criterion)

`scripts/tests/experiment-ac.mjs` re-run on the current code, seeds 1–20: C repeat reduction **0.632** (63 vs 171),
matching the 0.632 in `m4-acceptance.md`. The harness and the earlier C run agree.

## Reading

- The follow-up does not reach 0.80 on fresh seeds. Error recovery is still a FAIL, and the result is
  stable across seed sets (0.632 on 1–20, 0.624 on 41–60).
- Lessons do reduce wave repeats (0.18 → 0.07), so the lessons help, but not enough to meet the threshold.
- No threshold, constant or code was changed for this run.
- Not investigated here: why the residual 0.068 repeats remain. It would need its own pre-registration.

## Correction (appended 2026-12-13, see provenance-investigation-2026-12-13.md)

- "Current code" in this report means v2 (`3037a0e`, HEAD `913b3a0`), not pre-v2. The 0.624 primary and the 0.632 sanity check are both v2 results.
- The 0.632 sanity value is reproduced from committed code. The pre-v2 commit `3037a0e^` gives 0.567 with the same harness.
- This result is conditional on the owner's v2 decision. If v2 is rejected, re-run on pre-v2 code before citing it against the baseline.
