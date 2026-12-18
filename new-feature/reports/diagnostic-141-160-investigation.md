# Diagnostic investigation: seeds 141–160 (EXPLORATORY, not confirmatory)

Date: 2026-12-13. Read-only investigation of already-run diagnostics. No algorithm, threshold or acceptance criterion changed. Nothing committed. Preserved outputs and hashes: `diagnostics-141-160/` (see its `SHA256SUMS.txt`).

## 0. Status and protocol breach (disclosed)

- Experiment A was run on seeds 141–160 on both code states (`6d4aa5d` pre-v2, `3037a0e` v2) **before** any amendment was committed or locked. `exp-a-amendment-141-160-prereg.md` has never been committed (untracked). Its "lock" therefore did not happen before the runs. This is a protocol breach.
- Seeds 141–160 were also the block of an owner-reported C2 run (repeat rate 0.517 → 0.030). That run is not in a committed result file. The numbers below reproduce it from committed code.
- **Label: all 141–160 results in this report and in `diagnostics-141-160/` are EXPLORATORY diagnostics.** They are not preregistered, not confirmatory, and must not be cited as held-out evidence. The original Experiment A preregistration (`exp-ac-prereg.md`, seeds 1–20) and its result (`exp-ac-result.md`) are unchanged.

## 1. Experiment A, seeds 141–160: result on the pre-registered rule (diagnostic only)

Both code states give the same bytes of output (`A-141-160-base.json` and `A-141-160-cand.json` are byte-identical, SHA-256 `1cdb7986…`), and the output matches the file already in `out/repro/`.

| Measure | Seeds 141–160 | Seeds 1–20 (original, for comparison) |
|---|---|---|
| Kept mean, last 50 | 0.420 | 0.472 |
| Cleared mean, last 50 | 0.376 | 0.356 |
| Paired gap (mean of per-seed diff) | **0.044** | 0.116 |
| SD of per-seed diff | 0.085 | 0.089 |
| 95% CI for gap (df 19, 2.093) | [0.004, 0.084] | [0.074, 0.158] |
| Paired t (df 19) | 2.315 | 5.837 |
| Seeds with diff > 0 / = 0 / < 0 | 13 / 4 / 3 | — |
| Pre-registered rule (gap ≥ 0.10 and \|t\| > 2.093) | **FAIL** on gap; t passes | PASS |

Per-seed values (identical on both code states):

| Seed | Kept last-50 | Cleared last-50 | Diff (kept − cleared) |
|---|---|---|---|
| 141 | 0.28 | 0.20 | +0.08 |
| 142 | 0.28 | 0.16 | +0.12 |
| 143 | 0.52 | 0.52 | 0.00 |
| 144 | 0.44 | 0.44 | 0.00 |
| 145 | 0.44 | 0.36 | +0.08 |
| 146 | 0.36 | 0.28 | +0.08 |
| 147 | 0.32 | 0.24 | +0.08 |
| 148 | 0.44 | 0.64 | -0.20 |
| 149 | 0.36 | 0.28 | +0.08 |
| 150 | 0.24 | 0.16 | +0.08 |
| 151 | 0.52 | 0.48 | +0.04 |
| 152 | 0.72 | 0.56 | +0.16 |
| 153 | 0.32 | 0.36 | -0.04 |
| 154 | 0.36 | 0.44 | -0.08 |
| 155 | 0.56 | 0.48 | +0.08 |
| 156 | 0.40 | 0.24 | +0.16 |
| 157 | 0.40 | 0.40 | 0.00 |
| 158 | 0.44 | 0.40 | +0.04 |
| 159 | 0.48 | 0.48 | 0.00 |
| 160 | 0.52 | 0.40 | +0.12 |

