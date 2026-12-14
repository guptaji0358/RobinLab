# Fix B — result (pre-registered in m7-fix-b-prereg.md)

Script: `scripts/tests/fix-b-threshold.mjs`. Held-out seeds 101–120, coarse key, STEP 0.1, first 50 choices in C'.

| Priors | Transfer gap (mean outcome) | sd | n |
| --- | --- | --- | --- |
| Unfiltered (baseline) | 0.008 | 0.063 | 20 |
| Filtered, confidence ≥ 0.5 (Fix B) | **0.032** | 0.064 | 20 |

Threshold ≥ 0.05: **FAIL.** Fix B improves on the baseline (+0.024) but does not reach the threshold.

Not applied. `scripts/root/js/bot/` is unchanged. Any further change needs a new pre-registered test.

Reading: dropping the wrong-sign `blink` lesson helps, but the remaining wave-only prior is small (about +0.08).
Option A (polarity from net outcome) would address the sign problem at its source; it is untested.
