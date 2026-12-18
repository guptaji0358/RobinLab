# C2 seed sensitivity: mechanism of the two behaviour patterns (EXPLORATORY diagnostic)

Date: 2026-12-13. Status: **exploratory, read-only diagnostic.** Nothing in `scripts/root/js/bot/` or `scripts/tests/` was changed. No threshold, seed rule, or acceptance criterion was changed. No new experiment was run and no fix is proposed for approval-free application. The instrumented code lives only in the scratchpad; the outputs, traces and scripts are preserved in `diagnostics-c2-seed-sensitivity/` (SHA-256 in its `SHA256SUMS.txt`).

Code states: pre-v2 `6d4aa5d` (clamp `Math.max(0, …)` present); v2 `3037a0e` (clamp removed; repo HEAD `ae57a09` has the same `bandit.js`). Harness: `scripts/tests/experiment-c2.mjs` at `a5a9a2c`/HEAD (SHA-256 `58f3bd29…`).

## 0. Reproduction check

Both snapshots, unmodified harness, reproduce `exp-c2-result.md` and the diagnostic numbers exactly:

| Block | State | Kept wave share | Control | Repeat reduction |
|---|---|---|---|---|
| 21–40 | pre-v2 | 0.676 | 0.173 | −2.908 |
| 21–40 | v2 | 0.127 | 0.173 | 0.266 |
| 141–160 | pre-v2 | 0.517 | 0.174 | −1.971 |
| 141–160 | v2 | 0.030 | 0.174 | 0.828 |

Scratch instrumentation (`scripts/instr.mjs`) logs, per choice, each option's raw Beta sample, the prior-adjusted sample, the habit repeat count, and the draw. It does not change any choice (checked: the same table above after instrumentation).

## 1. What the learner sees

Lessons are `option_net` with `wave` polarity −1 (confidence 1) and `blink` polarity −1 (confidence 0.79). With `STEP 0.3` and `MAX_PRIOR 0.2` the harness gives **prior −0.2 to both options** once lessons exist. Choice 1–8 have no priors. Blink's prior appears at choice 9, wave's at choice 11.

Environment: `wave` engages 0.0, `blink` 0.2, so `blink` is the better option. Its lesson is still negative (polarity −1, confidence 0.79), so both priors pull both draws down.

## 2. When the pattern starts (seed 24)

| | Pre-v2 | v2 |
|---|---|---|
| First choice with a tie or negative draw | choice 11 (zero-draw tie) | choice 9 (blink draw −0.075) |
| First run of 10 consecutive `wave` | choice 23 | choice 45 |
| Wave share, choices 101–150 | 50/50 | 50/50 |
| Control wave share, choices 101–150 | 9/50 | 9/50 |

After choice ~11 both draws are non-positive for the rest of the run (138 of 150 choices have both draws negative under v2). Repeat count of `wave` reaches 14 by choice 50 and 20 (the window maximum) by about choice 95.

## 3. Mechanism of the two patterns

### 3a. Pre-v2: tie-breaking at zero (the clamp is the cause)

- `p' = max(0, p + prior)`. With `prior = −0.2` and `p` below 0.2, the sample clamps to 0. When both options clamp, both draws are 0, the habit term is irrelevant (0 × anything = 0), and `choose()` keeps the first option in the list (`wave`).
- Seed 24: 133 zero-draw ties in 150 choices, **all 133 won by `wave`**. Verified in the trace (`traces/trace-pre-seed24.txt`). Earlier verification across seeds 21–40 (`exp-c2-result.md`): 1670 of 1670.
- Reward updates do not matter here: the clamped draw is 0 whatever the belief is.
- **Verdict: tie-breaking at zero, caused by the lower clamp.**

### 3b. v2: the habit term inverts ranking for negative draws (the persistence engine)

- Without the clamp, both draws can be negative. The habit term is `draw = p' × w × habit^repeats`, with `habit = 0.9`. For a **negative** `p'`, a larger repeat count makes `habit^repeats` smaller, so the negative draw moves **toward zero**. A repeated option therefore ranks **higher**.
- Seed 24, choice 97 (typical): `wave` p' = −0.200, rep = 20, draw = −0.024 (0.9^20 ≈ 0.12); `blink` p' = −0.184, rep = 0, draw = −0.184. `wave` wins because its penalty is "weaker".
- Across seed 24's 138 both-negative choices, the more-repeated option was chosen in **113 (82%)**. Under v2 the habit term rewards repetition whenever the draws are negative.
- **This corrects a stated rationale.** `tie-fix-v2-prereg.md` says a negative draw "gets more negative" with repetition, so the habit term "does not reverse the ranking". That is false: `habit^repeats` shrinks, so the negative draw gets less negative. The v2 pre-registration's reasoning did not account for this sign effect. The primary-test pass on seeds 61–80 and 141–160 does not rule it out.
- Reward updates work correctly: `wave`'s posterior mean falls to 0.005 by the end (true engagement 0). The bot "knows" `wave` is bad and still picks it, because the selection rule does not use the belief's ordering once draws are negative. The problem is the selection rule, not the learning.
- **Verdict: the habit term's sign behaviour, not tie-breaking, sustains the repeated bad choice under v2.**

