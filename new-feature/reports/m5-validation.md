# M5 — validation loop and demotion: acceptance

Module: `scripts/root/js/bot/validate.js`. Tests: `scripts/tests/bot-validate.test.mjs` (16 tests).

## Acceptance (roadmap 04, M5)

> Correct decision on ≥95% of 200 synthetic scenarios.

| Measure | Value | Threshold | Result |
| --- | --- | --- | --- |
| Correct decisions, 200 seeded synthetic scenarios | 197 / 200 = 98.5% | ≥ 95% | **PASS** |
| Real effect is confirmed | covered by test | — | PASS |
| Null effect is refuted | covered by test | — | PASS |
| Sample below 30 per arm stays `hypothesis` | covered by test | — | PASS |
| Confirmed / refuted status never changed by validate | covered by test | — | PASS |

Misses are null-effect scenarios where noise put treatment just above the equal band (0.05).

## Known limits

- Tested headless only. The holdout has not been run in a real browser session (`bot-brain.js`
  wiring was checked by reading the code).
- No real visitor data yet, so the 0.1 promotion effect size and the 0.05 equal band are design
  values, not measured ones.
- Lesson evidence comes from the episode window (cap 300); counts can shrink as old rows fold away.
