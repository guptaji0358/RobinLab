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

---

## Validation pass (2026-12-14): browser evidence, M6 and M7 kept separate

Scope: the pasted validation task. No code changed, nothing committed, pushed, merged or deployed.
Dev server: `robinlab-root` (`scripts/dev_server.py`), port 5500, one Browser pane tab. Stopped after the run.

**Method and limits (read first).**
- Macros and trials are injected through the public API `RLBrain.macros().propose(rows, lessons, now)`
  with synthetic history (5 visits of `EXPR_Happy`→`EXPR_Wink`, confirmed lessons), the same as the unit tests.
- Every pointer event was counted by a capture listener that records `event.isTrusted`:
  `trusted` = input from the browser, `synthetic` = dispatched by script. No human visitor was present.
  **No genuine visitor engagement was produced in this pass.** Any "engaged" run below is synthetic.
- Timers in the pane ran normally while it was visible.

### M6 results

**M6-A. Negative: non-engaged trials are rejected and never promoted.** `?macros=trial&reflect=1`, fresh load,
no pointer or key input, trial id `expr-happy-then-expr-wink`.
- Natural companion runs: 4 runs, each scored −0.2 (`running` ×4), at +0 s, +17 s, +33 s, +44 s after the
  trial was injected. No run after that: the companion went to sleep (`INACTIVE_MS` 60 s) and the idle loop
  that starts macros stopped. This is the intended behaviour in `bot-companion.js`, not a fault.
- Completing the 8 runs needed 4 more non-engaged runs. They were recorded by calling `RLBrain.macros().run(id, -0.2, now)`
  directly (injected, not played by the companion). Result on run 8: `rejected`.
- Final state: `active` = none, trial removed. Probe during this test: trusted 0, synthetic 0.
- **Status: PASS for the sandbox rejection path (8 runs, mean −0.2). NOT PASS as a fully natural 8-run test:
  the companion cannot reach 8 non-engaged runs in one sleepless session.**

**M6-B. Synthetic pointer activity promotes a trial. (Finding, a validity problem.)**
`?macros=trial&reflect=1`, fresh load, trial injected, then `document.dispatchEvent(new PointerEvent('pointermove'))`
every 2 s.
- Probe: `synthetic` 60, `trusted` 0.
- Run log: `running` ×7, then `promoted` (version 1), 121 s after injection. Macro is now ACTIVE.
- The engagement signal (`bot-companion.js` `markActive` → `macroTouched`) does not check `event.isTrusted`.
  Any script on the page can therefore promote an untested macro. This is not a visitor signal.
- A later `none` run entry is logged when an ACTIVE macro finishes (`book.run` finds no trial). Harmless, but
  active runs are not recorded.
- **Status: FINDING. Engagement must require `isTrusted` (or be dropped for synthetic events) before trials
  can count as engaged. Not changed here.**

**M6-C. Persistence and retrieval after reload.** Continued from M6-B (ACTIVE macro present), then
navigate to `?macros=1&reflect=1` (full reload).
- After reload: `active` = [], `trials` = []. localStorage keys: `rl-bot-bandit`, `rl-bot-last-visit` only.
  IndexedDB `rl-bot` exists, but macros are not in it.
- Cause (verified by search): `MACRO_BOOK` is created fresh on every page load in `bot-brain.js`. The
  `memory.putMacro` / `scoreMacro` functions (`bot/memory.js`) have **no caller** in the page. The book's
  `toJSON`/`fromJSON` is not used for storage.
- Retrieval after reload: nothing to retrieve.
- **Status: FAIL. Macro persistence is not implemented, so the acceptance check cannot pass. Not fixed (testing pass).**

**M6-D. Sleep and autonomous learning (investigation, no behaviour changed).**
- Sleep pauses macro trials. Evidence: M6-A stalled after 4 runs when no input arrived (about 60 s after
  load). The companion's own idle loop is what starts macros, and sleep stops it. This matches the code comment.
- Autonomous learning continues without visitors, but only for negative outcomes. The first page session
  without interaction recorded `ANIM_Look_Around`, `ANIM_Blink`, `ANIM_Look_Left`, `ANIM_Head_Tilt`, and
  `EXPR_Happy`, each with outcome ≈ −0.5 (episode rows at visit 1 and visit 5). Positive learning needs
  engagement, so the bot learns "nothing happened" but not "a visitor liked it".
