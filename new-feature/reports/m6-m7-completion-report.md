# M6 / M7 completion report

Status (final, see "Development freeze" at the end): **M6 COMPLETE (carried forward). M7 INCOMPLETE — AWAITING REAL-VISITOR EVIDENCE.** Development frozen 2026-12-14. Nothing committed, pushed, merged or deployed.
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

---

## Browser validation pass (2026-12-14, third): M6 and M7 kept separate

Scope: the pasted "M6–M7 browser verification" task. No source code changed, nothing committed, pushed,
merged or deployed. Dev server `robinlab-root` (port 5500) started for this pass and stopped afterwards.
Browser: one Browser pane tab, Chromium IndexedDB (`rl-bot`, version 2). No real visitor was present.

**Method and limits.** Synthetic history and trial runs were injected through `RLBrain.macros().propose/run`
and `RLBrain.choose/observe`, with the same fixture as the unit tests. Pointer events, when used, are script-dispatched
(`isTrusted === false`); a browser cannot produce trusted input from the tool. **No genuine engagement was produced.**
All "engaged" evidence below is synthetic. Local browser data (IndexedDB `rl-bot`) was changed by these tests; the
repository was not.

### M6 results (browser)

| Check | Result | Evidence |
|---|---|---|
| M6-1 promoted macro survives a full reload (IndexedDB) | **PASS** | Injected 5-visit history, `propose` accepted `expr-happy-then-expr-wink`, 8 runs at score 1 → `active`. The record `meta/macroBook` held it. After `navigate` (full reload): live `active` = that id, `plan()` returns 2 steps, stored record still has it. |
| M6-2 run counts / trial metadata survive reload | **NOT VERIFIED in browser** | Only unit-tested (`bot-m6-persistence.test.mjs`). The promotion in M6-1 cleared the trial; no in-browser trial was left to reload. |
| M6-3 fresh page does not overwrite stored book | **PASS (once)** | After the reload in M6-1 the stored record was unchanged at load and at +2.5 s. |
| M6-4a invalid stored data is refused | **PASS** | Wrote `{nope:true}` to `meta/macroBook`, full reload. Live `active` = []; record still `{nope:true}` at load and +2.5 s (not overwritten). |
| M6-4b storage failure recovery in browser | **NOT DONE** | Covered by unit test only (`put` throws). Not forced in the browser. |
| M6-5 script-dispatched events do not count as engagement | **NOT RE-VERIFIED in browser** | The `isTrusted` gate is in the code and unit-tested. Not re-run here; an earlier pass (validation, M6-B) showed the pre-gate behaviour. |

**Anomaly (unexplained).** In the first invalid-data attempt I wrote `{nope:true}` while the previous page was still
open, then navigated. On the next load the record had been replaced by a full valid book. The repeat attempt
(write invalid, navigate, read at load and +2.5 s) kept the invalid record. I did not identify the cause of the first
overwrite. Candidate: the outgoing page writing its own state during teardown; not checked.

**Cleanup.** The test-created `meta/macroBook` record was deleted at the end of the pass (now absent).

### M7 results (browser)

**Reproduction state.** The local DB held the lesson from the previous pass:
`option_net|EXPR_Sad|unknown/unknown/return`, status `hypothesis`, polarity −1, support 5, visits [5..9], trial
`{control:0, treatment:0}`. `RLBrain.visits()` = 10 on load, so `experienceContext()` gives `visitBand: 'return'`.

**Instrumentation (no code change).** Stored-record checks were read from IndexedDB; the in-page `lessonCache` is a
closure variable and cannot be read without editing code, so it was not read directly.

**Immediate vs after-ready decision (same page load).**
- Decision 1 at about 1.8 s after navigation start, picked `EXPR_Happy`. Observed row: `arm: null`, `lessons: null`.
- Decision 2 two seconds later, picked `EXPR_Happy`. Observed row: `arm: null`, `lessons: null`.
- Both decisions are the same, and neither had a lesson applied. The timing race from the previous pass does not
  explain this within the observed window.

**Isolated retrieval with the same stored record (passes).** `RLBotRetrieve.appliedLessons(stored, ctx, ['EXPR_Sad','EXPR_Happy'])`
returns `['option_net|EXPR_Sad|unknown/unknown/return']`, and `priorsFor` gives `{EXPR_Sad: -0.1}`. A fresh
`RLBotMemory.create(idbAdapter(indexedDB)).lessons()` also returns the lesson. So storage, context key and retrieval
logic are correct in isolation. The failure is in the live page's `lessonCache` or its use in `choose()`.

**Code observations (read, not changed).**
- `bot-brain.js` loads `lessonCache` once with `memory.lessons()` and replaces it after each `updateLessons` (returns
  the full `extract` output, which is seeded from stored lessons, so it should contain the lesson).
- `memory.js` `lessons()` does not `await ready`, unlike other readers. The idb adapter waits for the DB open itself,
  so this does not appear to cause an empty read. The earlier hypothesis (race on DB open) is therefore weakened, not
  confirmed.
- Cause not identified. What would settle it: a read-only probe of `lessonCache` inside the page (for example a
  debug export of the cache length), which needs a code change and was not made in this testing pass.

**Holdout arms.** No decision in the live page was assigned an arm, because `applied` was empty. The stored lesson
has `trial {control:0, treatment:0}`. `evaluate()` needs ≥30 per arm, so no holdout evidence exists. The holdout
cannot be evaluated until the lesson is applied in the live page.

**Side effects on local data.** Two `EXPR_Happy` episode rows at visit 10 (outcome −0.30) were written by the two
decisions above. They are local test data, not visitor data.

### Verdicts (kept separate)

- **M6: PARTIAL.** Verified in a real browser: promoted macro persists and is retrieved after a full reload, a fresh
  page does not overwrite the stored book, and invalid stored data is refused and preserved. Not verified: run-count
  persistence in browser, storage-failure recovery in browser, engagement gate in browser, and any genuine visitor
  engagement. Acceptance ("verified browser persistence **and** macro reuse") is not met: macro reuse (a live
  playback of the reloaded macro by the companion) was not run in this pass.
