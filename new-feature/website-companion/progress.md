# Website companion — progress tracker

Status: **W0 to W6 done (W5 verified by a browser audit, not a live glide; W6 verified by a live glide). W7 and W8 not started.** Feature is NOT complete.

| Milestone | Status | Evidence | Unresolved defects |
| --- | --- | --- | --- |
| W0 Baseline | done | [evidence/W0-baseline-notes.md](evidence/W0-baseline-notes.md), [evidence/W0-glb-header.txt](evidence/W0-glb-header.txt), [evidence/W0-node-tests.txt](evidence/W0-node-tests.txt) | 502 on `/` (source not traced); first visit to a new origin does not mount the bot within ~20 s in the Browser pane (second visit mounts from Cache API) |
| W1 Persistent host | done | [evidence/W1-node-tests.txt](evidence/W1-node-tests.txt). Browser `/` at 1440x900 on :5510: `model-viewer.site-bot` is a direct child of `body`, `data-companion=host`, `RLHost.element()` is that node, loaded, 19 animations, same console set as W0. New `js/companion-host.js`; `bot.js` delegates mount to `RLHost.mount()`; script loaded before `bot.js` in `index.html`. | None found |
| W2 Navigation interception | done (see "W2 finish" below) | [evidence/W2-node-tests.txt](evidence/W2-node-tests.txt), tests/companion-nav.test.mjs. Companion stays mounted Music -> Home -> Skills -> Home; home effects restored after each swap. Browser `/skills` <-> `/music` at :5510: click swaps `<main>` with the same document (no pagehide), URL/title/history update, back and forward swap, init runs via `RLPage`, forced fetch failure does a full load. Home, projects, collection, logos, presentations, certificates, 3d not converted. | Companion absent on these pages, so the acceptance 'companion stays mounted' is not met yet. No Node unit test for `RLNav.shouldIntercept` yet. |
| W3 Continuity state | done (see "W3 continuity state") | bot-companion.js saveState/restoreState, companion-nav.js save on swap | Full loads of /music and /skills have no companion (bot.js is home-only); lastSection not exercised in browser |
| W4 Section visiting | done (see "W4 finish" below) | bot-companion.js: stops are sections in view, tour covers all sections of a page before restarting; full tour of `/` (8 sections) in one browser run, read from out/logs/companion.log.jsonl | Music and skills not toured in a browser run (2 and 6 stops, same code path). Below-fold sections are reached by scrolling, not by the bot. |
| W5 Overlap-light boundaries | done (see "W5 finish" below) | bot-companion.js: `CONTROL_SEL` hit test in `anchors()`, `lightIfOver()` in `moveTo()` and `restoreState()`. Browser audit at 1440x900 (see W5 finish). | Lighter state over content is coded but never triggered in the audit: gutter stops sit outside the 1080 px content column, so none overlapped text or media. `/music` not audited. |
| W6 Idle while moving | done (see "W6 finish" below) | bot-companion.js `scheduleGlideIdle()`; live run at 1440x900 on :5500, log event `idle` with `during: glide` (see W6 finish) | Idle clip is started once per glide, not during the whole glide; reduced-motion users get no looking clips (unchanged rule) |
| W7 Learned choices | not started | — | — |
| W8 Verification | not started | — | — |

## Numbers

- Node `node --test tests/` (run from `scripts/`): tests 260, pass 259, fail 0, skipped 1 — same before and after W1.
- GLB: glTF v2, 116.7 MiB declared, 13 meshes, 54 nodes, 19 animations; `ANIM_Idle` is not in the `IDLE` table in `bot-companion.js`.

## Log