| Seed | Pre-v2 kept (of 50) | Control (of 50) | v2 kept (of 50) | Seed | Pre-v2 kept (of 50) | Control (of 50) | v2 kept (of 50) |
|---|---|---|---|---|---|---|---|
| 21 | 5 | 7 | 1 | 141 | 21 | 12 | 1 |
| 22 | 4 | 8 | 3 | 142 | 3 | 6 | 1 |
| 23 | 2 | 6 | 0 | 143 | 39 | 10 | 0 |
| 24 | 50 | 9 | 50 | 144 | 48 | 8 | 1 |
| 25 | 26 | 8 | 3 | 145 | 31 | 10 | 2 |
| 26 | 21 | 10 | 2 | 146 | 5 | 10 | 1 |
| 27 | 30 | 9 | 2 | 147 | 31 | 10 | 3 |
| 28 | 49 | 8 | 0 | 148 | 18 | 9 | 2 |
| 29 | 19 | 9 | 1 | 149 | 48 | 9 | 1 |
| 30 | 43 | 8 | 1 | 150 | 5 | 6 | 0 |
| 31 | 25 | 9 | 1 | 151 | 21 | 8 | 2 |
| 32 | 42 | 11 | 5 | 152 | 32 | 8 | 2 |
| 33 | 37 | 10 | 4 | 153 | 21 | 10 | 1 |
| 34 | 49 | 7 | 0 | 154 | 9 | 7 | 0 |
| 35 | 46 | 8 | 47 | 155 | 48 | 8 | 2 |
| 36 | 44 | 10 | 3 | 156 | 45 | 7 | 0 |
| 37 | 45 | 9 | 2 | 157 | 17 | 9 | 3 |
| 38 | 46 | 10 | 0 | 158 | 35 | 9 | 3 |
| 39 | 49 | 6 | 1 | 159 | 14 | 10 | 2 |
| 40 | 44 | 11 | 1 | 160 | 26 | 8 | 3 |

Note: the per-seed unit is the seed, not the choice. Each seed contributes one paired difference, so the test treats 20 seeds as the independent units. Choices within a seed are not independent observations and are not counted as such.

## 2. Identical aggregates vs identical behaviour (per-seed and per-choice)

Aggregates alone were not treated as proof. Pick sequences were dumped (diagnostic copy of the harness, `scratch-outputs/picks-*.json`) for all 40 arm-rows per block (20 seeds × kept/cleared, 300 choices each):

| Block | Arm-rows | Rows identical choice-by-choice | Choices differing |
|---|---|---|---|
| 141–160 | 40 | 40 | **0 of 12,000** |
| 1–20 | 40 | 40 | **0 of 12,000** |

- Per-seed wave counts are equal for every seed and arm on both code states.
- The removed lower clamp (`Math.max(0, …)` in `bandit.js`) therefore changed **no decision** in Experiment A, on either block.
- Whether the clamp branch is reached in Experiment A was **not instrumented**. The claim here is only that no observable choice changed. Identical aggregates do correspond to identical per-choice behaviour in this experiment.

## 3. Harness and default-seed check (both clean snapshots)

- Snapshots: `git archive 6d4aa5d scripts` and `git archive 3037a0e scripts`, extracted to scratchpad. The working-tree `scripts/tests/experiment-ac.mjs` (SHA-256 `e74dc66a…`, the seed-parameter change, uncommitted) copied into both.
- Default run (no arguments), pre-v2: A gap 0.116, t 5.837, PASS. C repeat reduction 0.567 (74 vs 171), FAIL.
- Default run, v2: A gap 0.116, t 5.837, PASS. C repeat reduction 0.632 (63 vs 171), FAIL.
- Matches `exp-ac-result.md` and its provenance correction. The default check passes, so the harness change does not alter default-seed behaviour.
- The harness change is still **uncommitted** (see section 6).

## 4. C2 seed-block investigation (seeds 21–40 vs 141–160)

Committed harness `experiment-c2.mjs` at `a5a9a2c` (SHA-256 `58f3bd29…`), copied into both snapshots. Reproduced:

| Block, code state | Kept wave share | Control wave share | Repeat reduction | Pass (≥ 0.80) |
|---|---|---|---|---|
| 21–40, pre-v2 `6d4aa5d` | 0.676 | 0.173 | −2.908 | FAIL |
| 21–40, v2 `3037a0e` | 0.127 | 0.173 | 0.266 | FAIL |
| 141–160, pre-v2 `6d4aa5d` | 0.517 | 0.174 | −1.971 | FAIL |
| 141–160, v2 `3037a0e` | 0.030 | 0.174 | **0.828** | PASS |