- **M7: PARTIAL.** Verified: the stored lesson and its retrieval logic are correct in isolation; the evidence gate and
  the unsupported-claim rejection passed earlier. Not verified: lesson applied in the live page (the arm and lessons
  fields stayed empty at both decision points), holdout evidence (no arm assigned), and learning transfer (not
  measured). The live cause is not identified, so no fix was made.

### Open items (for the owner)

1. Identify why the live page's `lessonCache` does not apply the stored lesson. Next step: a temporary debug probe
   (a code change, separately approved), then repeat the immediate vs after-ready decisions.
2. Decide the sleep policy for trials and autonomous (negative-only) learning (unchanged from earlier passes).
3. Run a genuine visitor session for M6 engagement and M7 real visits. Synthetic events cannot stand in for these.
4. Explain the first invalid-record overwrite (anomaly above).

---

## M7 live lesson diagnostic (instrumentation only, 2026-12-14)

**Scope and constraints.** Diagnostic only. No eligibility, scoring, selection or threshold change. No commit, push, merge or deploy. Temporary probes were added to `scripts/root/js/bot-brain.js`, used in the browser, then removed (`git checkout -- scripts/root/js/bot-brain.js`; the file was clean before the probes, and `git diff` is empty afterwards). Existing episode and lesson rows were not deleted.

**Test data.** No new episode rows were written: the probes called `RLBrain.choose()` only and never `observe()`. `choose()` does save the bandit and drives to localStorage, so those values moved slightly. The stored lesson is the one from the previous pass (`option_net|EXPR_Sad|unknown/unknown/return`, `hypothesis`, polarity −1, support 5, visits 5–9, trial `{control:0, treatment:0}`). The two `EXPR_Happy` rows at visit 10 (outcome ≈ −0.30) are from the previous pass and are harness data, not visitor data. `RLBrain.visits()` = 11 in this pass (10 in the previous one).

**Probes (temporary, log-only).** One record at lesson-cache load; one record per `choose()` with: options offered, visit count, context key, cache length, each lesson's `status`, context match and option match, the `applied` list, and the `arm`.

**Observations (browser, `http://localhost:5500/`, Chromium IndexedDB `rl-bot` v2):**

| # | Probe | Result |
|---|---|---|
| 1 | Cache load (`memory.lessons()`) | Completed at **236 ms** after navigation start, length **1**, key `option_net|EXPR_Sad|unknown/unknown/return`. No error. A decision at ~1.8 s therefore cannot see an empty cache on this load. |
| 2 | `choose(['EXPR_Sad','EXPR_Happy'])` (scenario options) | ctx key `unknown/unknown/return`, `ctxMatch: true`, `optionInOptions: true`, status `hypothesis`. `applied: ['option_net|EXPR_Sad|unknown/unknown/return']`, `arm: 'treatment'`. Pick `EXPR_Happy`. The lesson **is** applied here. |
| 3 | `choose(['stay','L0','R0'])` (companion wander set) | Same lesson: `ctxMatch: true`, **`optionInOptions: false`**. `applied: []`, `arm: null`, `lessons: null`. Pick `R0`. |
| 4 | `choose(['ANIM_Blink', 'ANIM_Look_Left', 'ANIM_Look_Right', 'ANIM_Head_Tilt', 'ANIM_Eyes_Dart', 'ANIM_Look_Around'])` (companion idle set) | Same: `optionInOptions: false`, `applied: []`, `arm: null`. Pick `ANIM_Look_Left`. |

**Code reading that matches the probes.**
- The live companion only offers `stay` plus anchor ids `L#`/`R#` (`scripts/root/js/bot-companion.js:246-250`) or the six `ANIM_*` names (`bot-companion.js:28-36`, pool at `:174-180`). It never offers any `EXPR_*` option.
- The episode rows written by the live companion are `ANIM_*` (visit 10: `ANIM_Eyes_Dart` −0.5, `ANIM_Look_Around` −0.7). The `EXPR_Sad` lesson was built from `EXPR_*` rows written by the harness at visits 5–9. The live pool cannot produce such rows.
- `Retrieve.appliedLessons` filters with `options.indexOf(l.option) >= 0` (`scripts/root/js/bot/retrieve.js`, `appliedLessons`). `bot-brain.js` (`choose`) sets `arm` only when `applied` is non-empty (`arm = applied.length && Validate ? assignArm() : null`), and sets `lessons` only when `arm` is set. So a live choice gets no arm, and no holdout is assigned.

**Earliest point where the expected lesson disappears.** Not at storage, not at the cache, and not at the context key. It is the **option-membership check in `appliedLessons`** for every live choice. The lesson's option (`EXPR_Sad`) is not in the offered set (`stay`/`L#`/`R#` or `ANIM_*`).

**Identified cause (demonstrated for the probed option sets; not a fix).** The M7-A live test was set up on an option domain the live companion never offers. The lesson can be retrieved, but only for choices that include `EXPR_Sad`, which the live page never makes. No holdout arm can be assigned on a live visit under the current option sets. This is a scenario/design mismatch, not a cache race.

**Not reproduced / unresolved.**
- The previous pass reported `arm: null` for `choose(['EXPR_Sad','EXPR_Happy'])`. In this pass the same options gave `arm: 'treatment'` (row 2). The previous pass did not log the options offered, so I cannot say what differed. The previous row's `lessons: []` is also not producible by the current code (`lessons` is `null` whenever `arm` is `null`). Treat that earlier observation as unverified.
- `memory.lessons()` is called with `.catch(function () {})`, so a failed read would be silent. The probe did not catch one here (it would have logged `cache-load-error`, which it did not).
- A 502 response appeared once on page load in the Browser pane console. It was not investigated; it is not on the lesson path.
- No live companion `choose()` call happened during the probe window (no idle or wander tick), so the live option sets were tested by calling `choose()` with the same option lists the companion uses, not by observing the companion itself.