- Design decision needed (not made here): should trials pause during sleep (current) or run on autonomous
  time with a separate score? If autonomous learning is kept, its rows must not be scored as engagement.
  Recommended: document the rule in `new-feature/` before changing code.

### M7 results

**M7-A. End-to-end reflection on completed task experiences (positive).** `?macros=1&reflect=1`, real pipeline:
`RLBrain.choose(['EXPR_Sad'])` then `RLBrain.observe(-0.5, RLBrain.lastId())`, one choice per visit. Visits were
made distinct by setting `lastVisit` in localStorage back 31 min and reloading (test harness only; `GAP_MS` is 30 min).
- Note: the first attempts passed the option name to `observe`, which expects the numeric id. Those returned
  `false` and wrote no rows. They were discarded; only the correct calls are counted.
- Distinct visits with an `EXPR_Sad` row: 5, 6, 7, 8 after visit 8; 5–9 after visit 9.
- **Evidence gate, negative case (4 visits):** after visit 8, `review()` summary `store` 0, storedLessons []. Rejected as intended.
- **Store (5 visits):** after visit 9, lesson stored by the existing M3 path:
  `option_net|EXPR_Sad|unknown/unknown/return`, `status: hypothesis`, `polarity: -1`, `support: 5`, `visits: [5,6,7,8,9]`.
  On the next load `review()` reports `duplicate: 1`, so the M7 review sees it stored.
- **Retrieval and subsequent evaluation (visit 10):** `choose(['EXPR_Sad','EXPR_Happy'])` returned `EXPR_Happy`.
  The row has `arm: null` and `lessons: []`, so the lesson was not applied to that choice. Cause not determined.
  The lesson's trial counts are `{control: 0, treatment: 0}`, so `evaluate()` cannot confirm it (needs ≥30 per arm).
- **Status: PARTIAL. Lesson generation, evidence gate and storage are verified. Retrieval into a later choice
  is NOT demonstrated, and the holdout decision cannot be reached in this run.**

**M7-B. Negative: unsupported lesson is rejected.** `RLBotReflection.reviewProposals` on the stored episodes:
- Claim `EXPR_Wink`, `support: 50`, no rows → `unsupported`, recounted support 0. **PASS.**
- Claim `EXPR_Sad`, `support: 50`, 5 rows → `duplicate`, recounted support 5 (the claim is ignored). **PASS.**

### Verdicts (kept separate)

- **M6: PARTIAL (unchanged). Not complete.** Verified: rejection of non-engaged trials in a live page (with 4
  injected runs). Failed: persistence after reload (M6-C). Finding: synthetic events count as engagement (M6-B).
  Genuine visitor engagement not tested.
- **M7: PARTIAL (unchanged). Not complete.** Verified: evidence gate (4 visits rejected, 5 stored), unsupported
  claim rejected. Not verified: retrieval into a later choice, and holdout confirmation (M7-A).
  LLM reflection still blocked on the owner decision.

### Open items for the owner
1. Engagement must ignore untrusted (`isTrusted === false`) events before trials can promote (M6-B).
2. Macro persistence: wire `putMacro` / `scoreMacro` (or book `toJSON`/`fromJSON`) into storage (M6-C).
3. Decide whether trials pause during sleep and how autonomous (negative-only) learning is scored (M6-D).
4. Why the stored lesson was not applied at visit 10 (M7-A). Check the context key the live companion uses.
5. A natural, human-visitor test is still required for M6 (genuine engagement) and M7 (real visits).

---

## Blocker pass (2026-12-14, second): persistence, engagement gate, M7 retrieval

Scope: the pasted "resolve remaining integration blockers" task. Not committed, pushed, merged or deployed.
Sandbox-only: nothing changed for ordinary visitors. Trials still need `?macros=trial`.

### M6 changes

- **Persistence (was M6-C, FAIL).** `scripts/root/js/bot/memory.js`: `putMacroBook(state)` / `getMacroBook()`
  store the whole macro book (active, trials, previous) as one JSON record in the existing IndexedDB `meta` store
  under key `macroBook`. `scripts/root/js/bot/macros.js`: `createBook({ onChange })` calls `onChange` after
  every `propose`, `run` and `rollback`; a throwing `onChange` is caught. `scripts/root/js/bot-brain.js`:
  `saveMacroBook` writes through `onChange`; the stored book is read once at startup (`setTimeout 0`, then
  `fromJSON`); saves are suppressed until that read finishes, so a fresh page cannot overwrite stored state.
  `memory.putMacro/scoreMacro` are still unused by the page; the book blob replaces them as the storage path.
  Not changed: sandbox promotion rules, `PROMOTE_AT`/`TRIAL_RUNS` and rollback.
