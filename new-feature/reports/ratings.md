# Milestone ratings M1–M7 (independent-testing policy, CLAUDE.md)

Written in this pass. Each rating cites a measurement made here or in an existing report. A milestone with no
measurement gets no number. Ratings are /10 and are not inflated; the caveats are part of the rating.

Bot suite at the time of this pass: `node --test scripts/tests/bot-*.test.mjs` → **133 pass, 0 fail** (see the end of this file).

| Milestone | Status | Rating | Evidence (measurement) | Main gaps |
| --- | --- | --- | --- | --- |
| **M1** Experience record | Working (unit level) | **7/10** | 200 of 200 simulated activities built with `experience.build` (`scratch`: M1 check, this pass); bot-experience-record tests pass in the 133 suite. | Validation check here is loose (`validate()` return shape was only checked for not-false). No browser or IndexedDB reload measured in this pass. |
| **M2** Outcome labels | Working, self-labelled | **6/10** | `m2-labels.md`: 50/50 = 1.00 vs threshold 0.90. | The 50 expected labels were written by the same assistant from the rule definitions, so the match shows code agrees with its own spec, not an independent check. |
| **M3** Lessons | Working (synthetic) | **7/10** | This pass: 500 random sequences with fewer than 5 distinct visits → 0 lessons (0 leaks). 6 visits of consistent success → 2 `hypothesis` lessons. | Gate checked on synthetic rows only. DB upgrade path not measured here. |
| **M4** Retrieval and priors | **Open** (owner decision pending) | **4/10** | Exp A PASS (gap 0.116, t 5.84; `m4-acceptance.md`). Exp B exact key FAIL (0.000; `m4-experiment-b.md`). Exp B coarse key, held-out 121–140 PASS (0.056, sd 0.061; `exp-b-coarse-heldout-result.md`). Exp C FAIL (0.632 on 1–20, `exp-ac-result.md`; 0.624 on 41–60, `exp-c-followup-result.md`). Refutation PASS. | Exact-key B spec fails. Exp C fails on two seed sets. The coarse-key pass is small (0.006 over threshold). |
| **M5** Validation / holdout | Working in code; browser path **not observed** | **6/10** | `m5-validation.md`: 197/200 synthetic = 98.5% vs 95%. Path traced by reading (`m5-holdout-path.md`). | Holdout not observed on a real page. Synthetic only. Lessons need many visits before the holdout runs. |
| **M6** Macros | Library only, **not wired** | **3/10** | `bot-macros.test.mjs` 11 tests pass (part of the 133). `m6-macros.md`: gates checked. | Nothing calls `proposeMacros` or the sandbox from the browser (`m6-wiring-plan.md`). No executor. No macro-quality experiment. |
| **M7** Optional adapters | **Closed, not pursued** | **Not rated** | `m7-closure.md`: no code written; reopen gates listed. | Nothing to measure. Per the "no rating without a measurement" rule, no number is given. |

## Notes

- M0 is outside the M1–M7 request and is not rated here.
- Tie fix v2: the code in `scripts/root/js/bot/bandit.js` already has the no-lower-clamp change (commit 3037a0e,
  marked "Tie fix v2"), but `tie-fix-v2-result.md` says `bandit.js` is unchanged and "not applied". The
  report and the code disagree; the owner should confirm which is intended. Every experiment in this pass ran on
  the code as it is.
- The M4 rating reflects the failing thresholds as written. It is not a verdict on whether M4 is done. That is open.

## Bot suite count (this pass)

`node --test scripts/tests/bot-*.test.mjs`: tests 133, pass 133, fail 0, duration ~23.5 s.
The roadmap's baseline was 66; the count has grown with the M2–M7 tests.
