# Experiments A and C — result (pre-registered in exp-ac-prereg.md)

Script: `scripts/tests/experiment-ac.mjs`. Real modules (Option A: option_net lessons → priors). Seeds 1–20.

## Experiment A — repeated task: **PASS**

| Arm | Mean outcome, last 50 choices |
| --- | --- |
| Kept memory (lesson priors) | 0.472 |
| Cleared memory | 0.356 |

Paired gap 0.116 (threshold ≥ 0.10). Paired t = 5.84, df 19, critical 2.093 (p < 0.05). **PASS.**

## Experiment C — error recovery: **FAIL**

Injected failure: `wave` always disengages in C. Measured: 50 choices after 100 learning activities, 20 seeds.

| Arm | wave picks (of 1000) | share |
| --- | --- | --- |
| Lessons (kept) | 74 | 0.074 |
| Control (no priors) | 171 | 0.171 |

Repeat reduction **0.567**; the pre-registered pass needs ≥ 0.80. **FAIL.** The bandit already cuts the repeats
without lessons; the lesson priors cut them further, but not enough. Not adjusted after the run.

Refutation arm (wave actually good, engages 0.8): kept wave share 0.847, control 0.759 — the lesson does not block a good option. **PASS** (threshold: kept ≥ control − 0.10).

## Consequences

- M4 acceptance (Experiments A and B pass): A passes; B failed on the original design and was not re-run on the final design.
- M7 Part 2 and Experiment C failure are both open items. Experiment C needs its own pre-registered follow-up before any claim.

## Provenance note (added 2026-12-13)

- Run on pre-v2 code, baseline `3037a0e^` (`6d4aa5d`). Committed in `913b3a0`.
- Exp A figures (gap 0.116, t 5.84) are identical to the v1 and v2 reports; this coincidence is unexplained. See `v2-provenance-audit.md` §4.

## Provenance correction (appended 2026-12-13)

- The 0.632 value for Experiment C is a v2 result, reproduced from committed code: pre-v2 `3037a0e^` gives 0.567 (74 vs 171), v2 `3037a0e` gives 0.632 (63 vs 171). The harness is unchanged.
- The identical Experiment A figures are now explained: pick sequences are identical in all 20 seeds for both A arms between pre-v2 and v2. Details in provenance-investigation-2026-12-13.md §4.
- The original 0.567 result above is unchanged and remains the committed pre-v2 result.