- **Engagement gate (was M6-B, FINDING).** `bot-companion.js` `markActive(e)` sets `macroTouched` only when
  `e.isTrusted === true`. `onPointerMove`, `onClick`, `pointerdown`, `keydown` and `scroll` pass the event.
  `RLCompanion.react()` calls `markActive()` with no event, so it no longer counts as engagement. Sleep and
  idle timing still respond to all activity, unchanged. `macros.js` exports `isEngagement(e)` (same rule),
  which the test checks. This is a gate on the trial signal, not proof of a human: a trusted event from a
  browser extension or an automation tool still counts.
- **Sleep / autonomous learning (M6-D).** Not changed. Design decision still needed (see open items).

### M6 tests (new: `scripts/tests/bot-m6-persistence.test.mjs`, 6 tests)

- Promoted macro survives a simulated reload: book1 promotes after 8 engaged runs, saved; book2 starts empty,
  `fromJSON(stored)`, `active()` true, `plan()` non-null. **PASS.**
- Trial run count (3 runs) survives reload. **PASS.**
- Invalid stored shape refused (`{nope:true}`, `null`, string). **PASS (negative).**
- Failing store (`put` throws): proposal and 8 trial runs still work in memory. **PASS (failure recovery).**
- Throwing `onChange` does not break `propose`. **PASS (failure recovery).**
- `isEngagement`: trusted yes; `isTrusted:false`, no event, and event without `isTrusted` no. **PASS (negative).**

### M7 tests (same file, 3 tests, unit level)

- Stored lesson `option_net|EXPR_Sad|unknown/unknown/return` (hypothesis) applies to a return-visit choice
  of `[EXPR_Sad, EXPR_Happy]`: `appliedLessons` returns its key; `priorsFor` gives a negative prior on
  EXPR_Sad only. **PASS.**
- Same lesson does not apply on a `first` visit or when its option is absent. **PASS (negative).**
- Refuted lesson is never applied and gives no prior. **PASS (negative).**

### Full suite

`node --test scripts/tests/bot-*.test.mjs` → **163 pass, 0 fail** (includes the 9 new tests).
`node --check` passes on `bot-brain.js`, `bot-companion.js`, `bot/macros.js`, `bot/memory.js`.

### What was NOT verified (be explicit)

- **No browser re-run in this pass.** The reload test is a simulated reload through the same storage
  adapter, not a page reload. The live persistence check (promote, reload the page, retrieve) must be
  repeated in the browser before M6 can be called COMPLETE.
- **Genuine visitor engagement not tested.** The gate is verified by unit tests only; no human visitor.
- **M7 live root cause at visit 10 not determined.** Code reading: `choose()` applies lessons only when
  `lessonCache` is loaded, and it is filled by an async `memory.lessons()` at startup. The earlier probe
  called `choose()` soon after load, so the race is a likely cause, but this is a hypothesis, not a
  confirmed cause. The fix would be to await the cache or retry the lesson lookup; not changed here.
- **M7 holdout is not reached.** `evaluate()` needs ≥30 samples per arm; the visit-10 row had `arm: null`,
  so the stored lesson has zero trials. No live holdout evidence exists. Unit tests cover retrieval only.
- **LLM reflection** is still blocked on the owner decision.

### Open items for the owner (unchanged, plus one)

1. Sleep policy: should trials pause during sleep, and how is autonomous (negative-only) learning scored?
   Decision needed before any change; not made here.
2. Whether `isTrusted` is enough, or a stronger engagement rule is wanted (e.g., require a real pointer type
   or a time window). Current rule is the minimum that excludes scripts.
3. Confirm the lesson-cache race hypothesis in the browser (await `memory.lessons()` before the first
   `choose()` and check the row's `arm`/`lessons` fields).
4. Natural human-visitor test for M6 (engagement) and M7 (real visits).

### Final status

- **M6: PARTIAL.** Persistence and the engagement gate are implemented and unit-verified. Browser reload
  verification, genuine engagement, and the sleep decision are still open.
- **M7: PARTIAL.** Retrieval and eligibility are unit-verified. The live visit-10 failure has a probable
  cause that is not confirmed, and no holdout evidence exists. Learning transfer is NOT demonstrated.
