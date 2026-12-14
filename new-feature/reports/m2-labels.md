# M2 — outcome attribution and labels: acceptance

Test: `scripts/tests/bot-m2-labels-acceptance.test.mjs` (2 tests, pass).
Run: `node --test scripts/tests/bot-m2-labels-acceptance.test.mjs`

## Acceptance (roadmap 04, M2)

> ≥90% of rule labels match a hand-labelled 50-case set.

| Measure | Value | Threshold | Result |
| --- | --- | --- | --- |
| Label-set match, 50 cases | 50 / 50 = 1.00 | ≥ 0.90 | **PASS** |
| Labels with `confidence: 'assumption'` | all | never `hypothesis` in M2 | **PASS** |
| Rule table test (each rule fires only on its input) | in `bot-lessons.test.mjs` | — | PASS |

## Caveat on the "hand-labelled" set

The 50 expected labels were written by the assistant from the rule definitions in
`scripts/root/js/bot/reflect.js` and the roadmap, before the test was run. They are not labels
from an independent person. A perfect score therefore shows that the code matches its own written
spec on these cases; it does not show that the rules describe real visitor behaviour. A human
labeller would be a stronger check and is still open if the owner wants it.

## Scope

Rules: `repeat_fatigue`, `novel_success`, `relief_without_engagement` (see `reflect.js`). These are
labels only. They feed lesson creation in M3 and are not used as priors (Option A uses `option_net`).
