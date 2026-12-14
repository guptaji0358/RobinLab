# M6 / M7 completion report

Status: **M6 PARTIAL. M7 PARTIAL.** Nothing committed, pushed, merged or deployed.
Tests: `node --test scripts/tests/bot-*.test.mjs` → **148 pass, 0 fail** (baseline 133; +15 new).

## M6 — macro extraction and integration

**Original scope (roadmap 04, M6):** repeated successful sequences become candidate macros; the
sandbox gates them; a macro reaches `active` only after its trial; rollback restores the prior
version. Acceptance: no unvetted activation; rollback test passes.

**Already existed (not duplicated):** `reflect.proposeMacros`, `sandbox.js`, `primitives.js`,
`memory.putMacro/scoreMacro`, tests in `bot-macros.test.mjs`.

**Added:**
- `scripts/root/js/bot/macros.js` — `createBook()`: `propose` (skips already-active ids),
  `run` (trial scores), `plan` (active macro → ordered steps; skips clips the viewer lacks; `null`
  if nothing playable), `preempted` (priority interrupt), `rollback`, `toJSON/fromJSON`.
- `scripts/root/js/bot-brain.js` — `afterLessons()` runs after lesson update. Behind `?macros=1`
  only, it proposes macros from `memory.recentEpisodes(300)` and `lessonCache`. Exposed as
  `RLBrain.macros()`.
- `scripts/root/index.html` — loads `primitives.js`, `sandbox.js`, `macros.js`, `reflection.js`.

**Integration points:** `bot-brain.observe` → `memory.updateLessons` → `afterLessons` →
`MACRO_BOOK.propose`. Trial runs need an executor, which does not exist (see below).

**Tests:** `scripts/tests/bot-m6m7-integration.test.mjs` (M6 group: 6 tests): accepted proposal
and trial promotion; no confirmed lessons → no proposals; unknown primitive and invalid JSON
rejected; plan skips missing clips and returns null when empty; rejected trial never activates,
rollback refused without prior; preemption only on strictly higher priority.

**Not done (remaining, explicit):**
1. **No executor.** Nothing plays a macro. `plan()` produces steps; playing them through
   `bot-companion.js` `play()` is a separate change (m6-wiring-plan.md step 6).
2. **Macros are not choice options.** Adding them to `choose()` changes the bandit's behaviour and
   the measured M4/M5 results. It needs a pre-registered test first (wiring plan step 7). Live
   behaviour is therefore unchanged.
3. **No quality evidence.** No experiment shows an active macro improves outcomes.

## M7 — reflection and learning

**Original scope:** `new-feature/07-m7-llm-reflection-plan.md` and `06-m7-addendum.md`. Part 1
(embeddings) is closed by its gate (`reports/m7-closure.md`). Part 2 (LLM reflection,
`reflect.llm.js`) is gated: no experiment shows rule-based reflection is the bottleneck, the
privacy review and cost estimate are done, and **the owner decision (which provider, which visitor
data may leave the browser) has not been made.**

**Reopen request (pasted task):** implement the 8-point reflection workflow, keep reflection
separate from approval, and do not weaken historical criteria.

**Decision taken (not an owner decision; flagged for review):** the reflection workflow is
implemented **deterministically, with no model call and no network**. The LLM adapter is not built.
That needs the owner decision above, plus a passing bottleneck experiment. The workflow is designed
so an external proposer can plug in later through `reviewProposals`, and that path is gated the same
way.

**Added:** `scripts/root/js/bot/reflection.js`
- `review(rows, stored)`: rule candidates (reflect.js) → gate → decision per candidate with action
  `store | duplicate | contested | refuted_before | unsupported | invalid`.
- `reviewProposals(proposals, rows, stored)`: for external proposers. Claimed support is ignored
  and recounted from rows.
- `evaluate(rows, lessons)`: validate.js holdout decision (M5), with arm sizes.
- Gate: ≥5 distinct visits (`MIN_VISITS`, same as M3), confidence ≥0.6, no opposite-polarity stored
  lesson on the same option and context, refuted keys never re-stored, same-key polarity flip is
  `contested`.
- `bot-brain.js`: behind `?reflect=1`, logs each review to `RLBrain.reflectionLog()`. **It writes
  nothing to the lesson store.** The existing M3/M5 storage is unchanged.

**Mapping of the 8 requirements:**

| # | Requirement | Where |
|---|---|---|
| 1 | examine episodes | `review(rows)`, rows from `memory.recentEpisodes` |
| 2 | observations / mistakes | rule labels (`reflect.label`), counted per distinct visit |
| 3 | structured candidate lessons | `review().candidates` / `decisions` |
| 4 | evidence check | `decide()` gate, support recounted from rows |
| 5 | store validated lessons | existing `memory.updateLessons` (M3); M5 confirms |
| 6 | retrieve in future tasks | `retrieve.js` (M4), unchanged |
| 7 | evaluate if a lesson helps | `validate.js` holdout (M5) via `evaluate()` |
| 8 | avoid duplicate / contradictory / unsupported | `duplicate`, `contested`, `refuted_before`, `unsupported` |

