# M7 — optional adapters: closure

Status: **closed as not pursued. No new M7 code was written.** This closes the milestone by its
own gates; it does not reopen anything.

## Part 1 — embeddings in a Web Worker

- Gate: keyed retrieval fails the M4 Experiment B test.
- Finding: B fails on the exact key (gap 0.000). Dropping scrollBand (coarse key) gives a gap of
  0.016 in the earlier run (`m4-experiment-b.md`), and a larger STEP does not close the gap
  (`m7-step-result.md`).
- Later code change (Option A, `m7-option-a-result.md`) moved the coarse-key gap to 0.078 on
  held-out seeds. That fixes the prior's sign, not retrieval matching, so embeddings would not add
  to it. Embeddings change only which lessons match.
- **Decision: closed.** No embeddings or Web Worker code.

## Part 2 — LLM reflection (`reflect.llm.js`)

- Gate: rule-based reflection is shown to be the bottleneck, plus privacy review and a per-visit
  cost estimate, plus an owner decision.
- Finding: no experiment shows reflection quality limits learning. Measured cost on a candidate
  model (Qwen2.5-0.5B, q4f16): 483 MB download, about 1.3 GB RSS, 2.4 s per call on CPU, and a
  wrong lesson on the one prompt checked (`07-m7-llm-reflection-plan.md`).
- The plan file records the decision as closed, not pursued. Reopen only with a new
  pre-registration that meets the gate.
- **Decision: closed.** Nothing in the repo calls a model.

## What would reopen M7

1. A new pre-registered experiment showing rule-based reflection (not the prior or the window)
   limits learning.
2. Owner approval of what visitor data may leave the browser (currently: none).
3. A measured privacy review and per-visit cost, with a model that passes an accuracy check.
