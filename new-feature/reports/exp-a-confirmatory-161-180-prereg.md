# Experiment A — confirmatory preregistration v2 (review copy): seeds 161–180, pre-v2 vs v2

**Version 2 changes (2026-12-13), for owner review. Not locked.**
- Harness commit recorded: **`395824e`**, `scripts/tests/experiment-ac.mjs`, SHA-256 `e74dc66ab10cf3250ba876a856e46c856666da8ebc3efdb896f0c4e0da343726` (verified against `git show 395824e:…`). Replaces the `<HARNESS_SHA>` placeholder in §3. Default-seed check (§3) re-run on 2026-12-13: pre-v2 and v2 both reproduce A gap 0.116, t 5.837, PASS, and C repeat reduction 0.567 (pre-v2) and 0.632 (v2).
- Seed block 161–180 re-verified unused on 2026-12-13 (grep of `new-feature/reports` and `scripts/tests`; only this prereg mentions them).
- **§0 added:** what Experiment A can and cannot show (below).

## 0. What Experiment A can and cannot show (added in v2)

- On seeds 1–20 and 141–160, pre-v2 and v2 give **identical choices on every arm-row** (`diagnostic-141-160-investigation.md` §2). So any Experiment A result on either code state applies equally to the other.
- The lower clamp is reached in Experiment A: 1045 times on seeds 1–20 (kept arm, pre-v2 instrumented copy), out of 11,422 prior applications. The decision still did not change (`c2-seed-sensitivity-2026-12-13.md` §6).
- The v2-specific failure mode (negative draws under the habit term, `c2-seed-sensitivity-2026-12-13.md` §3b) needs priors that push both options below zero. Experiment A's STEP 0.1 priors do not reach that regime in the tested blocks.
- **Consequence:** Experiment A cannot show a v2-specific improvement. Its pass/fail tests whether the lesson-prior effect repeats on new seeds, not whether v2 is better. The "reproducibly better" reading in §6 can therefore not be met by a v2-over-pre-v2 difference, because that difference is expected to be exactly zero. This is a limitation of the test, not a result, and it is stated here before any run.

Status: **DRAFT v2 — NOT LOCKED. NOT EXECUTED.** Lock = a commit of this file, made only after the owner approves it, and after the harness commit (section 3). No run may start before the lock. Original preregistration `exp-ac-prereg.md` (seeds 1–20) and its result are unchanged. Diagnostic on seeds 141–160 is exploratory (`diagnostic-141-160-investigation.md`) and is not part of this test.

Owner instruction (2026-12-13): determine whether v2 produces a reproducible improvement across different random seeds; priority is the reproducibility question, not a pass. Tie fix v2 is **not approved** and is not deployed by this test.

## 1. Seed block

- Seeds **161–180** (20 seeds), passed as `--seeds=161-180 --only-a`.
- Verified on 2026-12-13 by searching `new-feature/reports` and `scripts/tests`: no use of 161–180 in any experiment, harness or diagnostic. Used blocks are listed in `reproducibility-protocol-next-experiment.md` §3 plus 141–160 (diagnostic only). Re-verify the grep immediately before locking; if anything has used 161–180, stop and pick the next unused 20-seed block, recording the change in a new version.

## 2. Code states (exact commits, clean `git archive` snapshots)

| Role | Full SHA | Notes |
| --- | --- | --- |
| Pre-v2 baseline | `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` | `bandit.js` keeps the `Math.max(0, …)` lower clamp |
| V2 candidate | `3037a0e7c7617685cbd47a5c9f046c418d4786b5` | only `scripts/root/js/bot/bandit.js` differs (clamp removed). **Not owner-approved.** Results labelled "v2 (conditional on owner decision)". |

Snapshot command: `git archive <sha> scripts | tar -x -C <scratch>/<label>`.

## 3. Harness

