# Fix B — pre-registered test: confidence threshold on retrieved lessons

Written before running. Chosen by the owner ("your suggestion").

## Change under test (prior side only, `retrieve.js` logic)

Use only lessons with `confidence >= 0.5` when building priors. Everything else unchanged:
STEP = 0.1 (design value), MAX_PRIOR = 0.2, coarse key, lessons learned by unchanged `reflect.extract`.

## Test

- Learn in C (top/short/return), 300 activities; test in C' (bottom/short/return), first 50 choices.
- Held-out seeds 101–120 (not used to pick the threshold).
- Pass: paired transfer gap (filtered priors − fresh) ≥ 0.05.
- Also report: the unfiltered gap on the same seeds (baseline) for comparison, and the in-context gap as sanity.

## Scope

Harness is `scripts/tests/fix-b-threshold.mjs` (filter applied in the script). No file under
`scripts/root/js/bot/` is changed until the result is recorded and the owner approves it.
