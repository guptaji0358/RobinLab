# Reproducibility protocol for the next pre-registered experiment

Status: **APPROVED by the owner (2026-12-13), protocol only. Not executed.** No experiment has been run under this protocol.

Approval record (2026-12-13): the owner approved the protocol. Seed block 141–160 was checked the same day: no seed use in `new-feature/reports` or `scripts/tests` (the grep hits were line numbers and activity counts). The baseline/candidate pair, the seed-argument commit rule and the first experiment (committed-state reproduction of C2 and A on both commits) are as written in section 8. Execution still needs the separate harness commit (protocol step (a)) and a run instruction from the owner.
Written 2026-12-13 against HEAD `913b3a0` (branch `editorial-studio-theme`). Uncommitted.

Owner decision on tie fix v2 (recorded 2026-12-13): **not approved**. v2 is an implemented candidate, approval pending, not reverted. See `v2-provenance-audit.md`, section "Owner decision (2026-12-13)".

Nothing in this protocol is a retrospective reconstruction presented as an original pre-registered experiment. Any run of the v2 harness from the missing scratchpad state would be labelled a *reconstruction* and reported separately.

---

## 1. Commit identities (exact SHAs)

| Role | Full SHA | Short | Status |
| --- | --- | --- | --- |
| Pre-v2 baseline | `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` | `6d4aa5d` (= `3037a0e^`) | Committed baseline. `bandit.js` has `Math.max(0, …)` lower clamp. |
| Implemented v2 candidate | `3037a0e7c7617685cbd47a5c9f046c418d4786b5` | `3037a0e` | **Implemented, NOT owner-approved.** Only `scripts/root/js/bot/bandit.js` differs from baseline (one clamp removed). |
| Harness and report commit | `913b3a0` | `913b3a0` | Committed harnesses and pre-registrations. `experiment-ac.mjs` byte-identical to its version here. |

Rule: a result is cited against the **baseline** only if its code state is `6d4aa5d`. A result on `3037a0e` is labelled **v2 (conditional)**. Neither is described as owner-approved.

## 2. Harness and dependency versions

- Runtime: Node.js. **Version used by earlier runs is not recorded (missing).** The run must record `node --version` in the result file.
- Dependencies: harnesses are headless and seeded, loading `scripts/root/js/bot/*.js` through `vm`. **Before the prereg is locked, verify by reading the harness imports that no npm package is required.** If none is, state that.
- Harness files are frozen by hash. Record `git hash-object` of the harness file in the result.
- The harness used for the baseline and candidate must be **the same file bytes** (`git archive` of one commit, copied into both trees).

## 3. Dataset and split identity

No external dataset. The data are seeded synthetic simulations (`rngFrom(seed)`).

Seed ranges already consumed (must not be reused for a new pre-registered test):

| Seeds | Used by | Status |
| --- | --- | --- |
| 1–20 | Exp A, Exp C (`exp-ac-result.md`); sanity re-run | Used (development / committed) |
| 21–40 | Exp C2 committed harness (`exp-c2-result.md`) | Used |
| 41–60 | Exp C follow-up primary (`exp-c-followup-result.md`) | Used |
| 61–80 | Tie fix v2 primary and refutation (`tie-fix-v2-result.md`) | Used on v2 only; scratchpad lost |
| 101–120 | M7 Option A held-out (`m7-option-a-result.md`) | Used |
| 121–140 | Exp B coarse-key held-out (`exp-b-coarse-heldout-result.md`) | Used; untracked |

Proposed split for the next experiment: **seeds 141–160**. Before locking the prereg, run `grep -rn "14[1-9]\|15[0-9]\|160" new-feature/reports scripts/tests` and confirm no prior use. If any use is found, pick the next unused block and record it.

## 4. Experiment configuration and thresholds

Copy these from the existing prereg for the chosen experiment. **Do not change them.**

