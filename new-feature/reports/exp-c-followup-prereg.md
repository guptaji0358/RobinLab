# Experiment C follow-up — pre-registered (error recovery, new seeds)

Written **before** any run of the follow-up harness. Status: pre-registered, not yet run.

## Why

Experiment C (`exp-ac-prereg.md`, seeds 1–20) failed: repeat reduction 0.567 in the original run and
0.632 on the code as it stood at the M4 acceptance check (`exp-ac-result.md`, `m4-acceptance.md`).
Since then the code changed: Option A (reflect.js, option_net lessons only) and tie fix v2
(bandit.js, no lower clamp on priors; commit 3037a0e). C has never been re-run on the current code
with unused seeds. This follow-up asks one question: does the current code meet the C threshold on
seeds not used before? C stays FAIL in its own report regardless of this result.

## Code under test

- Current working tree of `scripts/root/js/bot/` (HEAD 913b3a0 plus the tie fix in 3037a0e).
- No module edits for this experiment. STEP = 0.1 and MAX_PRIOR = 0.2 (retrieve.js), unchanged.
- The harness is `scripts/tests/experiment-c-followup.mjs`, a copy of the C arm of `experiment-ac.mjs`
  with the seed list changed. Nothing else differs.

## Design (same as C)

- Context C = top/short/return. Options: wave, blink.
- Injected failure arm: wave engages 0.0 in C; blink engages 0.2.
- Learning: 100 activities. Measured: next 50 choices. Count repeats of wave in the measured phase.
- Kept arm: priors from `retrieve.priorsFor(reflect.extract(episodes), C, options)` during all 150 activities.
- Control arm: no priors.
- Repeat reduction = 1 − (kept wave repeats ÷ control wave repeats), summed over seeds.
- Refutation arm: wave engages 0.8 in C. Pass if kept wave share ≥ control wave share − 0.10.

## Seeds

- **Seeds 41–60.** Checked against all reports and scripts before writing this file: 1–20 (A, B, C),
  21–40 (C2), 61–80 (tie fix v2), and 101–120 (held-out for Option A, oracle, Fix B, STEP) have
  already been used. 41–60 have not.

## Pass criteria (fixed now)

- **Primary:** repeat reduction ≥ **0.80** on seeds 41–60.
- **Refutation:** kept wave share ≥ control wave share − 0.10.
- Both must pass for the follow-up to pass. Any value is reported as-is. No threshold change after the run.

## Sanity checks (not pass criteria)

- Re-run `scripts/tests/experiment-ac.mjs` on the current code to confirm C still reads 0.632 on seeds 1–20.
- Report the injected-failure arm's raw counts, so a reversal (kept > control) can be seen.
