# Tie fix v2 — pre-registered (bandit.js choose), not run

Follows `tie-fix-result.md`, where v1 (no lower clamp, no habit boost for negative draws) failed:
primary 0.790 against 0.80, and 3 bot tests failed.

## Change under test (harness-side copy first; bandit.js untouched until approved)

Only the lower clamp changes. The habit term is kept for every draw, including negative ones:
- `p' = min(1, p + prior)` (no `max(0, …)`).
- `draw = p' × w × habit^repeats(opt)` for all `p'` (the same expression as today, with `p'` allowed below 0).

Rationale: a negative draw repeated more often gets more negative, so the habit term does not reverse
the ranking. Only the lower clamp (the cause of ties at zero) is removed.

## Tests (fresh seeds, pre-registered)

1. **Primary (C2 arm, STEP 0.3, seeds 61–80):** repeat reduction ≥ **0.80** against control (original bandit, priors off).
2. **Refutation (wave engages 0.8, seeds 61–80):** kept wave share ≥ control − 0.10.
3. **Experiment A (seeds 1–20, STEP 0.1):** last-50 gap ≥ 0.10 and paired t > 2.093.
4. **Bot suite:** `node --test scripts/tests/bot-*.test.mjs` all pass (131 / 131) on the patched copy.
5. **Zero-draw ties:** ≤ 1% of choices on the C2 arm.

Seeds 41–60 (v1) are not reused. Any failure is reported as a failure; thresholds are not changed after the run.
`bandit.js` changes only if all five pass and the owner approves.
