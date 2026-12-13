# Tie fix v2 — provenance and approval audit

Status: **audit only. v2 is not approved. Nothing is reverted. No algorithm, threshold or experiment was changed.**
Written 2026-12-13 against HEAD `913b3a0`. Uncommitted.

## 1. Authoritative commits

| Role | Commit | Note |
| --- | --- | --- |
| Pre-v2 baseline | `3037a0e^` = `6d4aa5d` | `bandit.js` has `Math.max(0, …)` lower clamp |
| v2 implementation state | `3037a0e` | `bandit.js` change applied (`min(1, p + prior)`, no lower clamp) |
| Result report + prereg commit | `913b3a0` | Commits `tie-fix-v2-result.md`, which says "not applied" (see §3) |
| Current HEAD | `913b3a0` | Branch `editorial-studio-theme` |

`bandit.js` in the working tree matches HEAD (no diff).

## 2. Three distinct states (kept separate)

- **Candidate v2**: specified in `tie-fix-v2-prereg.md` (only the lower clamp removed, habit term kept). Pre-registered before running.
- **Implemented v2**: the code at `3037a0e` matches the candidate spec (verified by `git show 3037a0e -- scripts/root/js/bot/bandit.js`: one `max(0,…)` removed, habit multiply unchanged).
- **Approved v2**: **no**. Pre-registration requires owner approval. No approval is recorded anywhere in the repo.

## 3. Provenance discrepancy

- `tie-fix-v2-result.md` (committed in `913b3a0`) states: "Not applied. `bandit.js` is unchanged."
- `3037a0e` (one second earlier, 23:45:33 vs 23:45:34 +0530, 2026-12-12) **does** change `bandit.js`.
- `913b3a0`'s commit message says "v2 passes all five … and is applied in bandit.js".
- The result report's "Not applied" line is therefore wrong about the repo state. It is **preserved unchanged**; the correction is appended to that file.

## 4. Test results, with provenance

| Check | Result | Code state | Evidence status |
| --- | --- | --- | --- |
| Bot suite, 3037a0e tree (committed only) | 131 / 131 pass | `git archive 3037a0e` snapshot, run 2026-12-13 | Re-run today, reproduced |
| Bot suite, 3037a0e^ tree (pre-v2) | 131 / 131 pass | `git archive 3037a0e^` snapshot, run 2026-12-13 | Re-run today, reproduced |
| Bot suite, HEAD working tree | 133 / 133 pass | HEAD + untracked `bot-m2-labels-acceptance.test.mjs` | Re-run today; the +2 tests are **untracked**, so 133 is not a committed-state count |
| "128 / 3" bot-suite failure (v2) | Instrumentation error | scratchpad copy with `global.__ties` counters | Disclosed in result file; reproduced as artifact |
| v2 primary 0.837, refutation, Exp A | from scratchpad copies | scratchpad copies | **Not reproducible now** (see §5) |
| Exp A pre-v2 and v2 | both gap 0.116, t 5.84 | pre-v2 and patched | **Identical figures; unexplained, needs a check** |

## 5. Reproducibility gaps for v2 primary and refutation

- Scratchpad directory `C:\Users\lenovo\AppData\Local\Temp\claude\s\409396244570\scratchpad` is **empty**. The v2 patched copies and counters are lost.
- The committed harness `scripts/tests/experiment-c2.mjs` hard-codes seeds `21–40`. v2 primary used `61–80`. Re-running needs that seed range changed in a copy, which is a new run and was not done here.
- The v2 refutation and Exp A runs also used scratchpad copies. Exp A is in the committed `experiment-ac.mjs` (seeds 1–20) but the v2 figures were not recorded from a committed harness run.
- The identical Exp A numbers under v1, v2 and pre-v2 need explaining: either the clamp change does not affect seeds 1–20 at STEP 0.1, or the copies were not what they claim. A committed run on `3037a0e` vs `3037a0e^` would settle it.

## 6. Experiment-by-experiment baseline mapping

- Exp A, Exp C (`exp-ac-result.md`), Exp C2 (`exp-c2-result.md`), M4 and M7 comparisons: pre-v2 baseline `3037a0e^`. These were run before `3037a0e` existed.
- Exp C follow-up (`exp-c-followup-result.md`, 0.632 on seeds 1–20): run on "the code as it stood at the M4 check", which is after Option A (`3b1506f`) and before or at `3037a0e`. The commit the run used is not recorded. **Unverified which side of `3037a0e` it sits on.**
- `m4-acceptance.md` cites 133/133 and "current code (after 3b1506f and 3037a0e)". The 133 includes an untracked test file.
- Exp B coarse-key held-out (`exp-b-coarse-heldout-result.md`): see §7.

## 7. exp-b-coarse — status: UNVERIFIED

- Result: gap 0.056, n=20, seeds 121–140, PASS against threshold 0.05 (margin 0.006).
- Both the result and the harness (`scripts/tests/experiment-b-heldout-coarse.mjs`) are **untracked**.
- Its prereg says the code is "HEAD 913b3a0 plus tie fix v2 (3037a0e)", which matches the current bandit.js. The run timestamp is not recorded; the result file was last modified 2026-12-13 17:58.
- Baseline: none established. Do not combine with pre-v2 results.
- It is **not** a committed result and is not part of the pre-v2 comparison set.

## 8. Recommended reproducible procedure for future runs

1. Record `git rev-parse HEAD` and `git status --short` in the report before running.
2. Run harnesses from a `git archive <commit>` snapshot (e.g. in scratchpad), never from edited copies of `bandit.js`.
3. Commit the harness and its output before writing the result file.
4. Write the result file with the commit hash and run date; do not edit the table after the run.
5. Owner decision recorded as a separate, dated line in the report, not inferred.

## 9. Evidence needed for the owner decision on v2

1. A committed run of `experiment-c2.mjs` (parameterised seed range) on `3037a0e^` and `3037a0e`, seeds 61–80, with output saved.
2. Committed `experiment-ac.mjs` run on both commits, to explain the identical Exp A figures.
3. Commit the untracked bot test file and the B-coarse harness/result, or state they are not part of the record.
4. Confirm the commit the Exp C follow-up run used.
5. An explicit owner statement: approve, reject, or defer v2. None is on record.

## Owner decision

**Pending.** v2 is implemented in `3037a0e`, not approved, not reverted.

## Owner decision (2026-12-13)

Recorded at the owner's direction, dated as a separate line (section 8, rule 5).

- **v2 is NOT APPROVED for adoption.** It stays as an implemented candidate with approval pending. It is not reverted.
- The owner accepts the correction sections added on 2026-12-13 as provenance documentation, subject to verification against Git history and experiment records. Verification was done in `evidence-inventory-2026-12-13.md`.
- Authoritative code states: pre-v2 baseline `3037a0e^` = `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d`; implemented v2 `3037a0e` = `3037a0e7c7617685cbd47a5c9f046c418d4786b5`. **Neither is described as owner-approved.**
- Any result on v2 is conditional. If v2 is rejected, Exp C follow-up and Exp B coarse-key held-out must be re-run on the pre-v2 baseline before citation.
- No new experiment has been run. The next experiment protocol is `reproducibility-protocol-next-experiment.md` and awaits owner approval before execution.

Original text above this line is unchanged.