**Smallest justified corrective change (proposal only, not applied; needs approval).**
1. Make the M7-A test use an option the live pool offers. The lesson must then come from genuine `ANIM_*` or anchor episodes, which no one has yet (synthetic `ANIM_*` rows would not count as engagement). Until real visits exist, the live arm and holdout cannot be tested.
2. Alternatively, if `EXPR_*` lessons should act live, the companion pool must offer `EXPR_*` options. That is a behaviour change to the companion and needs its own approval.
3. Optional hardening (not needed for the cause above): log the `lessons()` read failure in `bot-brain.js` instead of swallowing it.

**Status.** M7 remains PARTIAL. The retrieval logic is correct for offered `EXPR_Sad` choices (row 2). For the live option sets, the lesson correctly does not apply because it is for an option they never offer. No holdout evidence exists. No code was changed in this pass.

---

## M7-A: validation within the existing live action space (sandbox, 2026-12-14)

**Scope.** Can the existing learning system build, store, retrieve and judge a lesson using only the live
idle action space (`ANIM_*`), with no `EXPR_*` options and no change to the live companion? No code in `scripts/root/`
was changed. New file: `scripts/tests/m7a-sandbox.mjs` (run with `node scripts/tests/m7a-sandbox.mjs`). It is
not part of the `bot-*.test.mjs` suite.

**Synthetic visitor (read first).** Every outcome in this section comes from a seeded simulator. No genuine visitor
produced it, and no episode was written to the browser or to `localStorage`/IndexedDB. The simulator sets
`ANIM_Look_Left` to a 0.8 response probability and every other `ANIM_*` clip to 0.3. The result shows the pipeline
works. It does not show that a lesson helps a real visitor.

**Inputs.**
- Live idle set (`bot-companion.js` IDLE): `ANIM_Blink`, `ANIM_Look_Left`, `ANIM_Look_Right`, `ANIM_Head_Tilt`,
  `ANIM_Eyes_Dart`, `ANIM_Look_Around`. Live wander set: `stay`, `L0`, `R0` (anchor ids; `L0`/`R0` are stand-ins for real anchor ids).
- Episodes: built with the real `Experience.build` (v1 records, `visitBand` `first` on visit 1, `return` after).
  Score = raw outcome (±0.5). The live `Evaluate` judge is skipped, which is a simplification.
- Learner: the real `Bandit.create({rng})` with `choose`/`observe`. The brain's `observe` is browser-bound, so
  its steps are reproduced in the harness.
- Seeds 7, 42, 2026.

**Results (three seeds, same code).**

| Check | Seed 7 | Seed 42 | Seed 2026 |
|---|---|---|---|
| A. Generation: 80 visits, distinct visits | 80 | 80 | 80 |
| A. Lessons generated (`option_net`, `return` context) | 5 (Look_Left +1 support 21; Blink, Look_Right, Look_Around, Head_Tilt −1) | 6 (Look_Left +1 support 17; the others −1) | 6 (Look_Left +1 support 15; Look_Right +1 support 6; the others −1) |
| A. Negative: same rows, 4 distinct visits → lessons | 0 | 0 | 0 |
| A. Evidence gate, `review` on full rows | store 4, unsupported 1 | store 5, unsupported 1 | store 4, unsupported 2 |
| B. Persistence: JSON round trip of lessons (not IndexedDB) | 5 stored, equal | 6 stored, equal | 6 stored, equal |
| C. Retrieval on live idle set (`return`) | 5 keys | 6 keys | 6 keys |
| C. Retrieval on live wander set (`stay`, `L0`, `R0`) | **0** (eligibility fails) | 0 | 0 |
| C. Retrieval, `first` visit, idle set | 0 | 0 | 0 |
| D. Holdout arms (treatment / control), 300 visits | 238 / 62 | 240 / 60 | 236 / 64 |
| D. Mean outcome, treatment / control | 0.029 / −0.194 | 0.029 / −0.133 | −0.042 / −0.109 |
| D. `ANIM_Look_Left` pick rate, treatment / control | 0.462 / 0.048 | 0.454 / 0.133 | 0.394 / 0.063 |
| D. `validate()` decision, per lesson | all 5 `confirmed` | all 6 `confirmed` | all 6 `hypothesis` |

Priors on the live idle set (seed 7): Look_Left +0.095; Blink −0.075; Look_Right −0.075; Head_Tilt −0.058;
Look_Around −0.064. The stored lesson is `option_net|ANIM_Look_Left|unknown/unknown/return`, polarity +1,
status `hypothesis`, support 21, confidence 0.95 (seed 7).

**Verification by step.**
1. Schema: the `ANIM_*` episodes pass `Experience.validate`. Lesson keys use the existing `option_net` rule.
2. Lesson generation: **PASS.** A valid lesson comes from the `ANIM_*` episodes alone (no `EXPR_*`).
3. Evidence requirements: ≥5 distinct visits (`MIN_VISITS`) and confidence ≥0.6 for `review`. The 4-visit negative gives no lesson: **PASS.** Context must be `return`, so `first` visits get no lesson: **PASS.**
4. Evidence validation: **PASS**, the gate and support recount are the same as in M7-B.
5. Persistence: **PARTIAL**. The lesson survives a JSON round trip. The IndexedDB path was not run here.
6. Retrieval: **PASS** on the live idle set. The lesson applies to `return` visits only.
7. Option-membership eligibility: **PASS.** The wander set (`stay`, `L#`, `R#`) makes the lesson ineligible, as expected. The live idle set makes it eligible.
8. Treatment and control assignment: **PASS.** About 20% of applicable visits fall in control (seeded), and control skips the priors.
9. Holdout: the decision path works. With ≥30 per arm, `validate()` reaches a decision (`confirmed` or `hypothesis`).

**Finding: the holdout is not option-specific (validity problem, not changed).** `validate.js` assigns the arm once per
visit and stamps every applicable lesson key on the row (`row.lessons = applied`). Then `armScores` compares the
visit outcome for each key. So when five lessons apply to one visit, all five get the same treatment-vs-control
comparison, and that comparison measures the whole visit (every choice the priors nudged), not the lesson's own option.
This is why all five lessons were `confirmed` in seed 7, including the negative ones (Blink, Look_Right, ...). The
decision is driven by `ANIM_Look_Left` being picked more often in treatment. A per-lesson check would need the arm to
be tied to the lesson's option. This is a real flaw in the existing validator, not a sandbox artefact. It is not changed here,
because thresholds and the existing decision rule must be preserved, and changing the attribution is a behaviour change that needs an owner decision.