### 3c. Where the seed dependence comes from

- Under both states the exit from the pattern needs a **positive** draw for `blink` (i.e. a Thompson sample above 0.2 for `blink`, which then beats `wave`'s non-positive draw). Whether that happens depends on the seed's early random draws. This is the exploration component of Thompson sampling. I did not measure the per-seed escape probability; this is the mechanism consistent with the data.
- `blink`'s posterior mean stays near 0.04 on seed 24 (true engagement 0.2), because `blink` is drawn rarely under its negative prior and so receives little evidence. This starvation is observed, not isolated; I did not test it separately.

## 4. Why removing the clamp helps some seeds and not others

Stuck = kept arm has ≥ 20 `wave` picks in choices 101–150 (of 50):

| Block | Pre-v2 stuck seeds | v2 stuck seeds | v2 transient lock-in |
|---|---|---|---|
| 21–40 | 16 of 20 | **2** (24, 35) | — |
| 141–160 | 13 of 20 | 0 | seed 150 (10-run at choice 20, then escaped) |

- The clamp creates a trap for almost any seed where both priors are active: ties go to `wave`, so the kept arm sticks. Removing it removes ties, so 14 of 16 stuck seeds on 21–40 escape.
- The v2 trap is different. It is entered when both draws turn negative, and it persists when the repeated option's habit weakening outweighs the other option's draw. Seeds 24 and 35 enter it; the others never do, or escape early when `blink` draws positive.
- So removing the clamp **changes the trap, not its cause**. It improves the aggregate because the tie rule was pinning most seeds; the sign inversion still catches the seeds whose early draws keep `blink` non-positive.
- Consistent with this, the same v2 code passes C2 on 141–160 (0.828) and fails on 21–40 (0.266). The pass is a property of which seeds were drawn, not of a fix.

## 5. Control arm vs kept arm

- **Control** receives no priors. `p ∈ [0, 1]`, so every draw is ≥ 0 and the habit term always penalises repetition as designed. Its wave share is steady (0.17, SD ≈ 0.03 across seeds). The inversion cannot happen in the control arm.
- **Kept** receives negative priors for both options, so both draws can go negative. Both mechanisms (tie at zero in pre-v2, habit sign inversion in v2) act only here.
- So the arms differ in *which selection branch they reach*, not in the learning rate. The reversal in pre-v2 (kept 0.676 vs control 0.173) and the persistence in v2 are both produced by priors pushing the draws below zero.

## 6. Experiment A: is the clamp branch reached?

The earlier open question (whether the clamp branch is reached in Experiment A, flagged as not instrumented in `diagnostic-141-160-investigation.md` §2) is now answered by instrumentation (pre-v2 snapshot, `experiment-ac.mjs --seeds=1-20 --only-a`):
- The lower-clamp branch fires **1045 times** out of 11,422 prior applications on seeds 1–20 (kept arm).
- Despite that, choices are identical to v2 on all 40 arm-rows (`diagnostic-141-160-investigation.md` §2). I did not count whether both draws reached zero in Experiment A; so I cannot yet say why the clamped option never changed a decision there. Presumably no choice in A had both options non-positive, but that is not measured.

Implication: Experiment A (STEP 0.1, weaker priors) does not reach the regime where v2 and pre-v2 differ. **Experiment A cannot show a v2-specific effect.** This is recorded in the confirmatory prereg draft (see its §0 addendum).

## 7. What this means for the owner's decision

1. Tie-fix v2 does not remove the repeated-choice failure. It converts the pre-v2 tie trap into a habit-sign trap that still reaches 2 of 20 seeds on 21–40. The v2 pass on 141–160 is a seed-block effect.
2. The v2 pre-registration's rationale about negative draws is incorrect (§3b). That should be corrected in the record; it is not a change to the algorithm.
3. A candidate fix would change how the habit term acts on negative draws (for example, apply the habit weight only to non-negative draws, or penalise repeats additively). **Not tested. Not proposed for application.** Any such change needs its own pre-registration on fresh seeds and owner approval.
4. A counterfactual run (habit term disabled for negative draws, C2 on existing seeds) would test §3b directly. **Not run**: it is a new experiment and needs your approval.

## 8. Limits

- Per-seed diagnostics use the harness logic re-implemented with logging (`scripts/diag-c2.mjs`). Its aggregate numbers match the committed harness exactly, but it is not the preregistered file.
- Escape probability, the starvation of `blink`, and seed 35's trace were not examined in detail.
- Statements about the sign inversion are checked on seed 24 by trace and on all 40 seeds by counts (`outputs/`). Exact per-choice traces exist only for seed 24.