- Step size: STEP 0.1 (default) or STEP 0.3 (C2 setting), as the prereg specifies.
- `MAX_PRIOR` = 0.2 (as in `exp-c-followup`, `exp-b-coarse-heldout`).
- Measured choices: 50 per seed, after 100 learning activities (C arm) or 300 activities (B, A).
- Seeds: 20 per arm.
- Thresholds (from existing preregs):
  - Exp A: gap ≥ 0.10 and paired t > 2.093 (df 19).
  - Exp C: repeat reduction ≥ 0.80.
  - Exp C refutation: kept wave share ≥ control − 0.10.
  - Exp B transfer: gap ≥ 0.05.
  - Bot suite: all tests pass on a clean `git archive` snapshot.

## 5. Expected outputs and acceptance criteria

For each arm the result file must contain:

- Raw counts (for example `wave picks (of 1000)`), the share, and the summary statistic.
- Per-seed values in a committed CSV or JSON, so the paired statistic can be recomputed.
- The pass/fail line for each pre-registered test, stated before the run.

Acceptance: the experiment **passes** only if every pre-registered threshold is met on the pre-registered seeds, on the pre-registered code states. A partial pass is reported as a partial pass.

## 6. Reproduction procedure

Run from the repo root in PowerShell. Use the scratchpad for snapshots.

```powershell
# 1. Record state before anything else
git rev-parse HEAD
git status --short > out/repro/status-before.txt

# 2. Snapshot each code state (never edit a bandit.js copy)
git archive 6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d scripts | tar -x -C <scratch>/base
git archive 3037a0e7c7617685cbd47a5c9f046c418d4786b5 scripts | tar -x -C <scratch>/cand

# 3. Copy the frozen harness bytes from the committed harness commit into both trees
git show 913b3a0:scripts/tests/<harness>.mjs > <scratch>/base/scripts/tests/<harness>.mjs
git show 913b3a0:scripts/tests/<harness>.mjs > <scratch>/cand/scripts/tests/<harness>.mjs

# 4. Run from each snapshot, saving output
node scripts/tests/<harness>.mjs > out/repro/<label>-base.txt
node scripts/tests/<harness>.mjs > out/repro/<label>-cand.txt

# 5. Bot suite on each clean snapshot
node --test scripts/tests/bot-*.test.mjs
```

If a seed range must be passed as an argument (for example `experiment-c2.mjs`, which hard-codes 21–40), that change is made **in a separate, reviewed commit before the prereg is locked**. It changes only the seed input, not the algorithm, thresholds or logic. Show the diff in the prereg.

Hash every output file (`Get-FileHash`) and record the hashes in the result.

## 7. Failure handling and reporting

- A failed threshold is **reported as a fail**. No threshold, seed, constant or code is changed after seeing results.
- A harness error is disclosed in the result, with the error text. Instrumentation must live in a separate copy, and its numbers may not be used as the reported result. (Precedent: the `128/3` bot-suite failure in `tie-fix-v2-result.md` was an instrumentation artifact, found only on diagnosis.)
- Missing inputs (scratchpad, undocumented run) are stated as missing. They are not filled in from memory.
- Result file order: (a) commit harness and prereg, (b) run, (c) commit raw output, (d) write result file with commit hash, run date, Node version, seed list, and output hashes. Do not edit the table after the run.
- Any result that depends on `3037a0e` is labelled **v2 (conditional on owner decision)**.
- Untracked files are not cited as committed evidence.

## 8. Decision required before execution

1. **Owner approval of this protocol**, including the seed block (proposed 141–160).
2. **Which code states to compare**: the protocol assumes `6d4aa5d` (baseline) against `3037a0e` (v2, pending). Confirm this pair, or name a different candidate.
3. **Whether the seed-range argument change** to `experiment-c2.mjs` is allowed as a separate commit before the prereg is locked.
4. **Which experiment** this protocol is first applied to. Proposed: the committed-state reproduction of Exp C2 and Exp A on both commits (audit §9, items 1–2), which settles the v2 evidence question without changing any threshold.

No run starts until these four are answered.
