# Evidence inventory and verified report status

Written 2026-12-13 against HEAD `913b3a0`. Verification only. No experiment run, no threshold, algorithm, result or acceptance criterion changed. Uncommitted.

Companion files: `provenance-investigation-2026-12-13.md`, `v2-provenance-audit.md`, `reproducibility-protocol-next-experiment.md`.

## 1. Verified in this pass (by command, not by reading the text)

| Check | Result |
| --- | --- |
| `3037a0e^` = `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` | Confirmed |
| `3037a0e` = `3037a0e7c7617685cbd47a5c9f046c418d4786b5` | Confirmed |
| `git diff 3037a0e^ 3037a0e -- scripts/root/js/bot` | Only `bandit.js`: lower clamp `Math.max(0, …)` removed on the prior line (plus comment). |
| `git diff --stat 3037a0e 913b3a0 -- scripts/root/js/bot` | Empty. No bot change after `3037a0e`. |
| `experiment-ac.mjs` vs `913b3a0` | Identical. |
| Committed suite, `git archive 913b3a0 scripts`, `node --test tests/bot-*.test.mjs` | **131 tests, 131 pass, 0 fail.** |
| Seeds in harnesses | C2 `21–40` (hard-coded); A/C `1–20`; C follow-up `41–60`; B coarse held-out `121–140`. Matches the reports. |
| Scratchpad `…\scratchpad` | Empty. Confirms v2 scratchpad copies are gone. |
| `tie-fix-v2-prereg.md`, `exp-c2-prereg.md`, `exp-ac-prereg.md`, `m7-option-a-result.md` | Tracked. |
| `exp-b-coarse-heldout-prereg.md`, `exp-c-followup-prereg.md`, `exp-b-coarse-heldout-result.md`, `exp-c-followup-result.md`, `experiment-b-heldout-coarse.mjs`, `experiment-c-followup.mjs`, `bot-m2-labels-acceptance.test.mjs` | Untracked. |

## 2. Report status

| Report | Status | Correction present? | Notes |
| --- | --- | --- | --- |
| `m4-acceptance.md` | Open. Decision on M4 done/open still needed by owner. | Yes (appended) | Correction covers the 131 vs 133 count and the v2 dependency. See inconsistency I-1 and I-2. |
| `exp-c2-result.md` | Primary FAIL (repeat reduction −2.908). Refutation PASS. Both on pre-v2 `6d4aa5d`. | Provenance note only | Primary and refutation reported as results on pre-v2. See I-5. |
| `exp-ac-result.md` (Exp A and C) | A PASS (0.116, t 5.84) on pre-v2. C FAIL (0.567) on pre-v2. | Yes (appended) | Original "unexplained" wording preserved; correction says explained. |
| `exp-c-followup-result.md` (C follow-up) | FAIL (0.624). Conditional on v2. | Yes (appended) | Sanity 0.632 is also v2. |
| `exp-b-coarse-heldout-result.md` | PASS by margin 0.006 (gap 0.056). **Conditional on v2. UNVERIFIED. Untracked.** | Yes (appended) | Must be re-run on pre-v2 if v2 is rejected. Stays uncommitted and labelled. |
| `tie-fix-v2-result.md` | Five-of-five pass on v2. **Not approved.** | Yes (appended) | "Not applied" line is wrong about the repo. Original kept. |
| `v2-provenance-audit.md` | Owner decision recorded (appended). | n/a | See section 4. |

## 3. Experiment-by-experiment

**Experiment A (repeated task).** Original on pre-v2 `6d4aa5d`: gap 0.116, t 5.84, PASS. Reproduced v2 figures are identical. Pick-level comparison (provenance §4): zero of 20 seeds differ in either arm. The identity is genuine. The original 0.567 belongs to C, not A.

**Experiment C (error recovery).** Pre-v2 `6d4aa5d`: 0.567 (74 vs 171), FAIL. V2 `3037a0e`: 0.632 (63 vs 171), FAIL. The harness is unchanged. Only the clamp differs. Both values are reproduced from committed code. Threshold 0.80 is not met in either state.

**Experiment B.** Exact key: gap 0.000, FAIL. Coarse key, "M4 check" run: gap 0.080. Seeds and run record not documented (see I-1). Coarse key held-out seeds 121–140 (v2): gap 0.056, PASS by 0.006. The B pass is conditional on v2, and the coarse key was chosen after the exact-key failure.

**Experiment C2.** Injected-failure primary, pre-v2: 0.676 vs 0.173 control, repeat reduction −2.908, FAIL. The tie-at-zero cause was verified on an instrumented copy (1670 of 1670 zero-draw ties to `wave`). Which `bandit.js` the instrumented copy was based on is not stated (see I-6).

**Tie fix v2.** Primary (seeds 61–80) 0.837 PASS, refutation PASS, Exp A PASS, bot suite 131/131 on clean snapshot PASS, zero-draw ties 0/3000 PASS. All five pass for v2. **Not owner-approved.** The primary and refutation numbers come from scratchpad copies that no longer exist.