- W0: baseline recorded on the main checkout (port 5510). Port 5500 (`robinlab-root`) served an index.html with a `companion-host.js` tag that this checkout does not contain, so it was not used as the baseline.
- W1: added `js/companion-host.js`, delegated the element to it from `bot.js`, and loaded it before `bot.js` in `index.html`. Hero chip list showed "JavaScript" in W1 but not in W0; `index.html` markup for that chip was not changed in this step (unexplained).
- Another worktree (`.claude/worktrees/mystifying-einstein-93df3f`, detached HEAD `3c93a72`) also records W0/W1 and reports different Node numbers (151 tests, 5 failures). Not merged or used here. Needs your decision.
- Roadmap files copied from `editorial-studio-theme` into this branch (read-only copy, no merge).

- W2 (partial): added `js/page-hooks.js` (`RLPage.register/hold/swap`), `js/companion-nav.js` (`RLNav`), converted `skills.js` and `music.js`, wired both pages. `projects.js` NOT converted: it is shared with the home page and runs `loadProjects()` at load, so it needs its own decision.
- W2 fixes found in browser: JSON-LD and the boot-curtain inline script blocked swaps (now skipped); scripts loaded during a swap must not run init until `<main>` is replaced (`RLPage.hold`).

- W2 home step 1 (done): `main.js` now registers the `home` hook; `index.html` loads `page-hooks.js` and `companion-nav.js` before it. Browser at :5510: home initialises (year, 6 project cards, companion on `body`); click home -> `/music` swaps in the same document, companion stays on `body`. Back from `/music` to `/` is a full load because `/` is not in `ROUTES` yet.
- W2 home steps 2 and 3 not started: `fx.js`/`motion.js` audit; `bot-companion.js` re-start after a swap back to home.

- W2 step 2b (partial): motion.js `collect()` now clears the liquid-heading list, so headings from a swapped <main> are picked up. Syntax checked; Node suite 259 pass, 0 fail, 1 skipped. NOT yet verified in the browser.
- W2 step 2b (not done): fx.js split into global and content parts with `RLFx.rebind()`. Needs a per-function read (window listeners in scrubText/hscroll/scrollFx must not be re-added) and a browser check per effect. See evidence/W2-step2-fx-motion-audit.md.

- W2 home route (done, verified): `/` and `/index.html` are in companion-nav ROUTES. Music -> home (brand link) swaps in the same document; title, year, 6 project cards and RLFx are set; `data-rl-swap` is used so the project cards and fx.rebind() run only on a swap. The `#hash` links scroll to their section after a swap.
- W2 home route (NOT verified): the companion did not mount after the swap, and it did not mount on a plain full load of `/` in this pane either (Cache API `rl-bot` empty, no model requests seen). Likely the pane's model download, not the nav. Needs a check in a normal browser before W2 is called done.
- W2 open: companion persistence from music to home and back is untested; `RLFx.rebind` runs reveal and interactions only.

- CORRECTION (home route): the companion DOES mount. Earlier 'not mounted' reads were taken before the ~25 s model download finished. Verified in the browser at :5510: 60 Range fetches to bot.glb (206, CORS *), cache `rl-bot` holds bot.glb at 122350848 bytes (full size), model-viewer on body, 19 animations. Music -> Home -> Music keeps the same document and the companion on body at each step.

## W2 finish (this step)

- fx.js: content effects now record their window/document listeners, timers and observers (`track`/`listen`) and undo them in `teardown()`. `RLFx.rebind()` = teardown + re-run marquee, scrubText, hscroll, scrollFx, interactions, restOffscreen, hero, globe, reveal. `RLFx.teardown` exported.
- main.js: the home init returns a cleanup that calls `RLFx.teardown()`, so leaving home stops the typing loop, glitch interval, globe and window listeners.
- companion-nav.js: unchanged. tests/companion-nav.test.mjs: 6 Node tests for `RLNav.shouldIntercept`.
- Browser at `http://127.0.0.1:5510/` (dev server `scripts/dev_server.py --port 5510 --dir scripts/root`):
  - Music -> Home -> Skills -> Home (clicks on nav links): one `model-viewer.site-bot` on body with `data-companion=host`, loaded, at every step.
  - Home after each swap: 6 project cards, year set, typed role (`.fx-typed`), globe HUD (`.fx-hud`, 1 instance), horizontal showcase (`#projects.fx-h`), 2 marquee rows, `.fx-progress` count 1 (no duplicate bar).
  - Console `error` events during the run: 0.