**Tests:** `bot-m6m7-integration.test.mjs` (M7 group: 9 tests): five visits → store;
four → none (negative); duplicate not re-stored; refuted not re-stored; opposite-polarity →
contested; external claimed support ignored (negative); malformed proposals invalid (negative);
no confirmation under 30 samples per arm; deterministic and non-mutating.

**Not done (remaining, explicit):**
1. **LLM reflection is not built.** Blocked on the owner decision (provider and data policy) and
   the bottleneck gate. The no-network test required by `07-m7-llm-reflection-plan.md` is not
   written, because no adapter exists.
2. **No new pre-registered experiment.** Results are synthetic tests only. They show the gate
   logic works, not that reflection improves real visits. The historical Experiment B result
   (gap 0.016, `m7-step-result.md`) is unchanged.
3. The `unsupported` action only occurs for external proposals. Rule candidates from `extract`
   already have ≥5 visits. This is by design.
4. Episode rows are not re-validated with `experience.validate` inside `review` (the rows come from
   the store, which already validates them on write).

## Verification

- `node --test scripts/tests/bot-*.test.mjs` → 148 tests, 148 pass, 0 fail.
- `node --check scripts/root/js/bot-brain.js` → OK.
- Not run in a browser. The `?macros=1` and `?reflect=1` paths are untested in the live page.

## Files changed

- New: `scripts/root/js/bot/macros.js`, `scripts/root/js/bot/reflection.js`,
  `scripts/tests/bot-m6m7-integration.test.mjs`, this report.
- Modified: `scripts/root/js/bot-brain.js` (flagged hooks only), `scripts/root/index.html` (4 script tags).
- Untouched: experiment results, preregistrations, thresholds, `reflect.js`, `sandbox.js`, `validate.js`,
  `retrieve.js`, the Git automation (`.claude/lias/...`), and all unrelated working-tree changes.

## Verdicts

- **M6: PARTIAL.** Gates and rollback are verified. It is not wired to playback or choice.
- **M7: PARTIAL.** Deterministic reflection workflow is built and tested. LLM part is BLOCKED on
  the owner decision and the bottleneck gate.

## Update: M6 executor (second pass)

- `bot/macros.js` `createRunner()`: plays an ACTIVE macro step by step via the caller's `play()`.
  Ends as `completed`, `interrupted`, `blocked` or `cancelled`. Completed and interrupted runs
  record one trial run (interrupted = -0.2, completed = score()). Blocked runs record nothing.
- `bot-companion.js`: runner exists only when `?macros=1` (book present). It starts from the idle
  tick, and a visitor touch (`markActive`) or a reaction that replaces the runner's clip interrupts it.
- Tests: 5 new executor tests. Full bot suite: **153 pass, 0 fail**.
- Remaining: the completion score is a proxy (0.5 completed, -0.2 interrupted), not the engagement
  signal `RLBrain.observe` uses. Trials will not promote on a real signal until that is wired.
  Macros are still not choice options (wiring plan step 7). Browser run not performed.

## Update: engagement signal and trial flag (third pass)

- Trial score now uses the brain's convention: +1 when the visitor touches the bot during the run
  (`markActive`), -0.2 when they do not. A touch no longer interrupts; only a reaction that
  replaces the runner's clip does. Interrupted runs record -0.2.
- Bug found and fixed: `plan()` returned only ACTIVE macros, so trials could never collect runs.
  `plan(id, clips, {trial:true})` now plans a trial macro.
- Visitor safety: trial macros run only with `?macros=trial`. Plain `?macros=1` plays active macros
  only. Both flags are off by default.
- Tests: 154 pass, 0 fail (`node --test scripts/tests/bot-*.test.mjs`), including a signal test
  showing engaged trials promote and non-engaged trials do not.
- Still open: the signal is a touch proxy, not the brain's full evaluation. No browser run yet.

## Update: browser run (local, ?macros=trial&reflect=1)

Environment: `robinlab-root` dev server on port 5500, one Browser pane tab. Synthetic history was
injected through `RLBrain.macros().propose()`, the same as the unit tests. The live companion
then ran the trial itself.

- Console: no script errors. The only 502 responses are the collection API proxy, which has no
  Hugging Face token locally. They are unrelated to the bot.
- The live companion picked up the trial on its idle tick and recorded runs.
- With no visitor activity, the trial stalled at 3 runs. The companion goes to sleep after its
  inactivity period, and sleeping stops the idle loop that starts macros. This is the designed
  behaviour, and it means no engagement signal arrives while nobody is there.
- With simulated pointer activity (dispatched `pointermove` events, which call `markActive`), the
  trial reached 8 runs, all engaged (+1), and was **promoted to active**. The runs were
  `running` x7 then `promoted`.
- Not verified: the negative path in the browser (8 non-engaged runs rejected). That is covered by
  the unit test. Also not verified: real visitor behaviour, since the activity was simulated.
- Caveat: simulated pointer events stand in for a visitor. Their effect on the bot may differ from
  a real visitor's.