## 4. Inconsistencies still present

| ID | Where | Problem | Action |
| --- | --- | --- | --- |
| I-1 | `m4-acceptance.md`, B-coarse row | Cites "PASS on current code (gap 0.080, sd 0.077, n = 20)". No result file gives this figure, its seeds, or its run date. The held-out run is 0.056 on 121–140. The 0.080 run is referenced only in `exp-b-coarse-heldout-prereg.md` ("passed at 0.080 in the M4 check") and is untraceable. | Not reconciled. Needs a recorded source or a note that it is untraceable. Do not cite 0.080 as evidence. |
| I-2 | `m4-acceptance.md`, B-coarse row | "on current code" is not labelled as v2 in the table itself. The correction block below it says so. | Already covered by the appended correction. Table text kept. |
| I-3 | `v2-provenance-audit.md` §6 | Says the C follow-up result is "0.632 on seeds 1–20". The follow-up result's primary is **0.624 on seeds 41–60**. 0.632 is its sanity check on 1–20. | Noted here. Original text kept. |
| I-4 | `m4-acceptance.md` "133/133" | The 133 includes untracked `bot-m2-labels-acceptance.test.mjs`. Committed count is 131 (verified). | Corrected by appended block. |
| I-5 | `exp-c2-result.md` | Primary and refutation are not labelled as v2 or pre-v2; only the tie-cause section and provenance note mention a baseline. The pre-v2 note covers the file as a whole. | Labelled here: the C2 result file is pre-v2 (`6d4aa5d`) per its provenance note. The v2 C2 primary (0.837) is in `tie-fix-v2-result.md`. |
| I-6 | `exp-c2-result.md`, "Verification of the tie cause" | The instrumented copy's base code state is not stated. | Unresolved. Owner or the author must state it. |
| I-7 | `tie-fix-v2-result.md` | "Not applied. `bandit.js` is unchanged" is false about the repo. Original kept; correction appended. | Corrected by appended block. |
| I-8 | `exp-c-followup-prereg.md` | Says 0.632 "on the code as it stood at the M4 acceptance check"; the commit is not recorded. | Covered by provenance §5–6. Unresolved commit identity. |
| I-9 | Untracked reports cited as evidence | `m4-acceptance.md`, `exp-b-coarse-heldout-result.md`, `exp-c-followup-result.md`, `m2-labels.md`, `m5-*`, `m6-*`, `m7-closure.md`, `ratings.md` are untracked. | Do not cite as committed evidence until committed. |

## 5. What evidence can be reproduced from the repository

| Evidence | Reproducible? | How |
| --- | --- | --- |
| Pre-v2 Exp A (0.116, t 5.84) | Yes | `git archive 6d4aa5d`, run committed `experiment-ac.mjs` |
| Pre-v2 Exp C (0.567) | Yes | same |
| v2 Exp C (0.632) | Yes | `git archive 3037a0e`, same harness |
| v2 Exp A (0.116) and pick-level identity | Yes | same |
| Bot suite 131/131 on both states | Yes | `git archive`, `node --test` |
| Pre-v2 C2 primary (0.676 vs 0.173) | Yes, if the C2 harness is run | Committed `experiment-c2.mjs` uses seeds 21–40, which match the report |
| Tie-cause verification (1670/1670 to `wave`) | Partly | Requires re-instrumenting a copy. The instrumentation itself is not in the repo. |
| v2 C2 primary (0.837, seeds 61–80) | **Not from committed code as is.** The harness hard-codes seeds 21–40. Reproduction requires a seed-range change in a copy, and the owner-approved route is a committed run. | Reconstruction only, labelled as such |
| v2 refutation (0.926) | Same as above | Reconstruction only |
| Exp C follow-up 0.624 (seeds 41–60) and B-coarse 0.056 (121–140) | Harnesses are untracked but present in the working tree. Reproducible by running the working-tree harness on v2 `3037a0e`. | Not yet run in this pass. Requires commit first, then run. |

## 6. What evidence is permanently unavailable

| Item | Why |
| --- | --- |
| The scratchpad copies used for v2 primary, refutation and Exp A runs (with instrumentation counters) | Scratchpad is empty. Not in git. |
| The instrumented `bandit.js` copies used for the tie-cause count | Same as above. The base state is also unrecorded (I-6). |
| Node.js version used for any earlier run | Not recorded in any report. |
| Run timestamps and exact commit for the C follow-up 0.632 sanity and the B-coarse 0.056 run | Not recorded (the B-coarse status note says so). Timestamps of the file are the only evidence. |
| The untraced B-coarse "gap 0.080" run (I-1) | No seeds, output or commit recorded. |
| Console output or logs of any run | Not saved. |

Recoverable in part: the v2 C2 primary could be re-run as a **new** experiment on seeds 61–80 from a committed harness. That run would be a new result, not the original.

## 7. Verified state of the owner decision

