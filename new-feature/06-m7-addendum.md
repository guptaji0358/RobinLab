# M7 plan addendum — optional adapters (gate check)

Status: **gate not met; no code written.** The roadmap (04) allows M7 only if the evidence shows
rules are the bottleneck. Three parts, each with its own gate:

## 1. Embeddings in a Web Worker (retrieval)

- **Gate:** keyed retrieval fails the M4 test on the Experiment B set (05).
- **Current state:** `bot-retrieval.test.mjs` shows that a primed learner beats a fresh one (8/8
  tests pass). That is not Experiment B. B requires learning in context C and testing in a changed
  context C' (e.g. scroll band), 20 seeds, threshold ≥0.05 on the first 50 choices. **B has not been
  run**, so the gate is unknown, not failed.
- **Next step:** run Experiment B. Only if it fails, record the miss and write the embeddings plan.

## 2. LLM reflection (`reflect.llm.js`)

- **Gate:** rule-based reflection is shown to be the bottleneck, and a privacy review and per-visit
  cost estimate are complete. Off by default.
- **Blocked on:** a decision by the owner (which provider, what visitor data may leave the browser).
  Not started, and nothing in the repo should call a model until that decision is made.

## 3. Decision

No M7 code is written in this pass. Nothing is changed in `scripts/root/js/bot/`.
Recommended next step: run Experiment B (M4 acceptance) and record it in `new-feature/reports/`.