The owner's "0.517 → 0.030" is the pre-v2 kept share and the v2 kept share on seeds 141–160. The pre-v2 file `out/repro/c2-base-141-160.json` shows 0.517 and matches byte-for-byte.

Per-seed (of 50 measured choices each; control is identical across code states because the control arm does not use priors):

Columns: "Pre-v2 kept" and "v2 kept" are the wave picks in the kept arm; "Control" is the wave picks in the no-prior arm.

What the per-seed numbers show:

1. **The variation is in the kept arm, not the control.** Control wave counts are tight (SD of the share ≈ 0.03 on both blocks). The kept arm is almost bimodal across seeds: pre-v2 seeds sit either near 40–50 wave picks (stuck) or 0–10 (escaped). SD of the kept share is ≈ 0.30.
2. **The pre-v2 lock-in is consistent with the lower clamp.** `exp-c2-result.md` records (on an instrumented copy, base state not stated, see its open item I-6) that every zero-draw tie went to `wave` (1670/1670). That is a mechanism the clamp can create. This is the strongest explanation available from the files, but I did not re-verify it here.
3. **The clamp removal does not remove seed dependence.** Under v2 on seeds 21–40 the kept arm is still stuck at 50/50 for seed 24, with several other seeds at 3–5. On seeds 141–160 under v2 every seed is 0–3. So the v2 effect is itself seed-dependent. The reason seed 24 stays stuck under v2 is **not identified**.
4. **Result on the same harness, same code states, two blocks:** v2 passes on 141–160 (repeat reduction 0.828 ≥ 0.80) and fails on 21–40 (0.266). This is not a reproducible improvement across blocks, and it is the key finding for the owner's question.

No threshold, algorithm or seed was changed to produce these numbers.

## 5. Seed-block status

Seeds already used (from the reports and harnesses, grepped on 2026-12-13): 1–20, 21–40, 41–60, 61–80, 101–120, 121–140, and now 141–160 (diagnostic only). Searched for 81–100 and 161–180 in reports and harnesses: no use recorded. Proposed next block: **161–180** (see `exp-a-confirmatory-161-180-prereg.md`, draft).

## 6. What is and is not done

| Item | Status |
|---|---|
| Preserve diagnostic outputs | Done: copies and SHA-256 in `diagnostics-141-160/`. Originals in `out/repro/` unchanged (git-ignored, so the copies are the committed record). |
| Mark 141–160 exploratory, record breach | Done in this file and in the amendment header. |
| Per-seed comparison, pick level | Done (sections 1–2). |
| Default-seed check on both snapshots | Done (section 3). |
| Harness-only commit | **Not done.** The project has no LIAS manifest at `.claude/lias/automation/manifests/` (directory missing). The global git rule says to ask before using plain git. Awaiting your decision on how to commit. |
| Amendment finalised with harness SHA | **Not done**; depends on the harness commit. |
| New confirmatory preregistration (Exp A, seeds 161–180) | Drafted, **not locked**. See `exp-a-confirmatory-161-180-prereg.md`. |
| Confirmatory run | **Not started**. Waits for the prereg lock. |
| Tie fix v2 | Not approved, not deployed, not touched. |
| C2 v2 numbers 0.266 (21–40) | New, reproduced here; **not** in any prior report. |

## Addendum (later on 2026-12-13): corrections to the table above

- **Harness commit is done:** `395824e`, SHA-256 `e74dc66a…`, verified. The "harness-only commit not done" and "amendment not finalised" rows are superseded; the amendment now records the commit.
- **§0 "never committed" is stale:** `exp-a-amendment-141-160-prereg.md` was first committed in `03b9a9c`, after the runs. The breach statement stands.
- **§2 open question answered:** the lower-clamp branch is reached in Experiment A (1045 times, seeds 1–20, pre-v2 instrumented copy), with no decision change.
- **Mechanism of the C2 patterns** is in `c2-seed-sensitivity-2026-12-13.md`. It shows that the v2 rationale in `tie-fix-v2-prereg.md` about negative draws is incorrect: under v2 the habit term favours repeated options when draws are negative.