- v2: implemented at `3037a0e`, **not approved**, not reverted.
- Baseline for comparisons: `6d4aa5d`.
- The owner's acceptance of the correction sections as provenance documentation (subject to this verification) is recorded in `v2-provenance-audit.md`.
- M4 done/open: still the owner's decision.
- Exp B coarse-key result: stays uncommitted and labelled UNVERIFIED until its provenance and baseline requirements are resolved.

## 8. Update (later, 2026-12-13): C2 seed-sensitivity diagnostic and counterfactual preregistration

Status: documentation only. No experiment run, no algorithm or threshold change, nothing committed.

| Item | Location | Status |
| --- | --- | --- |
| Exploratory mechanism diagnostic (read-only) | `c2-seed-sensitivity-2026-12-13.md`; `diagnostics-c2-seed-sensitivity/` (SHA-256 in `SHA256SUMS.txt`) | Exploratory. Not confirmatory. Untracked. |
| Lower-clamp tie trap (pre-v2) | diagnostic §3a | Verified on instrumented copy for seed 24 (133 zero-draw ties, all to `wave`; trace present) and counted on seeds 21–40 (1670/1670, `exp-c2-result.md`). Base state of the instrumented copy still unrecorded (I-6). |
| Habit-term sign trap (v2) | diagnostic §3b | Verified by trace on seed 24 and by counts on 40 seeds. Mechanism, not yet tested by intervention. |
| Discrepancy in v2 rationale | `tie-fix-v2-rationale-discrepancy-2026-12-13.md` | Documented. `tie-fix-v2-prereg.md` preserved unchanged. |
| Counterfactual C2 (habit off for negative draws) | `exp-c2-counterfactual-habit-negative-prereg.md` | **DRAFT. Not locked. Not run.** Owner approval pending. Seeds 181–220 (unused in all existing reports). |
| Experiment A 161–180 | `exp-a-confirmatory-161-180-prereg.md` (§0 already states the limitation) | **Not locked. Not run. Not confirmatory evidence for v2.** Left unchanged. |
| Provenance anchors | pre-v2 `3037a0e^` = `6d4aa5d`; v2 `3037a0e`; harness `395824e` | Verified in §1 above; unchanged. |
| Repo state | `bandit.js` identical at `3037a0e` and HEAD `ae57a09` | Unchanged. |

Limits carried forward: escape probability and `blink` starvation were not measured (diagnostic §3c, §8). Experiment A's pick identity (§6 of the diagnostic) is measured on arm-rows; the cause (whether both draws reached zero in A) is still unmeasured.

## 9. Lock and owner approval: C2 counterfactual preregistration (2026-12-13)

Status: preregistration locked. **No experiment executed.** Nothing committed or pushed. `bandit.js` not modified.

| Item | Value |
| --- | --- |
| File | `new-feature/reports/exp-c2-counterfactual-habit-negative-prereg.md` |
| Owner approval | Granted 2026-12-13: D1–D4 accepted as written, D5 = approve lock, **not** execution |
| Lock state | LOCKED (preregistration only). NOT RUN. |
| Lock timestamp | 2026-12-13T13:48:49Z |
| Locked span | §2–§9 (SHA-256 `ef0f42ed7d7b374c374a2c97561251a471deec71b2d2b0c4a8690e62bb596112`) |
| Whole-file SHA-256 at lock | `2a17a35dd13800ebc9cf5d0ccb42e2a2430f2346a83e3a1f9c29e81e7db88190` (includes §11 and §12 as recorded) |
| Baseline (H1 comparator, S1 v2) | `3037a0e7c7617685cbd47a5c9f046c418d4786b5`; blob SHA-256 `78a5f9f2…af9a` |
| Reference arm (context only, S0 pre-v2) | `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` (this is the reference arm, not the H1 comparator; §7 "Baseline for comparisons" refers to the earlier pre-v2 work) |
| Candidate S2 | Not a commit. One-line change of §2.1; expected SHA-256 `409e714d…b342` (derived, not materialised) |
| Harness | `scripts/tests/experiment-c2.mjs` at `a5a9a2c`, SHA-256 `58f3bd29…8063` |
| Instrumentation | `diag-c2.mjs`, SHA-256 `65ec5a59…edac2` |
| Node | `v26.15.0` (exact match required) |
| Seed blocks | P1 181–200, P2 201–220, judged separately (`--seeds=` supported by the committed harness at `a5a9a2c`) |

Corrections to earlier text in this file, for the record:
- §5 above says the C2 harness "hard-codes seeds 21–40". That was true before `a5a9a2c`; the harness now accepts `--seeds=LO-HI` (default still 21–40). §5 is not edited.
- `bandit.js` on disk uses CRLF (`core.autocrlf=true`); the committed blob does not. Hashes above are of the committed blob bytes.

Limits: the lock fixes the design only. Diagnostic outputs `diag-v2-21-40.json` and `diag-v2-141-160.json` exist for check C-3; C-3 has not been run.
