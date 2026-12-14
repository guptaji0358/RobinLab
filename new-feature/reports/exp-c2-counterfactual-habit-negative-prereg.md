# Experiment C2-CF — counterfactual: habit term disabled for negative draws (pre-registration)

Status: **LOCKED 2026-12-13T13:48:49Z (preregistration only, §11). NOT RUN.** Sections §2–§9 are frozen (SHA-256 in §11). Execution requires a separate owner authorisation.

Isolated from the historical experiments: it does not change `exp-c2-prereg.md`, `tie-fix-v2-prereg.md`, `exp-c2-result.md`, `tie-fix-v2-result.md` or any committed code. Motivation: `c2-seed-sensitivity-2026-12-13.md` §3b and §7.3–7.4 (exploratory, read-only).

## 1. Hypothesis (fixed before execution)

**H1.** Under the v2 selection rule (no lower clamp), the persistent repeated-choice failure comes from the habit term acting on negative draws: for a negative `p'`, `habit^repeats` shrinks as repeats grow, so the more-repeated option ranks higher. If the habit term is removed **only** for negative `p'`, the kept arm no longer locks onto the repeated option on the same seeds where v2 does.

**H0 (null).** Removing the habit term for negative draws does not reduce the number of stuck seeds relative to v2 on the same seeds.

**Falsifier.** On the same seeds, the counterfactual has at least as many stuck seeds as v2.

H1 is a mechanism test. It is not a candidate fix. Passing it would not approve any change to `bandit.js`.

## 2. Code states (exact)

| Label | Source | Role |
|---|---|---|
| S0 pre-v2 | commit `3037a0e^` = `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d` | reference only (lower clamp `Math.max(0, …)` present) |
| S1 v2 | commit `3037a0e` = `3037a0e7c7617685cbd47a5c9f046c418d4786b5` | **comparator** (`p = Math.min(1, p + priors[opt])`, `draw = p * w * habit^repeats`) |
| S2 counterfactual | S1 with exactly one line changed (§2.1) | **the tested state** |

### 2.1 The single change (S1 → S2)

In `scripts/root/js/bot/bandit.js`, inside `choose()`, the draw line:

```js
var draw = p * w * Math.pow(habit, repeats(opt));
```

becomes:

```js
var draw = p < 0 ? p * w : p * w * Math.pow(habit, repeats(opt));
```

Nothing else changes: no clamp, no threshold, no prior, no seed, no learner, no reward update, no harness. Non-negative draws (including exact zero) are computed exactly as in S1.

S2 is **not** written into `scripts/root/js/bot/`. It is a copy of `bandit.js` at `out/c2-counterfactual/bandit.js` (git-ignored, per CLAUDE.md `out/` rule), with the harness copy loading it. The committed tree stays at S1 (`ae57a09` for `bandit.js`, identical to `3037a0e`).

### 2.2 Verification that only the factor changed

Before any run, a diff of `out/c2-counterfactual/bandit.js` against `git show 3037a0e:scripts/root/js/bot/bandit.js` must show exactly the one changed draw line. Record the diff output.

## 3. Harness and files

- Harness: `scripts/tests/experiment-c2.mjs` (committed at `a5a9a2c` and HEAD; SHA-256 `58f3bd29…`). The committed file is not edited. To load S2, run a copy placed in `out/c2-counterfactual/` whose only difference is the `require` path for `bandit.js` (pointing to the S2 copy, or to the S1 copy in the comparator run). That copy's diff against the committed file is recorded with the outputs.
- Seed-block argument: `--seeds=LO-HI` (already supported, spans exactly 20 seeds). **Note:** one 20-seed block is the harness's limit; see §5 for the two blocks and the decision on it.
- Instrumentation (per-choice logging of draws, repeats, and the both-negative / more-repeated-chosen counts): `new-feature/reports/diagnostics-c2-seed-sensitivity/scripts/diag-c2.mjs`, SHA-256 `65ec5a59…`, run unchanged against S1 and S2. Its aggregate numbers were shown to match the committed harness.
- Run with `node` only. Record `node --version`.

