# M5 — is the holdout reached by a real browser path? (code reading)

Status: **Partial.** The path is connected in code. No browser run was done in this pass, so
nothing here is observed on a page.

Dev server: `scripts/dev_server.py` exists. A browser run was not part of this item (the task asked
to check the path by reading), so none was made.

## Path, traced by reading

1. `scripts/root/index.html:679-689` loads `js/bot/bandit.js`, `reflect.js`, `retrieve.js`,
   `validate.js`, then `js/bot-brain.js`, then `js/bot-companion.js`. `validate.js` is loaded before
   the brain, so `window.RLBotValidate` exists when the brain's IIFE reads it
   (`scripts/root/js/bot-brain.js:70`).
2. `bot-companion.js` calls `RLBrain.choose(...)` at lines 135, 205 and 229 (idle pick, anchor
   wander, idle clip). Those calls go to `choose()` in `bot-brain.js:173`.
3. Inside `choose()`:
   - `bot-brain.js:193`: `applied = Retrieve.appliedLessons(lessonCache, ...)`.
   - `bot-brain.js:194`: `arm = applied.length && Validate ? Validate.assignArm(config.rng) : null`.
     With no `window.RLBotConfig`, `config.rng` is undefined and `assignArm` falls back to
     `Math.random()` (`validate.js` `assignArm`). The holdout is 20% (`HOLDOUT = 0.2`).
   - `bot-brain.js:195-196`: when `arm === 'control'`, `priors` is null, so the draw has no prior.
     That is the holdout.
   - `bot-brain.js:199-202`: `pendingInfo[id]` stores `arm` and `lessons`.
4. The outcome comes back through `bot-companion.js:144/156` → `observe()` (`bot-brain.js:268`).
   `bot-brain.js:303-304`: `row.arm` and `row.lessons` are saved with the row (only when `info.arm`).
5. `bot-brain.js:306-308`: after `memory.record`, `memory.updateLessons` runs
   `Validate.validate(eps, Reflection.extract(eps, stored))`. This is where hypothesis lessons are
   confirmed or refuted from the arm scores.

## Conditions that stop the path (from the code)

- `memory` is null if IndexedDB is missing or open fails (`bot-brain.js:108-110`). Then no lessons
  are stored, `lessonCache` stays empty, `applied` is empty, and no holdout is drawn.
- No lesson is applied until one exists. Lessons need 5 distinct visits (M3) and are judged only
  after 30 samples per arm (`validate.js` MIN_SAMPLES). So on a new browser the holdout does
  nothing for a long time, and it is not exercised in a short session.
- `Validate` must be loaded. If `validate.js` fails to load, `arm` is null and `validate()` is
  skipped (`bot-brain.js:306` checks `Validate ? ... : ...`).

## What was NOT checked

- No browser or dev-server run. Whether the holdout fires on a real page, and how often, is not
  observed.
- Whether `row.arm` survives `memory.record` in IndexedDB. Not read in this pass.
- The "197/200 synthetic" result in `m5-validation.md` tests `validate.decide` only, not this path.

## Next step (for the owner to decide)

A headless or browser run with `?botdebug=1` and a seeded `RLBotConfig` that has enough visits to
form a lesson, then reading `RLBotDebug.snapshot()` for `arm` counts. That is a separate change to
run, not done here.
