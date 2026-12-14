# M4 — retrieval and priors: acceptance

Milestone acceptance (roadmap 04): "Experiment A and B in 05-evaluation.md pass their thresholds.
If keyed retrieval misses on the B-set, record it and only then consider embeddings (M7)."

Run on the current code (after Option A, commit 3b1506f, and 3037a0e):
- `node scripts/tests/experiment-b.mjs`
- `node scripts/tests/experiment-ac.mjs`
- `node --test scripts/tests/bot-*.test.mjs` → 133 / 133 pass

## Results

| Experiment | Design | Threshold | Result | Notes |
| --- | --- | --- | --- | --- |
| **A** repeated task | kept vs cleared memory, last 50, 20 seeds | gap ≥ 0.10, p < 0.05 | **PASS** (gap 0.116, t = 5.84) | from `experiment-ac.mjs` |
| **B** transfer, as specified (exact key) | learn C, test C', first 50 | gap ≥ 0.05 | **FAIL** (gap 0.000) | `priorsFor` finds no lesson for C' because the key includes scrollBand |
| **B** transfer, coarse key (scrollBand dropped) | same | gap ≥ 0.05 | PASS on current code (gap 0.080, sd 0.077, n = 20) | **Not a clean pass**: this variant was chosen after the exact-key failure |
| **B-held-out** Option A | pre-registered, seeds 101–120 | gap ≥ 0.05 | PASS (gap 0.078) | `new-feature/reports/m7-option-a-result.md` and `m7-option-a-applied.md` |
| **C** error recovery | injected failure on `wave` in C, 50 choices after learning | repeat reduction ≥ 0.80 | **FAIL** (0.632 now; 0.567 in the original run) | Not re-tuned. See `exp-ac-result.md` |

Current C refutation arm (wave actually good): kept 0.847 vs control 0.759 → PASS.

## Reading

- The roadmap acceptance is **not fully met**. Experiment B as written fails, and the coarse-key
  variant that passes was chosen after that failure. The pre-registered held-out test of the
  final design (Option A) passes, which is the strongest evidence for transfer so far.
- Experiment C fails its threshold. The roadmap says a failing threshold is reported, not
  adjusted. It remains open and needs its own pre-registered follow-up.
- Numbers for C changed between runs (0.567 → 0.632) because the code and harness changed after
  the original report. Both values are recorded here; neither was tuned to pass.

## Decision needed

Whether M4 counts as done. Options: (a) accept A + held-out B as M4 acceptance and log the
exact-key B failure as a known limit; (b) keep M4 open until a new pre-registered B test on the
coarse key passes. The M7 closure (`m7-closure.md`) does not depend on this choice.

## Correction (appended 2026-12-13, see provenance-investigation-2026-12-13.md)

- The C change from 0.567 to 0.632 was caused by the code, not the harness: the only bot change between `3037a0e^` and `3037a0e` is the v2 clamp removal in `bandit.js`. `experiment-ac.mjs` is byte-identical to its committed version. Both values were reproduced from committed code.
- "133 / 133 pass" includes the untracked `bot-m2-labels-acceptance.test.mjs` (2 tests). Committed state `913b3a0`: 131 / 131.
- The current-code results for C and B-coarse depend on the unapproved v2 change (`3037a0e`). Tie fix v2 is not approved.