## 4. Experimental conditions

Same as `exp-c2-prereg.md` and the diagnostic: context `{scrollBand:'top', idleBand:'short', visitBand:'return'}`, options `['wave','blink']`, `STEP = 0.3`, `MAX_PRIOR = 0.2`, 150 choices per seed, measured window = choices 101–150.

| Arm | Engagement probabilities | Priors | Code state |
|---|---|---|---|
| A1 Injected failure, kept | wave 0.0, blink 0.2 | on | S1 and S2 |
| A2 Injected failure, control | wave 0.0, blink 0.2 | **off** | S1 and S2 |
| A3 Refutation, kept | wave 0.8, blink 0.2 | on | S1 and S2 |
| A4 Refutation, control | wave 0.8, blink 0.2 | **off** | S1 and S2 |
| R  Reference | wave 0.0, blink 0.2 | on | S0 (pre-v2), for context only |

Control arms (A2, A4) must produce identical picks in S1 and S2 (§6, check C-1). This is the test that only the factor changed.

## 5. Seed blocks

- **Block P1: seeds 181–200.** Primary.
- **Block P2: seeds 201–220.** Primary, run as a second 20-seed block (so that the harness limit is respected and seeds are fresh).
- Seeds 21–40, 61–80, 141–160, 161–180 were used by historical runs or diagnostics and are **not** used here. Seeds 181–220 do not appear in any existing report (grep-checked on 2026-12-13).

Two independent 20-seed blocks (owner decision D1, §12). Each block is judged and reported separately. No pooling, no expansion, no replacement of seeds after any counterfactual result is observed. Any expansion requires a separately reviewed and preregistered experiment.

## 6. Outcomes and acceptance

### 6.1 Definitions

- **Stuck seed** (kept arm, A1): ≥ 20 `wave` picks in choices 101–150 (the diagnostic definition; the same test as `c2-seed-sensitivity-2026-12-13.md` §4).
- **Inversion share:** among choices where both prior-adjusted draws are negative, the share in which the more-repeated option is chosen. Computed from the instrumented trace.
- **Repeat reduction** (C2 metric): `1 − keptRepeats / controlRepeats`, A1 vs A2, choices 101–150, summed over the block.

### 6.2 Primary outcome

Number of stuck seeds in A1, reported per block (P1 and P2 separately, each 0–20). A combined total may be printed as a descriptive line only; it is never an input to any decision in §6.4.

### 6.3 Secondary outcomes

1. Kept wave share (A1), choices 101–150.
2. Repeat reduction (A1 vs A2).
3. Inversion share (A1), S1 vs S2.
4. Refutation kept wave share (A3) minus control (A4) — the refutation criterion of C2 (≥ −0.10) is reported, not used as a gate here.
5. Zero-draw tie count (both draws exactly 0), S1 vs S2.
6. Per-seed escape choice (first choice after which a `blink` draw is > 0 and the run ends stuck-free). Reported descriptively; not measured by the diagnostic.
7. **Inversion share is secondary (owner decision D4).** It is reported for S1 and S2 but is not an acceptance gate and cannot change any §6.4 outcome.
8. **Reference arm R (pre-v2, S0) is contextual only (owner decision D3).** It is reported alongside A1–A4 and never determines acceptance, precondition, or any §6.4 outcome.

### 6.4 Decision rules (fixed now)

Let `stuckV2` and `stuckCF` be the stuck-seed counts in A1 under S1 and S2 for the same block.

- **Precondition (informative, owner decision D2):** `stuckV2 ≥ 2` in that block. If not, the block is **uninformative** for H1. An uninformative block is reported as uninformative, never as a pass or a fail, and is never replaced or expanded.
- **H1 supported in a block:** precondition holds, and `stuckCF = 0`, and checks C-1 to C-4 pass.
- **H1 falsified in a block:** precondition holds, and `stuckCF ≥ stuckV2`.
- **Otherwise:** mixed; reported as such.
- **Overall H1 supported:** both P1 and P2 are informative and each is "supported".
- **Overall H1 falsified:** at least one informative block is "falsified".
- **Overall otherwise:** inconclusive (any uninformative block, or mixed results without a falsification).

