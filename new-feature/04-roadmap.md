# 04 — Implementation roadmap

Each milestone is independently testable and leaves the site working. Run the bot suite
(`node --test scripts/tests/bot-*.test.mjs`, baseline 66 pass) at the end of every milestone.

## M0 — Baseline and doc fix (docs only, tiny)

- **Objective:** freeze current behaviour as a measured baseline; correct `BOT-INTELLIGENCE.md`.
- **Modules:** `scripts/docs/BOT-INTELLIGENCE.md`.
- **Dependencies:** none.
- **Tasks:** rewrite BOT-INTELLIGENCE status and §1 to match the code; add a `baseline` note with the 66-test result.
- **Testing:** existing suite.
- **Acceptance:** doc names the bandit and IndexedDB; no claim of "no runtime code" remains.

## M1 — Experience record and outcome scoring  ← **smallest useful milestone**

- **Objective:** every scored activity writes one structured experience record. No behaviour change.
- **Existing modules:** `bot-brain.js` (line ~235 already calls `memory.record`), `memory.js`, `evaluate.js`.
- **New modules:** `scripts/root/js/bot/experience.js` — pure builder/validator for the record shape.
- **Record shape (v1):** `{ v:1, id, t, context:{scrollBand, idleBand, visitBand}, action:{option, clipKind}, outcome:{score, parts}, evidence:{engaged, urgencyBefore, urgencyAfter, repeats} }`.
- **Architecture / data flow:** `bot-brain.observe` → `experience.build` → `memory.record`. Existing `record` call is switched to the new shape; old rows stay readable.
- **Dependencies:** none new.
- **Implementation tasks:**
  1. Add `experience.js` with `build()` and `validate()` (reject NaN, out-of-range, unknown keys).
  2. Route the existing `memory.record` call through it.
  3. Add a dev-only `RLBotDebug.snapshot()` (behind `?botdebug=1`).
  4. Update `BOT-INTELLIGENCE.md`.
- **Testing:** `bot-experience-record.test.mjs` — shape, validation, migration of an old row, cap still 300, persistence across a fake-IDB reload.
- **Acceptance:** 100% of observed outcomes produce a valid record in a headless run of 200 simulated activities; no change in bandit choices for a fixed seed (behaviour identical).

## M2 — Outcome attribution and success/failure labels

- **Objective:** say *why* an outcome happened, with a confidence label.
- **Modules:** new `scripts/root/js/bot/reflect.js` (pure). Reads records, writes labels.
- **Rules (v1, deterministic):** e.g. `repeat_fatigue` if `repeats ≥ 2` and engagement is false; `relief_without_engagement`; `novel_success`. Each label carries `confidence: 'assumption'`.
- **Dependencies:** M1.
- **Tests:** table-driven: each rule fires on its input and only there; labels never upgrade to `hypothesis` in M2.
- **Acceptance:** on a recorded run, ≥90% of rule labels match a hand-labelled 50-case set.

## M3 — Lessons with status, support and contradiction

- **Objective:** convert repeated labels into lessons; never from one episode.
- **Modules:** `memory.js` gets a `lessons` store (DB version bump + upgrade path); `reflect.js` gets `extract()`.
- **Rule:** a lesson is created as `hypothesis` after support ≥ 5 distinct visits; becomes `confirmed` only after M5 validation. Contradictions lower confidence and are stored.
- **Dependencies:** M1, M2.
- **Tests:** single-episode input never creates a lesson; 5 visits create a hypothesis; contradicting data lowers confidence; DB upgrade from v1 keeps episodes.
- **Acceptance:** zero lessons created from inputs with fewer than 5 distinct visits (property test over 500 random sequences).

## M4 — Retrieval and priors (Experiment B: transfer)

- **Objective:** `choose()` uses relevant lessons as priors.
- **Modules:** new `scripts/root/js/bot/retrieve.js` (keyed lookup on context + option); `bandit.js` accepts an optional prior per option, bounded to ±0.2 on the Beta mean.
- **Dependencies:** M3.
- **Tests:** with a seeded RNG, a learner seeded with a hypothesis converges faster than one without (measured by choices of the good option over the first 50 choices).
- **Acceptance:** Experiment A and B in `05-evaluation.md` pass their thresholds. If keyed retrieval misses on the B-set, record it and only then consider embeddings (M7).

## M5 — Validation loop and demotion

- **Objective:** a lesson is confirmed or refuted by controlled use, not by its own predictions.
- **Modules:** new `scripts/root/js/bot/validate.js`. Holdout: a random 20% of applicable visits do *not* apply the lesson (control); compare outcomes.
- **Rule:** promote to `confirmed` when treatment beats control by ≥0.1 mean score with ≥30 samples each; demote to `refuted` when control is equal or better over the same sample size.
- **Dependencies:** M4.
- **Tests:** synthetic data with known effect sizes: a real effect is confirmed, a null effect is refuted, a sample below threshold stays `hypothesis`.
- **Acceptance:** correct decision on ≥95% of 200 synthetic scenarios.

## M6 — Skill extraction into macros

- **Objective:** repeated successful sequences become candidate macros.
- **Modules:** `reflect.js` `proposeMacros()` emits JSON text using whitelisted primitives only; `sandbox.propose` gates it.
- **Dependencies:** M5 (only confirmed lessons produce macros), existing `sandbox.js`.
- **Tests:** proposals with unknown primitives are rejected by the sandbox; a good macro is promoted only after trial runs; rollback restores the prior version.
- **Acceptance:** no macro reaches `active` without passing the trial threshold; rollback test passes.

## M7 — Optional adapters (only if M3–M5 show rules are the bottleneck)

- LLM reflection behind an interface (`reflect.llm.js`), off by default, with a privacy review and per-visit cost estimate.
- Embeddings in a Web Worker for retrieval, if keyed retrieval fails the M4 test.
- Each needs its own plan addendum. Not started.

## Order and parallelism

M0 → M1 → M2 → M3 → M4 → M5 → M6. Strictly sequential: each uses the previous one's output. M0 can
be done alongside M1.
