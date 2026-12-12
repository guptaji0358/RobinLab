# 05 — Evaluation plan: proving the robot learns

The bar is measurable change, not a claim. All experiments run headless in Node against the
modules in `scripts/root/js/bot/`, using the seeded RNG and fake IndexedDB in `scripts/tests/helpers/`.
A simulated visitor model is needed: define it once in `scripts/tests/helpers/visitor-sim.mjs`
(M1) with fixed preference profiles, so results are reproducible.

## Experiments

| Exp | Question | Method | Pass threshold |
| --- | --- | --- | --- |
| **A — Repeated task** | Does performance improve on the same context after experience? | Run 300 activities in context C with a fixed visitor profile. Compare the mean outcome of the first 50 choices with the last 50. Run once with memory cleared and once with memory kept. | Kept-memory last-50 mean exceeds cleared-memory last-50 mean by ≥0.10, over 20 seeds, paired t-test p<0.05. |
| **B — Similar task (transfer)** | Does a lesson learned in context C help in a related context C'? | Learn in C (300 activities). Test in C' (one field changed, e.g. scroll band) against a fresh learner, first 50 choices. | Transfer learner beats fresh by ≥0.05 on first 50 choices, 20 seeds. If it fails, record it: keyed retrieval may be too narrow (see M4). |
| **C — Error recovery** | Does the robot stop repeating a known-bad choice? | Inject a reproducible failure: option X always disengages in context C. Let the robot learn a lesson. Count repeats of X in C afterwards. | After the lesson is `hypothesis` (M3), repeats of X in C fall by ≥80% vs. no-lesson control. Refutation case: if X is actually good, the lesson must be refuted (M5). |

## Metrics

| Metric | Definition | Source |
| --- | --- | --- |
| Task success rate | share of activities with `engaged = true` | experience record |
| Execution time | ms per choose→observe cycle (headless) | harness timer |
| Error frequency | share of outcome score < 0 | experience record |
| Repeated-mistake frequency | share of negative outcomes where the same option was chosen in the same context within the last 10 activities | derived in harness |
| Knowledge retrieval accuracy | share of retrievals returning a lesson whose context matches the query (M4+) | retrieve.js log |
| Learning retention | Exp A score after a simulated reload (fake IDB close/open) minus score before | harness |
| Knowledge transfer | Exp B gap | harness |
| Resource consumption | IDB bytes after 300 and 3000 records; heap delta in Node | harness |

## Rating (per the independent-testing policy)

Each capability is reported with: status (Working / Partially / Broken / Not tested), a /10 rating
across functionality, reliability, performance, usability (for a debug view), and error handling,
plus evidence. Ratings are not given without a measurement.

## Reporting

`new-feature/reports/<milestone>.md` — one per milestone, with the experiment table filled from
the harness output. Failing thresholds are reported as failures, not adjusted after the fact;
any threshold change needs a written reason in the same file.