- Not verified: exact count of window listeners after several swaps (checked by code reading, not by an instrumented count); reveal/restOffscreen observers are disconnected on teardown by code reading only; hero text typing and globe animation were seen as mounted, not timed.
- Node: `node --test tests/` from `scripts/`: tests 266, pass 265, fail 0, skipped 1. The 259 baseline plus the 6 new nav tests.
- Not committed or pushed; no deploy.

## W3 continuity state

- bot-companion.js: `saveState()` writes `{x, y, mode, lastSection}` to sessionStorage key `rl-bot-state`; `restoreState()` runs in `start()` and puts the viewer back at the saved spot (clamped to the window, no transition). Mode `sleep` restores the sleeping flag. `RLCompanion.saveState` is exported.
- companion-nav.js: calls `RLCompanion.saveState()` before replacing `<main>` on each swap. `pagehide` saves too, so a full load is covered.
- Browser at :5510 (after a forced reload so the new script was used): set the bot to left 300 / top 200 on home, swapped to /music: saved `{x:300,y:200,mode:roam}`. Full load of `/` from /music: bot mounted at left 300 / top 200.
- Not covered: `lastSection` is always null in this run (the bot did not glide). `/music` and `/skills` full loads have no companion at all, because only `index.html` loads `bot.js`; continuity therefore reaches home full loads only.
- Node: `node --test tests/` from `scripts/`: 266 tests, 265 pass, 0 fail, 1 skipped.
- Not committed.

## W4 finish

- Decision (default, chosen here): a stop is a section or heading currently in the viewport. Sections below the fold are not stops until the visitor scrolls to them. Reason: the bot is `position: fixed`, so an off-screen section can only clamp to the bottom gutter, and eight sections then look like one. The tour restarts only after every section of the page is visited.
- Browser at 1440x900 on `/`: the visitor scrolled through the page while the bot was kept awake. Log (session ro6c4sh7): glides R0, R2, R3, L5, L4, R6, L7, L1 cover all 8 section indices in one run.
- Node: `node --test tests/` from `scripts/`: 266 tests, 265 pass, 0 fail, 1 skipped.
- Not committed.

## W5 finish

- bot-companion.js: a stop (L/R gutter beside a section) is dropped when its 140x180 box hits any control (`a, button, input, select, textarea, label, [role=button], [role=link], [role=tab], [role=menuitem]`, non-zero size). Dropped stops are counted as `blocked` in the `wander` log event.
- Opacity: `lightIfOver()` sets the bot to 0.55 when its box at the stop hits text/media (`main p, h1-h4, li, img, figure, blockquote, video, canvas`), otherwise clears it. Used in `moveTo()` (logged as `light` on `glide`) and `restoreState()`. Opacity transition added (.4 s).
- Browser at 1440x900 on :5500 (dev_server via launch.json `robinlab-root`), scroll sweep of each page, hit test of every gutter stop against the controls:
  - `/`: 4 candidate stops, 0 over a control, 42 controls on page.
  - `/skills.html`: 10 candidate stops, 1 over a control (R0 at 1276,105) and dropped; 9 kept, none overlapping a control.
