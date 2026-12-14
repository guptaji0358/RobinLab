# Experiments A and C — pre-registered (thresholds from new-feature/05-evaluation.md)

Written before the harness is run. Real modules: bandit.js, experience.js, reflect.js (Option A, option_net), retrieve.js.

## Experiment A — repeated task (same context, learning from experience)

- Context C = top/short/return (coarse key not used here: learning and testing in C).
- Visitor: wave engages 0.8, blink 0.2. 300 activities per run. 20 seeds (1–20).
- Kept: after each activity, priors = priorsFor(extract(episodes so far), C, options).
  Cleared: no priors at any point.
- Metric: mean outcome of the first 50 and last 50 choices.
- Pass: kept last-50 mean − cleared last-50 mean ≥ 0.10, AND paired t-test over 20 seeds gives p < 0.05
  (two-sided, df = 19, critical |t| = 2.093).

## Experiment C — error recovery (injected bad option)

- Context C = top/short/return. Injected failure: `wave` always disengages in C (engages 0.0). `blink` engages 0.2.
- Phase 1: 100 activities learning (lessons may form from episodes).
- Phase 2: 50 activities measured. Count repeats of wave in phase 2.
- Control: same, with priors disabled (no lessons used).
- Pass: repeats with lessons ≤ 20% of repeats in control (i.e., ≥ 80% fall), 20 seeds (1–20).
- Refutation case (not in this pass unless run below): if wave is actually good, the lesson should not block it.
  Run as a second arm with wave engaging 0.8 in C; pass if the kept arm's wave share is not below control's by more than 0.10.

## Notes

- Priors affect choice only through bandit.choose(…, priors), as in production.
- Any failure is reported as a failure; thresholds are not changed after the run.
