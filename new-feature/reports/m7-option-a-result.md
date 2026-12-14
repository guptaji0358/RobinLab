# Option A — result (pre-registered in m7-option-a-prereg.md)

Script: `scripts/tests/option-a-polarity.mjs`. Held-out seeds 101–120, coarse key, STEP 0.1, MAX_PRIOR 0.2,
first 50 choices in C'.

| Priors | Transfer gap (mean outcome) | sd | n |
| --- | --- | --- | --- |
| Rule-based, unfiltered (baseline) | 0.008 | 0.063 | 20 |
| Fix B (confidence ≥ 0.5) | 0.032 | 0.064 | 20 |
| **Option A (polarity from net outcome)** | **0.076** | 0.070 | 20 |

Threshold ≥ 0.05: **PASS.** Sample priors (seed 101): wave +0.075, blink −0.084 (correct signs).

## Caveats

- Option A is a prototype in the harness. It is not in `reflect.js` or `retrieve.js`, and nothing under `scripts/root/js/bot/` changed.
- It changes lesson meaning (polarity = net outcome sign). M5 (validate.js) and M6 (macros, which needs confirmed positive lessons) would see different lessons. Their tests have not been run against it.
- One test window (first 50 choices), one visitor profile, one context change. Not yet checked in the in-context (C → C) sanity case or on other profiles.
- The result is on seeds 101–120, the held-out set chosen before the run. Seeds 1–20 were not used.

## Next step (not done)

Applying A to `reflect.js` / `retrieve.js` needs owner approval, then the bot test suite (`scripts/tests/bot-*.test.mjs`) and M5/M6 tests must be run against the change.