- Not verified: `/music`; the lighter state in a real glide (no stop over content in these runs); the live companion run with the filter (audit replicates the filter's geometry in the page).
- Node: `node --test tests/` from `scripts/`: 266 tests, 265 pass, 0 fail, 1 skipped (unchanged).
- Not committed.

## W6 finish

- bot-companion.js: a glide is not a clip, so idle clips were never blocked by it, but the idle timer (5–14 s) almost never fired during the 0.9 s glide. `moveTo()` now calls `scheduleGlideIdle()`, which starts one idle clip 350 ms into the glide. It runs only if no clip is playing, the bot is awake, the tab is visible and reduced motion is off. Priorities are unchanged: `play()` refuses to replace a higher-priority clip, and expressions/reactions interrupt. `destroy()` clears its timer.
- Logs an `idle` event with `during: 'glide'`.
- Browser at 1440x900 on :5500 (`robinlab-root`), pointer moves kept the bot awake: glide to R1 at 18:00:18, then `ANIM_Look_Around` (`during: glide`) logged 354 ms later.
- Node: `node --test tests/` from `scripts/`: 266 tests, 265 pass, 0 fail, 1 skipped (unchanged). `node --check` on bot-companion.js passes.
- Not verified: an expression interrupting a glide idle clip (code reading only); a recorded run of several glides. Not committed.

## Companion debug log (session 2)

- Client: `scripts/root/js/companion-log.js` (`RLLog.event/flush/dump`). Loaded on index, music, skills before companion-host.js. Active only on localhost; does nothing elsewhere.
- Server: `scripts/devserver/web/companion_log.py`, `POST /__companion-log`, loopback clients only. Appends JSON lines to `out/logs/companion.log.jsonl` (git-ignored `out/`).
- Events: `boot`, `wander` (stops, unvisited, pick), `glide` (target, x, y), `sleep`, `tour-reset`, plus page `error` and `rejection`.
- Read bugs with: `Grep` on `out/logs/companion.log.jsonl`. Restart the dev server after Python changes; a stale process on 5510 returns 405 for POST.
- Evidence of the below-fold bug: picks R6 and R3 both glide to (1276, 712).

## W4 section visiting (partial)

- Session 2 fix: `anchors()` in bot-companion.js de-duplicated stops by viewport y. Sections below the fold clamp to the same y, so most of them were merged into one stop and never reached by the tour. Each heading/section is now its own stop (keyed by index). Both sides still count as one stop.
- Earlier "no glide on `/`" was the bot asleep (`checkSleep` after inactivity). A pointer move wakes it.
- Browser at 1440x900 on `/` (dev_server :5510, pointer moves sent to keep it awake): 7 glides observed in about 7 minutes, to distinct stops (top-left/right of sections 0 and 1, then below-fold stops at the bottom gutter). Glides arrive every 40-90 s, so the 8th stop had not fired by the end of the run. A full tour is NOT verified.
- Known limit: sections below the fold share one bottom position, so the bot cannot visibly pause "near" each of them. Fixing that needs a scroll or a different position rule (decision needed).
- `lastSection` in `rl-bot-state` is written only on swap or pagehide, not on each glide.
- Node: `node --test tests/` from `scripts/`: 266 tests, 265 pass, 0 fail, 1 skipped (unchanged).
- Still open: W4 is not finished. Not committed.

- music.html and skills.html now load the companion scripts (companion-host, bot.js, bot/*, bot-brain, bot-companion), the same set as index.html. Browser at 1440x900 on a full load: model mounted on body on /music and /skills.
- bot-companion.js: anchors are every `main section` plus `main h2` (was h2 only), so music (no h2) has stops. wander() visits unvisited sections first, per pathname; both sides of a section count as one stop; the tour restarts when all are visited. RLBrain still chooses among the unvisited stops.
- Browser: /music at 1440x900: one glide to the right gutter at section 2 (y 387) after a pointer event; /skills: one glide to the left gutter (y 454). No page errors.
- Not done: a full tour in one run (pages have 2 and 6 stops, glides every 25-50 s); a recorded run for all pages; the earlier sleep restore caused a stuck tour and was removed from restoreState (mode 'sleep' is saved but no longer restored).
- Node: 266 tests, 265 pass, 0 fail, 1 skipped.
- Not committed.
