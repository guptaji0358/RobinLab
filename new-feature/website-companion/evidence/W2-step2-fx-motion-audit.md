# W2 home step 2 — audit of fx.js and motion.js

Scope: what each file binds, and whether it still works after companion-nav.js
replaces <main>. Method: grep of listeners, timers and observers, plus reading the
lifecycle sections. Not yet verified in the browser after a swap.

## motion.js (313 lines)

- Has its own teardown: `on()` records every listener in `off[]`; `api.disable()` runs them.
- Global listeners (pointer, resize, scroll, visibility) are single-instance and bound to
  window/document, so they survive a swap. No change needed.
- `collect()` runs from a MutationObserver on `document.body`, so chips and cards in a
  swapped-in <main> are picked up automatically. OK after a swap.
- DEFECT (to fix in step 2b): liquid headings (`liq.list`, ~line 194) are collected only
  when the list is empty. After a swap the list still holds the old <h1>/<h2> nodes, so
  the new page's headings get no liquid effect. Fix: clear `liq.list` when <main> changes.

## fx.js (771 lines)

Survive a swap (global, run once, not tied to content):
- boot() curtain (first load only, by design)
- background canvas, mainLoop, cursor (window/document listeners)
- scrollFx and the window scroll/resize handlers

Tied to content found at start-up, so they are DEAD on a swapped-in <main> unless re-run:
- splitWords / hero (typed text, avatar tilt) — hero()
- name scramble and its setInterval (~line 366) — never cleared
- globe() — mounts a three.js globe in the hero
- marquee()
- interactions(): tilt, magnetic and spotlight, bound per element
- reveal(): IntersectionObserver over the page's reveal targets
- counters(), scrubText(), hscroll()

Leaks to fix when re-running: the name-scramble setInterval and the hero typing setTimeout
loop keep running against detached nodes after a swap (wasteful, not broken).

## Plan for step 2b (not started)

1. Split fx.js into `global` (run once) and `content` (a function `RLFx.rebind(root)` that
   can run on a fresh <main> and returns a cleanup).
2. Register the content part with RLPage so a swap calls cleanup, then rebind.
3. Clear motion.js's `liq.list` on swap.
4. Verify in the browser: after a swap to home, reveal, typing, tilt and the globe all work.

Estimate: a large refactor of fx.js; it needs its own step and browser checks per effect.

## Step 2b follow-up: which fx.js content functions can be re-run (read-only)

- reveal(): re-run safe. It queries the current page at call time and tags `[data-fx]`.
  A re-run creates a new IntersectionObserver; the old one keeps observing removed nodes
  (a small leak, not a break). Its MutationObservers watch page-specific hosts, which go
  away with the swap.
- interactions(): re-run safe. Element-level listeners only, bound at call time.
- hero(), marquee(), globe(): not re-run safe yet. hero() starts timers that never stop
  (typing loop, name-scramble interval); globe() mounts a three.js scene in the hero.
- hscroll() and scrollFx(): NOT re-run safe. They add window `resize`/`load`/`scroll`
  listeners each time they run.

Blocker for testing: `RLFx.rebind()` only matters when a swap goes TO a page that has
content effects (home). `/` is not in companion-nav's ROUTES, because the home bot stack
cannot be loaded into other pages safely. So the rebind path cannot be exercised yet.