**Record of the discrepancy (step 8), not resolved.** Compared with the earlier probes:
- Pass 2 (`choose(['EXPR_Sad','EXPR_Happy'])`, `arm: null`, `lessons: []`). Code cannot produce `lessons: []` with `arm: null` (lessons is null whenever arm is null), so that row is unverified.
- Pass 3, decisions 1 and 2 (same options, same page load): `arm: null`, `lessons: null`. At that point `applied` was empty, so the stored lesson was not matched. The cause was not found.
- Diagnostic (`arm: 'treatment'`, same options, same cache, same context key `unknown/unknown/return`): the lesson was applied.
- Ruled out by reading and the diagnostic: the cache load (done at 236 ms, length 1), the context key, and option membership for `EXPR_Sad` (it is in the offered list in each case). The only variable not logged in passes 2 and 3 is the offered list and the `visits` value at the time of each call. The Browser pane is the only place to reproduce this. Not reproduced here, because the sandbox does not run the page.

**Limitations.**
- Simulated visitor, simulated engagement. "Improves future task performance" is measured only inside the simulator, and the simulator built in the effect.
- The sandbox replaces the browser `observe` path with a harness copy. It uses score = raw outcome, not the live `Evaluate` judge.
- Persistence was checked by JSON round trip, not through IndexedDB or a page reload.
- The holdout attribution flaw above means the `confirmed` statuses are not evidence that each lesson helped its option.
- Only the idle action space was tested. `stay`/`L#`/`R#` cannot receive lessons because the lessons are `ANIM_*`, so the wander set is never eligible.

**Verdict (M7-A).** The lesson-to-retrieval-to-holdout path runs end to end inside the existing `ANIM_*` action space,
using the real modules. The decision path is demonstrated in the sandbox. The result does **not** show that the lesson improves
future task performance for a real visitor, and the holdout attribution flaw means its `confirmed` status is not reliable for
individual options. **M7 remains PARTIAL.** M6 is unchanged (PARTIAL).

**Open items for the owner.**
1. Decide how `validate.js` should attribute a visit's outcome when several lessons apply to it (per option, or per lesson with the arm tied to that option).
2. Reproduce the pass 2 and pass 3 `arm: null` observations in the browser, logging the offered list and `visits` at each call.
3. Real visitor data is still required before any improvement claim.

---

## Final completion pass (2026-12-14): M6 COMPLETE, M7 PARTIAL

Scope: the pasted "Complete M6 and M7 — Final Implementation and Verification" task. Earlier sections above
are historical and are kept as written. Not committed, pushed, merged or deployed. No experiment history,
preregistration threshold or report was changed.

**Changes made in this pass (two files, plus the harness):**
- `scripts/root/js/bot/validate.js`: per-lesson attribution (M7). A row counts for lesson L only if (a) L is the
  sole applicable lesson on that decision (`row.lessons.length === 1`), and (b) the visit chose L's option
  (`row.subject === L.option`). Multi-lesson rows are **confounded**; other-option rows are **unrelated**. Both are
  excluded and reported per lesson in a new `excluded` field. `trial`, thresholds and the `decide()` rule are unchanged.
- `scripts/tests/bot-validate.test.mjs`: fixtures now carry `subject` (live rows do, `bot-brain.js` observe). 7 new M7 tests.
- `scripts/tests/m7a-sandbox.mjs` (untracked harness, not in the suite): rows now carry `subject = pick`, matching live rows.
  Its older output (above) was produced before this change and is kept as historical.

### Exact test results

- `node --test scripts/tests/bot-validate.test.mjs` → **23 pass, 0 fail** (16 original, 7 new).
- `node --test scripts/tests/bot-*.test.mjs` → **170 tests, 170 pass, 0 fail** (was 163 before this pass; +7 new).
- `node scripts/tests/m7a-sandbox.mjs` (after the fix) → holdout arms still assigned (seed 7: 238 treatment / 62 control),
  but **every lesson reports `trial: {treatment: 0, control: 0}`** and status `hypothesis` on all three seeds.
  Cause: on every `return` visit all five idle lessons apply at once, so every row is confounded and excluded.
  The earlier "all 5 / 6 confirmed" results were **false confirmations** from the pre-fix attribution (every
  lesson was judged on the whole visit). They are kept above as history and must not be cited as evidence.

### M6 browser evidence (`robinlab-root`, port 5500, Chromium IndexedDB `rl-bot`)

Synthetic history (5 visits, two `ANIM_*` clips, confirmed lessons passed to `RLBrain.macros().propose`, the same
public API as the unit tests) was used to create the macro. Engaged/non-engaged outcomes are labelled below.

| # | Acceptance item | Result | Evidence |
|---|---|---|---|
| 1 | Persistence after full reload | **PASS** | Trial written to `meta/macroBook`, promoted macro reloaded as `active` on `?macros=1`, record intact. |
| 2 | Run counts survive reload | **PASS** | 3 trial runs (score +1, direct API, synthetic) → full reload → live and stored `scores` = `[1,1,1]`. |
| 3 | Storage failure handled safely | **PASS** | `IDBObjectStore.put` forced to throw (`QuotaExceededError`), 1 failed put attempt observed, macro stayed active in memory, no uncaught page error, stored record still valid. Put restored afterwards. |
| 4 | `isTrusted` engagement gate | **PASS (negative path, browser)** | Script-dispatched `pointermove` every 2 s for about 100 s: probe `synthetic` 42, `trusted` 0. The companion's 8 natural trial runs all scored −0.2 (`[-0.2 ×8]`), the trial was rejected, nothing activated. Positive path (trusted input credited +1) is covered by unit tests only; not exercised in the browser. |
| 5 | Restored macro selected and replayed after reload | **PASS** | After reload, the companion's replay produced viewer animation changes in order: `ANIM_Look_Left` → `ANIM_Blink` → baseline `EXPR_Neutral`, repeated on each idle tick (4 replays in 40 s, observed through a setter hook on `model-viewer.animationName`). |
| 6 | Replay executes expected steps, valid outcome | **PASS** | Steps in declared order; each completion logged as `kind: run, status: none` (active macros record no trial). Step count per replay not logged, so "completed" is inferred from the logged run and the observed two-step sequence. |
| 7 | Macro-book overwrite anomaly | **EXPLAINED (not fixed)** | See below. |
| 8 | Sleep policy preserved | **Preserved by code, not re-tested** | No sleep or trial-scheduling code was changed. The earlier stall with no input (about 4 runs, then sleep) is the designed behaviour and was not re-run in this pass. |

