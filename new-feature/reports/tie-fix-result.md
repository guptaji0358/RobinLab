# Tie fix — result (pre-registered in tie-fix-prereg.md)

Patched copy in scratchpad (repo `bandit.js` NOT changed). Run: `tiefix-run.mjs` plus `node --test` on the copy.

| # | Test | Result | Pass? |
| --- | --- | --- | --- |
| 1 | Primary: C2 arm, STEP 0.3, seeds 41–60, repeat reduction (target ≥ 0.80) | kept 38 vs control 181 wave picks → **0.790** | **FAIL** (by 0.010) |
| 2 | Refutation: wave good, kept share ≥ control − 0.10 | kept 0.912, control 0.774 | PASS |
| 3 | Experiment A, seeds 1–20, last-50 gap ≥ 0.10 and t > 2.093 | gap 0.116, t 5.84 | PASS |
| 4 | Bot suite (131 tests) | **128 pass, 3 fail** | **FAIL** |
| 5 | Zero-draw ties ≤ 1% of choices | 0 of 3000 | PASS |

Failing bot tests on the patched copy:
- a repeated activity earns less credit than a fresh one, for the same engagement
- recall: an activity that went badly lately is picked less often than an equal one
- the recent-repeat window only looks back over the window asked for

These tests encode the habit and repeat behaviour that the fix changed (no habit boost for negative draws).

## Decision

Not all five pass, so the fix is **not** applied to `bandit.js`. Thresholds were not changed after the run.
Test 1 misses by 0.01, and the three bot tests show the change alters behaviour the suite depends on.
Any retry needs a new pre-registered design (for example, keep the habit boost for negative draws and only remove the lower clamp), on new held-out seeds.
