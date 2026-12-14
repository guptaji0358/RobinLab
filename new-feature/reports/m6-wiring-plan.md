# M6 — wiring plan: proposeMacros and the sandbox into bot-brain.js

Status: **plan only. Nothing is wired.** No file under `scripts/root/` was changed for this.
Evidence for "not wired": `grep -rn "proposeMacros\|sandbox\|Sandbox" scripts/root/js/bot-brain.js
scripts/root/js/bot-companion.js` gives no hits. Neither `primitives.js` nor `sandbox.js` appears
in `scripts/root/index.html`.

## What exists

| Piece | File | Role |
| --- | --- | --- |
| `RLBotPrimitives` | `scripts/root/js/bot/primitives.js` | whitelist: `get(name)`, `names()` |
| `RLBotReflect.proposeMacros(rows, lessons, {primitives, minVisits})` | `scripts/root/js/bot/reflect.js:188` | returns JSON text, only from confirmed lessons, pairs seen in ≥ minVisits visits |
| `RLBotSandbox.create({primitives})` → `propose(text, now)`, `recordRun(id, score, now)`, `rollback(id)`, `active(id)`, `toJSON/fromJSON` | `scripts/root/js/bot/sandbox.js` | parses text, checks shape and primitives, runs a trial, promotes or rejects |
| Procedural store | `scripts/root/js/bot/memory.js:188-215` (`putMacro`, `scoreMacro`) | IndexedDB `procedural`; not called from the brain |

## Wiring needed (in order)

1. **Load scripts.** In `scripts/root/index.html`, before `js/bot-brain.js` (after line 687), add
   `js/bot/primitives.js` and `js/bot/sandbox.js`. Neither is loaded today. Without this,
   `window.RLBotPrimitives` and `window.RLBotSandbox` are undefined.
2. **Read them in the brain.** In `bot-brain.js` near lines 63-70, add
   `var Primitives = window.RLBotPrimitives; var Sandbox = window.RLBotSandbox;` and
   `var sandbox = Sandbox ? Sandbox.create({ primitives: Primitives }) : null;`.
3. **Persist sandbox state.** `sandbox.toJSON()` / `fromJSON()` need storage. Options: (a) a new key
   in `localStorage`, like the old brain store; (b) the `procedural` IndexedDB store via
   `putMacro`/`scoreMacro`. (b) would also need `memory.js` changes so the two stores agree on
   `version` and `retired`. Choose one; (a) is smaller.
4. **Propose on a schedule.** At a fixed point (for example in `recordVisit()`, `bot-brain.js:322`,
   after `memory.lessons()` has loaded), read the stored episode rows (`memory` needs an
   `episodes()`-style reader; check it exists, otherwise add one), call
   `Reflection.proposeMacros(rows, lessonCache, { primitives: Primitives })`, and pass each text to
   `sandbox.propose(text, Date.now())`. Only confirmed lessons reach this step (M5 decides).
5. **Score trials.** In `observe()` (`bot-brain.js:268`), for any active or trialling macro that ran,
   call `sandbox.recordRun(id, score, now)`. Nothing in the live bot runs a macro yet, so this has
   nothing to score until step 6 exists.
6. **Executor (the largest gap).** Nothing plays a macro. A macro is a list of primitive names. The
   bot plays clips only through `play(name, priority, holdMs)` in `bot-companion.js:72`, which
   checks `viewer.availableAnimations`. An executor has to:
   - run the steps in order through `play()`, with each step's priority from `Primitives.get(name).priority`;
   - skip steps whose clip is not in `availableAnimations` (the sandbox does not know the viewer);
   - stop the macro if the visitor interacts or a higher-priority reaction starts.
   This lives in `bot-companion.js`, not `bot-brain.js`. It is a separate piece of work.
7. **Choice.** Macros must appear as options. Today `bot-companion.js:205` builds
   `ids = ['stay'] + anchors`, and `RLBrain.choose(ids)` picks among those. Adding macro ids would
   change what the bandit chooses among, which changes the behaviour the M4 and M5 experiments
   measured. That needs its own pre-registered test before it is merged.
8. **Rollback and retirement.** `sandbox.rollback(id)` exists. Nothing calls it. Decide who does
   (a visitor-visible failure, or a score floor) before step 5 goes live.

## Risks and gates

- **Privacy:** none new (no network). Macros are local JSON.
- **Behaviour change:** steps 6–7 change what the visitor sees. Gate them behind a flag, default off.
- **Evidence:** `m6-macros.md` says macro quality is untested. No experiment shows an active macro
  improves outcomes. The M6 roadmap acceptance only covers the gates (no unvetted activation,
  rollback), which the unit tests check (`scripts/tests/bot-macros.test.mjs`, 11 tests).
- **Test plan before wiring:** a headless harness that runs the brain with a fake viewer, checks
  that every macro step maps to an available clip, and reports trial outcomes. A browser check on the
  dev server (`scripts/dev_server.py`) with `?botdebug=1` after that.

## Not done here

No code changed. No browser run. The plan has not been reviewed by the owner.