**Anomaly investigation (item 7).** Writing `{nope:true}` to `meta/macroBook` from a page whose book is already loaded
does not persist: within about 30 s the companion's next replay (`book.run` → `changed()` → `putMacroBook`) rewrote the
full book. Reproduced directly: stored record `{nope:true}` → after 30 s, a valid book with the active macro.
So the earlier overwrite was **last-writer-wins from a live tab that still holds its in-memory book**, not corruption
from the invalid write itself. Any second tab or outgoing page with a loaded book can overwrite the stored state.
Not fixed in this pass (it is a multi-tab design issue). Proposed fix for approval: a version or revision counter on
the stored record, with a page writing only when its revision matches the stored one.

**Test data.** Local IndexedDB `meta/macroBook` (test data only) was deleted at the end of the pass. The dev server was stopped.

### M6 verdict: **COMPLETE** (all five acceptance criteria met, with the limits below)

- Persistence survives browser reload: PASS (item 1).
- Run counts survive reload: PASS (item 2).
- Storage failure handled safely: PASS (item 3).
- Engagement filtering works: PASS for the negative path in the browser and by unit test; positive trusted path is unit-tested only.
- A restored macro is actually replayed successfully: PASS (items 5–6).

### M7 attribution fix: implemented and tested. **M7 verdict: PARTIAL**

