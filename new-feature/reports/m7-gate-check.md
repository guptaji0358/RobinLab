# M7 — gate check (optional adapters)

Run: `node scripts/tests/experiment-b.mjs` (headless, seeded, 20 seeds). Re-run in this pass; output matches `m4-experiment-b.md`.

No M7 code was written. Nothing in `scripts/root/js/bot/` was changed.

## Part 1 — Embeddings for retrieval

**Gate (06-m7-addendum):** keyed retrieval fails the M4 test on the Experiment B set.

| Learner (test in C' = bottom/short/return) | good-share | mean outcome |
| --- | --- | --- |
| Transfer, exact key | 0.718 | 0.272 |
| Fresh | 0.718 | 0.272 |
| Transfer, coarse key (scrollBand dropped) | 0.725 | 0.288 |

- Exact-key transfer gap: **0.000** (threshold ≥ 0.05). **FAIL.**
- Coarse-key transfer gap: **0.016** (sd 0.048, n = 20). **FAIL.**

**Status: gate literally met (keyed retrieval fails B), but embeddings are not justified.**
Embeddings only change which lessons are matched. The coarse key already matches the
C' lessons and still gives a gap of 0.016, well under 0.05. Better matching cannot close
the gap. The limit is the size of the prior: `STEP` (0.1) × confidence, which is below the
0.05 threshold even when the lesson applies. Changing `STEP` is a design change that needs
its own written reason before a run; it is not part of M7.

**Decision:** do not write `embeddings` / Web Worker code. Revisit only if a `STEP` change
is justified and re-run B shows retrieval, not prior size, is the failing part.

## Part 2 — LLM reflection (`reflect.llm.js`)

**Gate:** rule-based reflection is shown to be the bottleneck, plus a privacy review and per-visit cost estimate.

- Rule-based reflection being the bottleneck: **not shown.** The evidence above points at prior size, not reflection quality.
- Privacy review and cost estimate: **not done.**
- Owner decision (provider, what visitor data may leave the browser): **not made.**

**Status: blocked. Not started.** Nothing in the repo should call a model.

## Overall

M7 stays **not started**. Both parts are gated out:

1. Embeddings: gate met on paper but would not fix the measured gap.
2. LLM reflection: no evidence rules are the bottleneck, and the owner decision is missing.

## Next steps (not done here)

- Owner decision on whether to test a larger `STEP` in a separate, pre-registered run (its own written reason, per 05-evaluation). This is the only change that could move Experiment B.
- If the owner wants LLM reflection: privacy review and per-visit cost estimate first.
