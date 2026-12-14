> **EXPLORATORY — NOT CONFIRMATORY (updated 2026-12-13).** The Experiment A runs on seeds 141–160 were made before this amendment was committed or locked: a protocol breach, disclosed in `diagnostic-141-160-investigation.md`. Their results are exploratory diagnostics only. This amendment is kept as the record of that diagnostic. It does not authorise any further run on seeds 141–160. The confirmatory design is `exp-a-confirmatory-161-180-prereg.md` (draft, not locked). Harness commit **`395824e`** (`scripts/tests/experiment-ac.mjs`, "Let experiment-ac run any 20-seed block via --seeds"), SHA-256 `e74dc66ab10cf3250ba876a856e46c856666da8ebc3efdb896f0c4e0da343726`, verified 2026-12-13 against `git show 395824e:…`. The commit is recorded here, but it was made **after** the 141–160 runs, so it does not make them confirmatory.

**Provenance (2026-12-13):** the original Experiment A preregistration `exp-ac-prereg.md` (commit `913b3a0`) is unchanged. The diagnostic outputs and their SHA-256 hashes are in `diagnostics-141-160/SHA256SUMS.txt` (all 25 entries re-verified with `sha256sum -c` on 2026-12-13). A later C2 seed-sensitivity diagnostic is in `c2-seed-sensitivity-2026-12-13.md` (exploratory; hashes in `diagnostics-c2-seed-sensitivity/SHA256SUMS.txt`).

# Experiment A — preregistration amendment v1: seeds 141–160, both code states

Status: **DRAFT, not locked.** Lock = commit of this file, made before any run. Original preregistration
`exp-ac-prereg.md` (seeds 1–20) and its result `exp-ac-result.md` are unchanged.

Authorisation: owner instruction in chat (2026-12-13) to prepare this amendment and run Experiment A on
both code states after it is locked. The owner also said: do not approve tie-fix v2 automatically if
Experiment A passes; no algorithm, threshold, deployment or further experiment changes are authorised.

## 0. Seed-block disclosure (read first)

- Seeds 141–160 were **not** in the reserved list in `reproducibility-protocol-next-experiment.md` §3 when
  checked on 2026-12-13 (grep found no use in `new-feature/reports` or `scripts/tests`).
- The owner reports that Experiment C2 was run on seeds 141–160 under an owner-approved seed-block
  decision (repeat rate 0.517 → 0.030). **No committed file in this repository records that run.**
  It is listed here as an external, unverified report. The C2 harness supports `--seeds=141-160`
  (commit `a5a9a2c`), so it can be re-run from committed code; this has not been done yet.
- Consequence: seeds 141–160 are **not fresh held-out seeds for Experiment A**. Any Experiment A result
  on this block is evidence of **repeatability on a previously touched block**, not confirmatory
  held-out evidence. It is labelled as such in the result.

## 1. Hypothesis and expected effect

- H1 (unchanged from original A): lesson priors (Option A, `option_net`) raise the mean outcome of the last
  50 choices relative to cleared memory, in context C (top/short/return), with wave engaging 0.8 and blink 0.2.
- Expected effect: kept − cleared gap of at least 0.10 on the last 50 choices of 300 activities (original
  threshold; the original preregistration expects this effect, and seed 1–20 gave 0.116).
- H2 (new, descriptive): the two code states give the same per-seed choice sequences, so the gap is identical.
  This was measured on seeds 1–20 (`provenance-investigation-2026-12-13.md` §4) and is tested again here.

## 2. Code states (exact commits)

| Role | Full SHA | Notes |
| --- | --- | --- |
| Pre-v2 | `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` | `bandit.js` keeps `Math.max(0, …)` lower clamp |
| V2 (conditional, owner decision pending) | `3037a0e7c7617685cbd47a5c9f046c418d4786b5` | only `scripts/root/js/bot/bandit.js` differs (clamp removed) |

Each code state is extracted with `git archive <sha> scripts` into a fresh empty scratchpad directory.
Results on `3037a0e` are labelled **v2 (conditional on owner decision)**.

## 3. Harness

- File: `scripts/tests/experiment-ac.mjs`, changed **only** in a separate harness commit (seed-range
  parameter `--seeds=LO-HI`, `--only-a` to skip Experiment C, `perSeed` output when `--seeds` is given).
  The algorithm, thresholds and statistics are unchanged.
- Harness commit: **to be recorded here after commit** (placeholder `<HARNESS_SHA>`).
- The same harness bytes are copied into both snapshots (`git show <HARNESS_SHA>:scripts/tests/experiment-ac.mjs`).
- Before the run, the default invocation (no arguments) must reproduce the committed seeds 1–20 numbers:
  A gap 0.116, t 5.84 on both code states; and the Experiment C numbers recorded in `exp-ac-result.md` and
  its provenance correction (pre-v2 0.567; v2 0.632). If this check fails, the run does not start.
- Runtime: Node v26.15.0 on the run machine (recorded in the result).
- Dependencies: none beyond Node built-ins and the repo's own `scripts/root/js/bot/*.js` modules.

## 4. Configuration

- Seeds: **141–160** (20 seeds), passed as `--seeds=141-160 --only-a`.
- Per seed, per code state: 300 activities for the kept arm (lesson priors via `RT.priorsFor`) and 300 for
  the cleared arm (no priors). Context C = top/short/return. Options wave, blink (list order unchanged).
- Environment: wave engages 0.8, blink 0.2. Learner and environment RNGs as in the harness
  (`seed*31+7`, `seed*97+3`).
- Metric: mean outcome (±1) over choices 251–300 (the last 50).

## 5. Statistics and uncertainty

- Per seed: `diff_s = kept_s − cleared_s` (paired).
- Gap = mean of `diff_s` over 20 seeds. Paired t = mean(diff) / (sd(diff)/√20), df = 19.
- 95% CI for the gap: mean ± 2.093 × sd(diff)/√20 (two-sided, df 19).
- Comparison across code states: per-seed difference between `6d4aa5d` and `3037a0e` in kept and cleared
  last-50 means, reported with its own mean and CI. Also counted: seeds where any choice differs.

## 6. Pass / fail (fixed before the run)

For **each** code state separately, Experiment A **PASSES** only if all three hold:

1. Gap ≥ 0.10 (mean of paired differences).
2. |paired t| > 2.093 (df 19, two-sided p < 0.05).
3. Per-seed data are complete (20 seeds, no NaN, no harness error).

Otherwise it **FAILS**, and that is reported as a failure.

Cross-state comparison (descriptive, no pass threshold): the two states are called **identical** if every
choice matches on all 20 seeds, and otherwise **different**, with the number of seeds and choices that differ.

Owner rule: a pass of Experiment A does **not** approve tie-fix v2 (owner's instruction, 2026-12-13).

## 7. Reproducibility evidence to be recorded

- Commit hashes of the amendment, the harness commit, and both code states.
- Node version; SHA-256 of each output file (`Get-FileHash`); SHA-256 of the harness file.
- Per-seed results saved as JSON and committed with the result.
- The default-seed reproduction check output (section 3).

## 8. Failure handling

- Any unexpected condition (harness error, mismatch in the default check, missing snapshot file, non-finite value)
  stops the run and is reported. The protocol is not changed to fit the outcome.
- Thresholds, seeds and code states are not changed after seeing results.