Thresholds are not changed after the run. Any failure is reported as a failure.

### 6.5 Outcome for the owner's question

Passing H1 supports the statement "the habit term's negative-draw sign is the mechanism" on fresh seeds. It does **not** establish a fix, does not approve S2 for `bandit.js`, and does not replace the tie-fix v2 decision. A fix would need its own pre-registration on further fresh seeds and owner approval.

## 7. Controls and checks

| ID | Check | Required result |
|---|---|---|
| C-1 | A2 and A4 picks identical in S1 and S2 for every seed and every choice | 100% identical (proves only the factor changed in the controls) |
| C-2 | S2 diff against `3037a0e` shows exactly one changed line (§2.2) | exactly one changed line |
| C-3 | Reproduction: S1 A1 and A2 aggregates match `diagnostics-c2-seed-sensitivity/outputs/diag-v2-*.json` for seeds 21–40 and 141–160, when the same harness is run on those seeds | match exactly (checks the harness reproduces before new seeds are used) |
| C-4 | Same-seed determinism: each (seed, arm, state) run twice, picks identical | identical |
| C-5 | Zero-draw ties in S2 | reported; expected 0 in the injected-failure kept arm where priors are negative (no clamp, no tie at zero) — not a gate |

If any of C-1, C-2, C-3 or C-4 fails, the run is void and is reported as void. No rerun with changed inputs. C-5 is descriptive only.

## 8. Reproducibility requirements

- Record: `git rev-parse HEAD`, `git rev-parse 3037a0e`, `git rev-parse 6d4aa5d`, `node --version`, OS, and the SHA-256 of: S1 `bandit.js`, S2 `bandit.js`, `experiment-c2.mjs`, `diag-c2.mjs`, and this prereg (at lock).
- All outputs written to `out/c2-counterfactual/` (git-ignored), then the summary JSON copied to `new-feature/reports/diagnostics-c2-counterfactual/outputs/` with its own `SHA256SUMS.txt`.
- No output is edited by hand. The run script is saved with the outputs.
- Raw per-choice traces saved for every stuck seed, and for seed 181 as a sample.

## 9. Expected output artifacts

1. `new-feature/reports/diagnostics-c2-counterfactual/outputs/cf-*.json` — per block, per state, per arm: stuck count, wave shares, repeat counts, inversion shares, zero-draw counts, escape choices.
2. `new-feature/reports/diagnostics-c2-counterfactual/traces/` — per-choice traces for stuck seeds under S1 and S2.
3. `new-feature/reports/diagnostics-c2-counterfactual/SHA256SUMS.txt`.
4. `new-feature/reports/exp-c2-counterfactual-result.md` — result file, written after the run, with pass/fail/uninformative per §6.4 and every check in §7.
5. Evidence inventory entry (see `evidence-inventory-2026-12-13.md` §8 once updated).

## 10. Files affected

| File | Change |
|---|---|
| `new-feature/reports/exp-c2-counterfactual-habit-negative-prereg.md` | this file (new) |
| `new-feature/reports/tie-fix-v2-rationale-discrepancy-2026-12-13.md` | new note; the v2 prereg is not edited |
| `new-feature/reports/evidence-inventory-2026-12-13.md` | appended section 8 |
| `out/c2-counterfactual/bandit.js` | new, git-ignored copy (S2); **not** in `scripts/root/js/bot/` |
| `new-feature/reports/diagnostics-c2-counterfactual/` | new, after the run only |
| `new-feature/reports/exp-c2-counterfactual-result.md` | new, after the run only |
| `scripts/root/js/bot/bandit.js`, `scripts/tests/*`, `tie-fix-v2-prereg.md`, `exp-c2-prereg.md`, `exp-a-confirmatory-161-180-prereg.md`, `exp-a-amendment-141-160-prereg.md` | **not changed** by this experiment |

