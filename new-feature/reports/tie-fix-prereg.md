# Tie fix — pre-registered (bandit.js choose), not run

Written after the verified cause (`exp-c2-result.md`): with prior step 0.3, the lower clamp at 0 makes
both options' draws equal zero, and ties go to the first option, which is `wave`.

## Change under test (harness-side first; bandit.js untouched until approved)

In `choose()`, the prior-adjusted probability is not clamped at 0 from below (upper clamp at 1 kept):
- `p' = min(1, p + prior)` (no `max(0, …)`).
- Draw: if `p' ≥ 0`, `draw = p' × w × habit^repeats`; if `p' < 0`, `draw = p' × w` (no habit boost to a negative draw).
- So an option pushed below zero ranks below options that are not, and ties at zero are rare.

Only the lower clamp and the negative-draw habit rule change. Everything else in bandit.js is as is.

## Tests (held-out seeds, pre-registered)

1. **Primary (C2 arm, injected failure, STEP 0.3, seeds 41–60):** repeat reduction ≥ **0.80** against control.
   Control is the unchanged bandit with priors off, on the same seeds.
2. **Refutation (wave engages 0.8, seeds 41–60):** kept wave share ≥ control − 0.10.
3. **No regression on Experiment A (seeds 1–20, STEP 0.1, as in exp-ac):** last-50 gap ≥ 0.10 and paired t > 2.093.
4. **Bot suite:** `node --test scripts/tests/bot-*.test.mjs` all pass (currently 131 / 131).
5. **Tie count:** on the C2 arm, zero-draw ties ≤ 1% of choices (verified count method: instrumented copy in scratchpad).

Any failure is reported as a failure. Thresholds are not changed after the run.
Change to `bandit.js` is made only if all five pass and the owner approves.
