# M7 — pre-registered test: prior size (STEP)

Written before any run of the script below. Changes after running are not allowed.

## Reason

`m7-gate-check.md` and `m4-experiment-b.md` show the coarse-key transfer gap is 0.016, below
0.05, and matches the in-context gap. Both point at the prior's size, not retrieval:
`STEP` = 0.1 × confidence gives sums of at most ~0.084. Raising `MAX_PRIOR` alone did nothing
(the bound never binds), so `STEP` is the only constant that can change the result.

## Pre-registered primary test

- Key: **coarse** (scrollBand dropped on learning and retrieval). Exact key is reported too, but
  it is expected to stay at 0 because no lesson matches C' under it.
- `STEP` = **0.3** (single value chosen in advance; 3× the design value).
- `MAX_PRIOR` stays 0.2 (design bound, unchanged).
- Seeds: **101–120** (held out; the M4 run used 1–20 and is not reused).
- Learn in C = top/short/return, 300 activities; test in C' = bottom/short/return, first 50 choices.
- Visitor profile, options, and RNG seeding identical to `scripts/tests/experiment-b.mjs`.
- **Pass:** paired mean-outcome gap (coarse-key transfer − fresh) ≥ **0.05** over the 20 held-out seeds.

## Exploratory (reported, not used for pass)

`STEP` ∈ {0.1, 0.2, 0.3, 0.5} on seeds 1–20 to show the dose-response shape. A pass found here
is not a result; only the held-out primary test counts.

## Implementation note

`retrieve.js` keeps `STEP` private. The script reimplements the same `priorsFor` logic with a
`step` argument and calls `Reflection.contextKey` and `B.create` from the real modules. No file
under `scripts/root/js/bot/` is changed.
