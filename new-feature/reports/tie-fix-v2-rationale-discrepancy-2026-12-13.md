# Tie fix v2: discrepancy in the pre-registered rationale (documentation only)

Date: 2026-12-13. Status: documentation of a discrepancy. **No change to the algorithm, the pre-registration, the result files, or any committed code.** Tie fix v2 remains implemented at `3037a0e` and **not approved**.

## What the pre-registration says

`tie-fix-v2-prereg.md`, section "Change under test", rationale:

> a negative draw repeated more often gets more negative, so the habit term does not reverse the ranking.

Preserved unchanged in `tie-fix-v2-prereg.md`.

## What the mechanism actually does

The draw is `draw = p' × w × habit^repeats`, with `habit = 0.9` (`scripts/root/js/bot/bandit.js`, `HABIT`). For a **negative** `p'`:

- `habit^repeats` **decreases** as repeats increase, so the factor shrinks toward 0.
- A negative draw multiplied by a shrinking factor moves **toward zero**, so the repeated option ranks **higher**.

Example (seed 24, choice 97, from `c2-seed-sensitivity-2026-12-13.md` §3b): `wave` p' = −0.200, repeats = 20, draw = −0.024; `blink` p' = −0.184, repeats = 0, draw = −0.184. `wave` wins.

Across seed 24's 138 both-negative choices, the more-repeated option was chosen in 113 (82%). This is a count from the instrumented diagnostic, not from the committed harness.

## Consequence for the record

- The stated rationale in `tie-fix-v2-prereg.md` is incorrect for negative draws. The habit term does reverse the ranking when draws are negative.
- The v2 pre-registered tests (seeds 61–80 and 141–160 primary/refutation; Exp A seeds 1–20; suite; ties) were not designed to detect this. Their passes do not rule it out (see `c2-seed-sensitivity-2026-12-13.md` §4: seeds 21–40 give v2 C2 repeat reduction 0.266; 141–160 give 0.828).
- The tie-fix-v2 result files (`tie-fix-v2-result.md`) and their appended corrections are unchanged by this note.

## What this note does not do

- It does not propose a change to `bandit.js`.
- It does not reclassify any pass or fail.
- The counterfactual test that would check this mechanism is pre-registered separately, unrun, unapproved: `exp-c2-counterfactual-habit-negative-prereg.md`.
