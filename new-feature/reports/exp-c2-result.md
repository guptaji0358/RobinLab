# Experiment C2 — result (pre-registered in exp-c2-prereg.md)

Script: `scripts/tests/experiment-c2.mjs`. STEP 0.3 (harness-side), seeds 21–40, coarse key not used (context C).

## Injected failure (wave always disengages in C)

| Arm | wave picks (of 1000) | share |
| --- | --- | --- |
| Lessons, STEP 0.3 | 676 | 0.676 |
| Control (no priors) | 173 | 0.173 |

Repeat reduction **−2.908** (target ≥ 0.80). **FAIL.** The lessons made the bad option *more* frequent.

## Refutation (wave engages 0.8)

Kept wave share 0.917, control 0.757. **PASS** (not blocked).

## Reading (not yet verified)

- The option_net lessons are correct: `wave` polarity −1, confidence 1; `blink` polarity −1, confidence 0.79 (checked on seed 21).
- With STEP 0.3 the priors clamp both options' draws to 0. `choose()` then ties at 0, and ties resolve to the first option in the list, which is `wave`. That is a plausible cause of the reversal. Not verified by a run.
- The same design at STEP 0.1 (experiment C, seeds 1–20) reduced repeats by 0.567, so the effect depends strongly on the prior size.

## Status and next steps (not done)

- C2 is a FAIL. Original C is also a FAIL. No threshold was changed.
- Before any claim: verify the tie-at-zero cause (count choices with both draws 0), then pre-register a fix (e.g., how ties are broken, or capping how far a prior can push a draw). Changing the tie rule touches `bandit.js` and needs approval.

## Verification of the tie cause (run)

Instrumented copy of `bandit.js` in the scratchpad (repo untouched). Same C2 injected-failure arm, seeds 21–40.

- Choices where **every option's draw was 0** (a tie at zero): **1670**.
- Of those tie choices, **1670 went to `wave`** (100%). The tie is resolved to the first option in the list.
- The count covers all 150 activities per run (learning and measured phases), so it is not limited to the 50 measured choices.
- Result: **verified.** With STEP 0.3, the lesson priors clamp both options' draws to zero, and every tie is awarded to `wave`. That explains the reversal.

Not done: no fix applied. A tie-break change touches `bandit.js` and needs approval, plus a new pre-registered test.

## Provenance note (added 2026-12-13)

- Run on pre-v2 code, i.e. baseline `3037a0e^` (`6d4aa5d`); committed in `913b3a0`. Baseline ID per `v2-provenance-audit.md` §6.