- File `scripts/tests/experiment-ac.mjs`. Its only change is the seed-range parameter (`--seeds=LO-HI`, `--only-a`), made in a **separate harness-only commit**: `395824e` (recorded in v2). Its SHA-256 is `e74dc66ab10cf3250ba876a856e46c856666da8ebc3efdb896f0c4e0da343726`; the committed file at `395824e` matches this hash (verified 2026-12-13).
- The same harness bytes go into both snapshots: `git show 395824e:scripts/tests/experiment-ac.mjs`.
- Dependencies: Node built-ins and the repo's `scripts/root/js/bot/*.js` only (no npm packages). Runtime: Node v26.15.0 on the run machine (record `node --version` in the result).

### Default-seed check (must pass before the run starts)

Run with no arguments on both snapshots. Expected values, reproduced on 2026-12-13 from the same bytes:

| Code state | A gap | A t | A pass | C repeat reduction |
| --- | --- | --- | --- | --- |
| Pre-v2 `6d4aa5d` | 0.116 | 5.837 | PASS | 0.567 (74 vs 171), FAIL |
| V2 `3037a0e` | 0.116 | 5.837 | PASS | 0.632 (63 vs 171), FAIL |

If any value differs, the run does not start (section 8).

## 4. Hypothesis and configuration (unchanged from original A)

- H1: lesson priors (Option A, `option_net`) raise the mean outcome of the last 50 of 300 activities relative to cleared memory, context C (top / short / return), wave engaging 0.8, blink 0.2.
- Per seed and code state: 300 activities with priors (`RT.priorsFor`) and 300 without. Learner RNG `seed*31+7`, environment RNG `seed*97+3`. Options `wave`, `blink` in that order.
- Metric per seed: mean outcome (±1) over choices 251–300.

## 5. Statistics (fixed before the run)

The unit of analysis is the **seed**. Choices within a seed are not independent; they are summarised per seed first.

1. Per seed: `kept_s`, `cleared_s`, `diff_s = kept_s − cleared_s` (paired).
2. Gap = mean of `diff_s` over 20 seeds. SD of `diff_s`. Paired t = mean / (SD/√20), df 19.
3. 95% CI for the gap: mean ± 2.093 × SD/√20.
4. Count of seeds with diff > 0, = 0, < 0.
5. **Cross-state (pre-v2 vs v2)**: per-seed difference between the two code states for kept and cleared means, with its mean and 95% CI. Pick-level comparison: count of choices that differ, per seed, using the diagnostic copy of the harness (dumping picks, same as in `diagnostics-141-160/scripts/`). Descriptive; no pass threshold.
6. The paired per-seed analysis is the primary analysis. No choice-level test is used for inference.

## 6. Pass / fail (original thresholds, unchanged)

For **each code state separately**, Experiment A **PASSES** only if all hold:

1. Gap ≥ 0.10.
2. |paired t| > 2.093 (df 19, two-sided p < 0.05).
3. Complete data: 20 seeds, no NaN, no harness error.

Otherwise it **FAILS** and is reported as a failure.

Owner rules:
- Passing Experiment A does **not** approve tie fix v2.
- Experiment A is the only test in this prereg. No other experiment is started under it.

Reproducibility reading (descriptive, decided before the run): v2 is called **reproducibly better** on this test only if v2 passes its own threshold AND the cross-state gap (kept − cleared improvement, v2 minus pre-v2) has a 95% CI excluding 0. Any other outcome is reported as it is.

## 7. Outputs to record

- Output JSON per code state, with the per-seed table, saved to a committed location (not `out/`, which is git-ignored).
- SHA-256 of each output file and of the harness file (`Get-FileHash`).
- Commit hashes: this prereg, harness commit, both code states, and the result commit.
- Result file: `exp-a-confirmatory-161-180-result.md`, written only after the run, with run date and Node version.

## 8. Failure handling

- Default-seed check mismatch, missing snapshot, harness error, or non-finite value: stop, disclose, do not change the protocol to fit.
- No change to seeds, thresholds, code states or statistics after seeing results.
- Instrumented copies are used only for the pick-level comparison and are never reported as the primary result.

## 9. Approval boundary

Not authorised by this draft: running the experiment, locking this file without owner approval, approving tie fix v2, deploying anything, or starting any other experiment.
