# Tie fix v2 — result (pre-registered in tie-fix-v2-prereg.md)

Patched copy in scratchpad (repo `bandit.js` NOT changed). Fresh seeds 61–80 for primary and refutation.

| # | Test | Result | Pass? |
| --- | --- | --- | --- |
| 1 | Primary: C2 setup, STEP 0.3, repeat reduction (target ≥ 0.80) | kept 30 vs control 184 → **0.837** | Pass |
| 2 | Refutation: wave good, kept ≥ control − 0.10 | kept 0.926, control 0.770 | Pass |
| 3 | Experiment A, seeds 1–20, gap ≥ 0.10 and t > 2.093 | gap 0.116, t 5.84 | Pass |
| 4 | Bot suite (131 tests) | **128 pass, 3 fail** | **Fail** |
| 5 | Zero-draw ties ≤ 1% | 0 of 3000 | Pass |

Failing bot tests (same three as v1):
- a repeated activity earns less credit than a fresh one, for the same engagement
- recall: an activity that went badly lately is picked less often than an equal one
- the recent-repeat window only looks back over the window asked for

## Decision

Four of five pass, but test 4 fails, and the pre-registration requires all five. **Not applied.** `bandit.js` is unchanged.
The three bot-test failures remain. The clamp removal alone changes behaviour these tests check; I have not diagnosed
which of the tests' expectations it violates, so this needs a look before any other variant.

## Correction: the three bot-test failures were an instrumentation artifact

Diagnosis (run):
- The scratchpad copies (v1 and v2) add counters that use `global.__ties`. The bot tests load `bandit.js` through
  `vm.runInContext`, where `global` is not defined, so `choose()` threw `ReferenceError: global is not defined`
  in the three tests that call it through the brain or the bandit module.
- Re-running the suite on a copy with **only the clamp change** (no counters): **131 / 131 pass**.

So test 4 **passes** for v2. The earlier "128 / 3" result was caused by my instrumentation, not by the fix. The same applies
to the v1 bot-suite failures in `tie-fix-result.md`; v1 still fails its primary test (0.790 against 0.80).

Corrected table for v2 (all counters removed from the test copy for test 4):

| # | Test | Result | Pass? |
| --- | --- | --- | --- |
| 1 | Primary (seeds 61–80) | 0.837 | Pass |
| 2 | Refutation | kept 0.926, control 0.770 | Pass |
| 3 | Experiment A | gap 0.116, t 5.84 | Pass |
| 4 | Bot suite, clean copy | 131 / 131 | Pass |
| 5 | Zero-draw ties ≤ 1% | 0 of 3000 (counted with the instrumented copy; the counter code does not change choices) | Pass |

All five pre-registered tests pass for v2. `bandit.js` is still unchanged. Under the pre-registration, applying v2 needs owner approval.
