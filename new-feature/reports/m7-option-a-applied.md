# Option A — applied to the bot modules

Owner approved applying Option A after the pre-registered test (`m7-option-a-result.md`).

## Changes

- `scripts/root/js/bot/reflect.js`: `extract()` now also emits one **option_net** lesson per (option, context).
  Polarity = sign of the option's net outcome over all visits there. Support = agreeing visits, contradictions =
  opposing visits, confidence = support / (support + contradictions). Created at ≥ 5 agreeing visits, as before.
  Stored status (confirmed/refuted) is kept when a stored lesson has the same key. Rule lessons are unchanged labels.
- `scripts/root/js/bot/retrieve.js`: `priorsFor()` only uses `option_net` lessons. Rule lessons no longer give priors.
- Tests updated to match (`bot-lessons.test.mjs`, `bot-retrieval.test.mjs`): the old assertions counted every lesson
  and treated rule lessons as priors. Added a test that rule lessons give no priors.

## Verification

- `node --test scripts/tests/bot-*.test.mjs`: **131 / 131 pass** (baseline before the change: 130 / 130; the +1 is the new test).
  This includes the M5 validation and M6 macro tests, which pass unchanged.
- `scripts/tests/option-a-applied.mjs` (real modules, held-out seeds 101–120, coarse key, first 50 choices):
  transfer gap **0.078** (sd 0.070), threshold 0.05 → **PASS**. The prototype gave 0.076; the small difference comes from
  the 5-visit minimum now applying to agreeing visits, and rounding.
- Seed 101 priors: wave +0.075, blink −0.084 (correct signs).

## Known effects / not done

- `scripts/tests/experiment-b.mjs`, `experiment-b-step.mjs` and `fix-b-threshold.mjs` were written against the old
  rule-based priors. Their numbers now describe the old design; they are kept as the record of M4/M7 tests, not re-run as current results.
- Stored `option_net` lessons are recomputed on each `extract` call; their status is kept, but their visit history comes
  from the episodes passed in. Check this in the browser path (`bot-brain.js`) before relying on it.
- Not committed.
