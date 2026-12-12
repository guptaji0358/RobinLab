# M4 — Experiment B (transfer to a changed context)

Run: `node scripts/tests/experiment-b.mjs` (headless, seeded, 20 seeds).

## Setup

- Learn in C = `top/short/return`, 300 activities, options `wave` (engages 80%) and `blink` (20%).
- Extract lessons with `reflect.extract` (MIN_VISITS 5).
- Test in C' = `bottom/short/return` (one field changed), first 50 choices, same visitor profile.
- Compare a learner given priors from C's lessons (`retrieve.priorsFor` on C') with a fresh learner.

## Result

| Learner | good-share | mean outcome | sd |
| --- | --- | --- | --- |
| Transfer (priors from C) | 0.718 | 0.272 | 0.111 |
| Fresh (no priors) | 0.718 | 0.272 | 0.111 |

- Transfer gap (paired, mean outcome): **0.000** (sd 0.000, n = 20). Threshold: ≥ 0.05.
- **Result: FAIL.**
- Cause: `priorsFor` returns `{}` for C'. Retrieval is exact on context key, and the
  lessons were stored under `top/short/return`. No lesson matches `bottom/short/return`.

## Sanity check (not part of the pass criterion)

Same context, primed vs fresh (C → C):

| | good-share | mean outcome |
| --- | --- | --- |
| Primed | 0.725 | 0.288 |
| Fresh | 0.718 | 0.272 |

Gap 0.016 (sd 0.048), below 0.05. The priors work in the context they were learned in,
but the in-context gain is also small.

## Coarse key (follow-up, same script)

Dropping `scrollBand` from the key (set to `unknown` on learning and retrieval, C → C'):

| Learner | good-share | mean outcome |
| --- | --- | --- |
| Transfer (coarse-key priors) | 0.725 | 0.288 |
| Fresh | 0.718 | 0.272 |

Gap **0.016** (sd 0.048, n = 20). **FAIL** against 0.05.

The coarse key recovers the same transfer gain as the in-context case, so the key was the
blocker. It is not enough on its own: the gain is about one-third of the threshold, and
it matches the same-context gap. The limit now looks like the prior's size (bounded by
`STEP` 0.1 and `MAX_PRIOR` 0.2, scaled by confidence), not retrieval.

## Decision (per 05-evaluation.md and 04-roadmap M4)

- Coarse keying (drop `scrollBand` for priors) is cheap and gives transfer equal to the
  in-context gain, so it is a candidate for M4. It does not meet the threshold.
- Embeddings are not justified by this result: retrieval is not the failing part.
- Thresholds and constants were not changed in this pass.

## Prior-bound sweep (MAX_PRIOR 0.2, 0.4, 0.6; coarse key)

Result: **identical** for all three bounds (gap 0.016, sd 0.048, FAIL).

Why: the largest uncapped prior sum in these runs is 0.084 (`STEP` 0.1 × confidence ≈ 0.84),
which is below even the 0.2 bound. So the bound never binds, and raising it cannot change
anything. The limiting factor is `STEP` (the nudge per unit of polarity × confidence), not
`MAX_PRIOR`. A bound change alone is therefore not a valid test of this hypothesis.

Not done: changing `STEP`. It is a design constant and would need its own written reason
before a run; tuning it after seeing this result would not count as a test.

The throwaway sweep script was deleted; no code or constants changed.