## 11. Lock

- **Owner approval of preregistration lock:** granted 2026-12-13 (decisions D1–D4 accepted, D5 = approve lock, **not** execution; §12).
- **Lock state:** **LOCKED (preregistration only). NOT RUN.**
- **Locked on:** 2026-12-13T13:48:49Z (UTC).
- **Locked span:** §2 through §9 (from the heading `## 2. Code states (exact)` up to, not including, `## 10. Files affected`).
- **SHA-256 of locked span (§2–§9):** `ef0f42ed7d7b374c374a2c97561251a471deec71b2d2b0c4a8690e62bb596112`
- **Whole-file SHA-256:** recorded in `evidence-inventory-2026-12-13.md` §9 (cannot be stored here, since it would change this file).
- **Baseline (comparator for H1):** S1 v2, commit `3037a0e7c7617685cbd47a5c9f046c418d4786b5`. Committed `bandit.js` blob SHA-256 `78a5f9f20855e5d35b26e7e2b2c2f530c28259de622b8fcaa5f22d045d68af9a` (git blob bytes; the on-disk working copy has CRLF line endings and SHA-256 `af09966e…`, because `core.autocrlf=true`).
- **Reference arm (contextual only):** S0 pre-v2, commit `6d4aa5dd3b2e2a667e99a910ebf01a803446ee3d`.
- **Candidate (S2):** not a commit. The one-line change from §2.1 applied to the `3037a0e` blob. Expected SHA-256 derived in memory, not materialised: `409e714d6e04778f6a82a7eddee4080f92d571d61f2dd32f6896634b29f4b342`. The file in `out/c2-counterfactual/` is created and hashed at run start per §2.2, not now.
- **Harness:** `scripts/tests/experiment-c2.mjs`, committed at `a5a9a2c`, SHA-256 `58f3bd29a21fada63fcc0d057e08a870e6bf1ba5a11c3eba16ffc11588d58063`.
- **Instrumentation:** `new-feature/reports/diagnostics-c2-seed-sensitivity/scripts/diag-c2.mjs`, SHA-256 `65ec5a59ae0762198cc048262c71efd9923afdc5833956dec947fee2ef1edac2`.
- **Node version requirement:** `v26.15.0` (the version present at lock). Node only. Every run must use this exact version; a different version voids the run under §7 rules.
- **Seed blocks:** P1 = seeds 181–200; P2 = seeds 201–220 (`--seeds=181-200` and `--seeds=201-220`). Independent, judged and reported separately.
- **Output paths:** `out/c2-counterfactual/` (git-ignored via `.gitignore` line `out/`); summaries to `new-feature/reports/diagnostics-c2-counterfactual/outputs/`; traces to `new-feature/reports/diagnostics-c2-counterfactual/traces/`; result file `new-feature/reports/exp-c2-counterfactual-result.md`.

Nothing in §2–§9 may change after lock. Any amendment is a new dated file.

## 12. Owner decisions (locked)

- **D1 — ACCEPTED.** Two independent 20-seed blocks, 181–200 and 201–220. Judged and reported separately.
- **D2 — ACCEPTED.** A block is informative only when v2 produces at least 2 stuck seeds. Otherwise it is uninformative, not pass or fail.
- **D3 — ACCEPTED.** Pre-v2 is a contextual reference arm only. It never determines acceptance.
- **D4 — ACCEPTED.** Inversion share is a secondary diagnostic outcome, not an acceptance gate.
- **D5 — APPROVED PREREGISTRATION LOCK, NOT EXECUTION.** No experiment has been run. A separate execution authorisation is required.

Statistical safeguard (owner): no expansion, replacement or selective pooling of seed blocks after observing counterfactual results. An uninformative block stays explicitly uninformative. Any expansion is a separately reviewed and preregistered experiment.