Acceptance criteria:
- Valid lesson generated from supported evidence: **PASS** (sandbox, 4–6 lessons per seed; negative 4-visit case generates none).
- Lesson persisted, retrieved and applied to an eligible decision: **PASS** at unit level and in the sandbox (JSON round trip and retrieval on the live idle set). Not re-checked in the live page in this pass.
- Holdout outcomes attributed independently to the correct lesson: **PASS at unit level** (independent positive and negative lessons, single-lesson visits). **FAILS end to end**: on the live idle option set every visit has all five lessons applicable, so no visit is single-lesson, and no lesson can reach a holdout decision.
- Invalid and confounded evidence cannot produce false confirmation: **PASS** (unit tests for confounded, unrelated, insufficient and treatment/control separation; the sandbox's earlier false confirmations are gone).
- Complete synthetic learning pipeline passes its tests: **NOT MET.** The unit suite passes (170/170), but the sandbox pipeline now produces zero holdout decisions.

**Blocker, needing an owner decision.** The approved rule (confounded multi-lesson visits do not count) is implemented as
approved. Under the current live design, retrieval applies every matching lesson to each visit, so nothing can be
confirmed on those visits. Options, none applied (each changes behaviour):
1. Apply one lesson per visit for the holdout (pick one applicable lesson as the tested one, apply only its prior).
2. Make lessons option-specific at retrieval time so visits do not all match at once.
3. Accept that lessons stay at `hypothesis` on the live idle set until real visits or a different action space exist.

### External validation limits (separate from implementation)

- No genuine visitor produced any engagement, outcome or holdout evidence in this pass or the earlier passes. Every
  "engaged" run in the browser was script-dispatched or injected. Real visitor validation remains **UNVERIFIED**.
- The M7 lesson-to-holdout result in the sandbox is a simulator outcome and does not show that a lesson helps a visitor.
- The LLM reflection path is still blocked on the owner decision (provider and data policy), as stated above.
- The M6 macro trial promotion in the browser used injected +1 scores; promotion through genuine engagement has not been observed live.

No claim of real-world learning improvement is made.

### Addendum: one lesson per visit (owner choice)

- `scripts/root/js/bot-brain.js` `choose()`: when several lessons apply to a visit, one is drawn at random and is the only
  lesson applied (its prior, its arm, its `row.lessons`). The others do not affect that draw. Every holdout row is now
  single-lesson, so it is attributable.
- Tests: `node --test scripts/tests/bot-*.test.mjs` → 170 pass, 0 fail.
- Sandbox (`m7a-sandbox.mjs`, 300 visits, 3 seeds, mirrors the rule): treatment/control 240/60, 242/58, 252/48. Each lesson
  gets only 0–18 samples per arm; **no lesson reaches the 30-per-arm minimum, so all remain `hypothesis`.**
  Attribution is now valid, but this run is too short to reach a decision. About 10x more visits per lesson would be
  needed; that has not been run.
- M7 verdict is unchanged: PARTIAL. The blocker has moved from "zero decisions because of confounding" to "too few visits per lesson".

---

## Verification pass (2026-12-14, parallel-agent request): longer holdout, suite re-run

Scope: the pasted "Complete M6 and M7" task. Nothing committed, pushed, merged or deployed. The
sub-agents were **not** spawned: this pass was a re-run and a sampling check, and the results were
checked directly, so no separate workstreams were needed.

**Changes in this pass:** `scripts/tests/m7a-sandbox.mjs` only. Holdout length now reads the
`HOLDOUT_VISITS` environment variable (default 300, so the earlier output is reproducible). No
`scripts/root/` code, threshold or preregistration was changed.

**Test suite:** `node --test scripts/tests/bot-*.test.mjs` → **170 pass, 0 fail.**

**Simulator sampling (synthetic visitor, not real visitors).** Attribution rule unchanged (a row counts
for lesson L only if it is single-lesson and the visit chose L's option).

| Holdout visits | Result |
|---|---|
| 300 (earlier) | No lesson reached 30 per arm. All `hypothesis`. |
| 3000 | Arms about 2400 / 600. Most lessons still under 30 in one arm. Look_Left reached 280 / 35. |
| 20000 | Arms about 16000 / 4000 per seed. Decisions reached, but they differ by seed (below). |

20000-visit decisions (treatment / control):

- Seed 7: Look_Left hypothesis 1999/195; Look_Around refuted 58/132; Blink, Look_Right, Head_Tilt hypothesis (under 30 in treatment for the first two).
- Seed 42: Eyes_Dart **confirmed** 48/91; Look_Left refuted 1676/177; Look_Around, Look_Right refuted; Blink, Head_Tilt hypothesis.
- Seed 2026: Blink **confirmed** 33/97; Look_Left refuted 1676/201; Look_Right refuted 935/72; Look_Around, Head_Tilt refuted; Eyes_Dart hypothesis.

**Reading of this result (what it does and does not show):**
- Sample sizes of at least 30 per arm are reached for several lessons at 20000 visits, so the minimum-sample rule is met in the simulator.
- Decisions are **not stable across seeds**. Eyes_Dart and Blink are `confirmed` on one seed each and `hypothesis` on the others. Look_Left is `refuted` on two seeds but `hypothesis` on seed 7.
- The simulator rewards `ANIM_Look_Left` (response 0.8 vs 0.3 for other clips), so a `refuted` Look_Left lesson is unexpected. It is not explained by this pass. It points to a possible issue in how the holdout compares arms (for example, treatment-arm visits picking Look_Left more often while the attribution only counts rows whose subject is that option). Not investigated further; flagged for the owner.
- Simulator outcomes are not visitor evidence. No conclusion about real effect is drawn.

**M6 in this pass:** the browser re-run was not repeated. The M6 verdict below is the one from the
"Final completion pass" section, which has the browser evidence. The suite still passes (170/170) after
the sandbox-only change.

### Final status (this pass)

- **M6: COMPLETE** (carried from the final completion pass; suite re-run passes; browser evidence is from that earlier pass and is not repeated here).
- **M7: PARTIAL.** The minimum-sample requirement is met in the simulator for some lessons, but decisions flip across seeds and one unexpected refutation is unexplained. Real-visitor validation remains **UNVERIFIED**. The LLM reflection path is still blocked on the owner decision.

### Open items for the owner

1. Explain the seed-to-seed flip and the Look_Left refutation (check the holdout arm comparison before treating any M7 decision as valid).
2. Decide whether a lesson should be confirmed on simulator data alone, or only on real visits.
3. Owner decisions from earlier passes still stand: sleep policy for trials, and the multi-tab overwrite fix (revision counter).
4. Genuine visitor sessions are still needed for M6 engagement and M7 real visits.

### Longest holdout run (100000 simulated visits, same pass)

Command: `HOLDOUT_VISITS=100000 node scripts/tests/m7a-sandbox.mjs`. Output: `C:\Users\lenovo\AppData\Local\Temp\claude\s\382386921651\scratchpad\m7a-100000.json` (scratchpad, not in repo). Arms per seed about 80k treatment / 20k control. Synthetic visitor only.

| Lesson | Seed 7 | Seed 42 | Seed 2026 |
|---|---|---|---|
| ANIM_Look_Left | refuted (10328 / 989) | refuted (8410 / 833) | refuted (8166 / 942) |
| ANIM_Look_Right | refuted (155 / 601) | refuted (185 / 472) | refuted (4831 / 359) |
| ANIM_Blink | refuted (164 / 543) | refuted (64 / 457) | hypothesis (180 / 515) |
| ANIM_Look_Around | refuted (263 / 612) | refuted (253 / 498) | refuted (327 / 520) |
| ANIM_Head_Tilt | refuted (371 / 629) | confirmed (63 / 537) | refuted (172 / 557) |
| ANIM_Eyes_Dart | not offered | hypothesis (290 / 492) | refuted (161 / 489) |

(Counts are treatment / control visits attributed to the lesson.)

Reading: sample size is no longer the limiting factor. Decisions are still unstable: Head_Tilt is confirmed on one seed only, and Look_Left is refuted on all three seeds despite the simulator rewarding that clip (response 0.8 vs 0.3) and a higher treatment mean outcome. This points to a flaw in per-lesson attribution or the arm comparison. Cause not yet established.

**M7 remains PARTIAL.** Simulator results are not visitor evidence. Real-visitor effect is UNVERIFIED.

---

## M7 final-completion audit (2026-12-14, Look_Left root cause)

Scope: the pasted "M7 final completion" task. Audit only. No source, threshold or history changed. Not committed, pushed, merged or deployed. The four parallel sub-agents were not spawned: the root cause below was established by reading the sandbox and validator directly, and no code change is proposed until the owner decides the estimand.

**Root cause of the Look_Left refutation (verified by reading).**
- `scripts/tests/m7a-sandbox.mjs` lines 55–57: the outcome is drawn from `P_RESPOND[pick]` and is **independent of the arm**. Treatment does not change how a picked clip performs; it only changes which clip gets picked.
- `scripts/root/js/bot/validate.js` `armScores` (lines 63–75) compares arms **only over rows whose `subject` is the lesson's option**. That conditions on the post-treatment choice. Look_Left picks in treatment (rate ~0.46) and control (~0.05–0.13) are different selected populations, but their outcome distributions are identical in the simulator, so the difference is ~0 and the decision is `refuted`.
- The effect the lesson actually has (more Look_Left picks, higher visit outcome) shows up at visit level: seed 7 overall treatment mean 0.029 vs control −0.194 (a 0.22 gap, above MIN_EFFECT 0.1). The per-option estimand cannot see it.
- Classification: **the decision is not wrong for the estimand it measures, but that estimand does not answer "does this lesson help?"** Look_Left refutation is therefore an attribution/estimand defect, not a sample-size or seed artefact. Seed instability (Blink, Eyes_Dart, Head_Tilt flipping between confirmed/refuted across seeds) has the same origin.

**Options for the owner (not applied):**
1. Judge a lesson on visit-level outcome for the arm it was assigned to (intention-to-treat per applicable visit), keeping the one-lesson-per-visit rule. This matches what the simulator rewards.
2. Keep the per-option rule and accept that it measures option quality given choice, not lesson benefit.

**Status.** M7 criterion "Holdout decisions are reproducible and correctly classified" is **NOT MET** (Look_Left refuted on 3/3 seeds while the simulator rewards it). Other criteria as in the sections above. No test run in this pass (no code changed); last suite result remains 170/170.

**M7: PARTIAL.** The LLM reflection dependency (provider and data-policy owner decision) is unchanged and blocks the reflection-LLM part.

## Owner decision applied: visit-level holdout (2026-12-14)

Owner chose visit-level judgment. Changed:
- `scripts/root/js/bot/validate.js` `armScores`: the `row.subject === lesson.option` filter is removed. A row counts for lesson L when L is the sole applicable lesson; its visit outcome is judged under its assigned arm. `excluded` is now `{ confounded }` only. Thresholds (MIN_SAMPLES 30, MIN_EFFECT 0.1, EQUAL_BAND 0.05, HOLDOUT 0.2) and `decide()` are unchanged.
- `scripts/tests/bot-validate.test.mjs`: the "another option" test now asserts visit-level counting; a new regression test asserts equal visit outcomes across arms are refuted regardless of pick.
- Historical results and `new-feature/` experiment records are not modified.

**Tests:** `node --test scripts/tests/bot-*.test.mjs` → **171 pass, 0 fail**.

**Sandbox, 100,000 visits per seed (`HOLDOUT_VISITS=100000 node scripts/tests/m7a-sandbox.mjs`, synthetic visitor only).** Output: `C:\Users\lenovo\AppData\Local\Temp\claude\s\321466957047\scratchpad\m7a-visit-100000.json`.

| Lesson | Seed 7 (T / C) | Seed 42 (T / C) | Seed 2026 (T / C) |
|---|---|---|---|
| ANIM_Look_Left | **confirmed** (16078 / 3999) | **confirmed** (13446 / 3263) | **confirmed** (13399 / 3281) |
| ANIM_Blink | refuted (15950 / 3990) | refuted (13324 / 3347) | refuted (13231 / 3305) |
| ANIM_Look_Right | refuted (16140 / 3971) | refuted (13455 / 3315) | refuted (13393 / 3383) |
| ANIM_Look_Around | refuted (15899 / 3928) | refuted (13405 / 3315) | refuted (13278 / 3273) |
| ANIM_Head_Tilt | refuted (16066 / 3979) | refuted (13274 / 3411) | refuted (13423 / 3397) |
| ANIM_Eyes_Dart | not offered | refuted (13195 / 3250) | refuted (13399 / 3238) |

Holdout arms: about 80k treatment / 20k control per seed. Overall visit mean, treatment vs control: seed 7 −0.022 vs −0.072; seed 42 −0.021 vs −0.071; seed 2026 −0.029 vs −0.056. `Look_Left` pick rate: treatment about 0.35, control about 0.26.

**Reading.**
- `Look_Left` is now confirmed on all three seeds, matching the simulator's design (response 0.8 vs 0.3). The earlier contradiction is resolved, and the decisions are reproducible across seeds.
- The other clips are refuted. In the simulator they have no effect on the visit, so "refuted" here means no measurable benefit. It does not mean the clip is harmful.
- All results are simulator outcomes. They are not visitor evidence, and no real effect is claimed.

**Verdict.** Technical acceptance criteria pass in the unit suite and the sandbox pipeline. The one criterion I did not re-run is the live-browser check that eligible lessons influence the companion's decisions on the `ANIM_*` path. Until that is run, **M7 remains PARTIAL**. The LLM reflection dependency is unchanged. Real-visitor effectiveness is UNVERIFIED. M6 is unchanged (COMPLETE, carried forward).

**Live-browser check (ANIM path), 2026-12-14, second attempt: DEFECT FOUND AND FIXED, check now PASSES for the live holdout.**
- Temporary probe (owner-approved) added to `bot-brain.js` under `?botdebug=1` (`RLBotDebug.newVisit`, `cacheProbe`). Used, then removed; no probe remains in code.
- Live `choose()` did apply `ANIM_Look_Left` (`appliedLessons` non-empty), but **no stored episode row carried `arm` or `lessons`** (0 of 111). Cause: `memory.record()` in `bot/memory.js` copied only `t, kind, subject, outcome, importance, exp, visit` and dropped `arm` and `lessons`. The validator therefore never saw any live treatment/control split. This was a real defect in the M5 path.
- Fix (`bot/memory.js` `record`): persist `arm` (only `treatment`/`control`) and `lessons` (string keys). Nothing else changed.
- After the fix, 60 live visits on `?macros=1&reflect=1&botdebug=1` produced 60 armed rows (treatment and control per lesson, including ANIM_Look_Left 5 treatment / 2 control). `validate` now counts them (`trial` fields populated, `confounded: 0`). Decisions remain `hypothesis` because 60 visits are below the 30-per-arm minimum for most lessons.
- `node --test scripts/tests/bot-*.test.mjs` → 171 pass, 0 fail after the fix.
- Scope note: the live check uses synthetic `ANIM_*` picks from the page, not visitors. Earlier unverified item: a decision on ANIM_Look_Left in the live page still needs a longer run (≥30 per arm) to reach a decision.

**Earlier attempt (kept as history): NOT COMPLETED.** `robinlab-root` on port 5500, `?macros=1&reflect=1`. `RLBrain` loaded and `visits()` reported 12, so the page was live. Attempt to build five distinct return visits by setting `lastVisit` back 31 min in `localStorage` (`rl-bot-last-visit`, then `rl-bot-bandit.lastVisit`) did not advance the visit counter; the live state is not persisted where the page reads it. Without distinct visits, no `ANIM_*` lesson can be stored through the real pipeline, so the live `choose()` lesson-application check could not run. No code was changed. The dev server was stopped. Next step needs either a temporary debug probe (approved separately) or a documented way to set the visit clock.

## M7 closing pass (2026-12-14, pasted "finish remaining work"): M7 remains PARTIAL

Scope: complete the remaining M7 work only. M6 not modified. Not committed, pushed, merged or deployed. No thresholds changed, no historical results rewritten.

**1. Live holdout completion: NOT COMPLETE.**
- Verified in code: `memory.record()` (`scripts/root/js/bot/memory.js`, ~line 129-135) persists `arm` (treatment/control only) and `lessons` (string keys). The defect from the previous pass is fixed and still present.
- Not verified in this pass: no new live-browser visits were run. The last live run produced 60 armed rows, below the 30-per-arm minimum for most lessons, so every lesson is still `hypothesis`.
- Blocker: accumulating visits needs distinct visit-clock advancement. The earlier attempt to set `rl-bot-last-visit` back in `localStorage` did not advance the counter, and a debug probe is needed. Synthetic browser picks are not visitor evidence. No per-lesson effect estimates or confidence intervals are recorded for live visitors.
- Thresholds unchanged: MIN_SAMPLES 30, MIN_EFFECT 0.1, EQUAL_BAND 0.05, HOLDOUT 0.2 (`scripts/root/js/bot/validate.js`).

**2. LLM reflection integration.**
- Provider-independent seam exists: `reflection.js` `reviewProposals(proposals, rows, stored)` takes an external proposer's candidates and applies the same evidence gate, recounting support from rows. It is covered by the test suite.
- Missing: an LLM proposer that calls a model. That needs an owner decision (below). No provider was selected and no data was transmitted.

**3. Verification.**
- `node --test scripts/tests/bot-*.test.mjs` → **171 pass, 0 fail** (run in this pass).
- Browser verification of the live holdout path was not re-run in this pass.

**Owner decisions required (exact):**
1. Authorise a debug or test-only way to advance the visit clock in the browser, so real-browser visits can accumulate to at least 30 treatment and 30 control per lesson. Or confirm that synthetic browser visits are acceptable as "live" evidence (current position: they are not visitor evidence).
2. Choose whether an LLM reflection provider is wanted. If yes: name the provider, approve sending the visit rows to it, and approve any charges. Without that, M7 stays on the deterministic proposer plus `reviewProposals`.

**Verdict: M7 PARTIAL (unchanged).** The technical criteria that can be verified without the owner decisions pass in the unit suite. The live holdout sample requirement and the LLM provider decision are open.

---

## Development freeze and final milestone status (2026-12-14)

**Decision: M7 development is frozen.** M7 is formally **INCOMPLETE — AWAITING REAL-VISITOR EVIDENCE**. M6 is **COMPLETE** (carried forward; not modified in this decision).

Record of what the freeze means:
- No further M7 features, no change to lesson generation, retrieval, validation or holdout logic, no change to thresholds.
- No additional synthetic experiments to raise sample counts. Simulator results (including the 100,000-visit runs above) are not visitor evidence and are not used as M7 acceptance evidence.
- The cloud LLM reflection proposer is not implemented. No LLM provider is selected. No visitor data is transmitted externally.
- Nothing committed, pushed, merged or deployed under this decision.
- Preserved: all source changes, historical experiments, seeds and results, existing tests, and this report. Earlier sections are kept as written; where they say "M7 remains PARTIAL" or "not verified", that still holds. Where an earlier section called an item "confirmed" on simulator data (the pre-attribution-fix `validate` results), it is still not evidence.

### Final milestone statuses

| Milestone | Status | Basis |
|---|---|---|
| M6 | **COMPLETE** (carried forward) | Browser persistence, run-count persistence, storage-failure handling, engagement gate (negative path), restored macro replay. Positive trusted-engagement path is unit-tested only. |
| M7 | **INCOMPLETE — AWAITING REAL-VISITOR EVIDENCE** | Technical implementation built and tested (171/171 suite). Real-world effectiveness not established. |

M7 technical implementation is complete as code and tests. The open item is evidence, not code.

### Outstanding visitor-validation requirements (to resume M7)

1. Obtain genuine visitor interactions. Script-dispatched, injected or simulated events do not count.
2. Collect actual treatment/control outcomes from those interactions.
3. Reach at least 30 observations per arm for each evaluated lesson.
4. Preserve the existing thresholds: `MIN_SAMPLES = 30`, `MIN_EFFECT = 0.1`, `EQUAL_BAND = 0.05`, `HOLDOUT = 0.2`.
5. Evaluate each lesson independently.
6. Preserve inconclusive lessons as hypotheses. Do not promote or discard them on weak evidence.
7. Report real-visitor results separately from simulator results.

No visitor data has been fabricated, and no automated browser activity has been substituted for genuine visitors. Current evidence contains none of genuine visitor outcomes; every lesson is still `hypothesis`.

Known prerequisites before live collection can produce valid evidence (recorded, not acted on here):
- Visit-clock advancement for accumulating browser visits needs an owner-approved debug path (see the closing pass above).
- Sleep policy for trials and autonomous negative-only learning is an open owner decision.
- Multi-tab overwrite of the stored macro book (revision counter proposal) is an open item.

### Deferred decision: LLM reflection provider

Deferred, not made. Before any cloud LLM proposer can be built, the owner must:
1. Name the provider.
2. Approve sending visit rows to it.
3. Approve any cost.

Also required: the bottleneck gate in `new-feature/07-m7-llm-reflection-plan.md`. Until then, M7 uses the deterministic proposer and the `reviewProposals` seam only.

### Read-only verification (2026-12-14)

- `node --test scripts/tests/bot-*.test.mjs` → **171 pass, 0 fail**.
- Implementation present in the working copy: `macros.js` (`createRunner`, `isEngagement`), `memory.js` (`putMacroBook`, `arm`/`lessons` persistence in `record`), `reflection.js` (`reviewProposals`), `validate.js` (`armScores`, visit-level attribution), `bot-companion.js` (trusted-only `markActive`). Confirmed by search; no file edited.
- `git status`: only this report is modified. No commit, push, merge or deployment was performed.
- Not re-run: the live browser checks and the simulator harness. Not needed to freeze, and the freeze rules forbid additional experiments.

Development is stopped here. No further implementation phase is proposed.
