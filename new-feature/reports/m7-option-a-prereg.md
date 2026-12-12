# Option A — pre-registered test: polarity from net outcome

Written before running. Owner chose to test A.

## Change under test (prototype in the harness only)

For each option in the context, from the learning-phase episodes:
- `mean` = mean outcome (+1 engaged, −1 not) over all visits where that option was chosen.
- `polarity` = +1 if mean > 0, −1 if mean < 0, no lesson if mean = 0.
- `confidence` = share of that option's visits whose outcome has the same sign as `polarity`.
- Prior = `polarity × confidence × STEP`, clamped to ±MAX_PRIOR (STEP 0.1, MAX_PRIOR 0.2, unchanged).

This replaces the rule-based polarity for priors only. It does not change `reflect.js`, M5 or M6.

## Test

- Learn in C (top/short/return), 300 activities, coarse key; test in C' (bottom/short/return), first 50 choices.
- Held-out seeds 101–120. Pass: paired transfer gap (A priors − fresh) ≥ 0.05.
- Baseline (unfiltered rule-based priors) and Fix B are reported on the same seeds for comparison.

## Scope

Harness: `scripts/tests/option-a-polarity.mjs`. No file under `scripts/root/js/bot/` changes until the
result is recorded and the owner approves it.
