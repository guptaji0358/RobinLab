# Website-wide companion — roadmap

Milestone prefix **W** (website). The existing `new-feature/` plan uses M0–M7 for the learning work, so these milestones are kept separate to avoid collisions.

Status: **plan only. No source files changed.** Decisions below were agreed in the design discussion, except where marked **[default]**, which I chose and you can override before W2.

## Agreed decisions

| Topic | Decision |
| --- | --- |
| Travel | Glide between positions, pose unchanged (CSS transition) |
| Exploration | Visit page sections in turn, pausing near each |
| Boundaries | Overlap content lightly (reduced opacity); never cover buttons, links or form controls |
| Independence | Learned choices via existing `RLBrain` bandit |
| Animation | Idle clips keep playing while gliding |
| Other pages | Persistent layer: companion stays in the DOM while page content swaps |
| URLs | Each page keeps its real URL; back/forward work through the History API |

## Defaults I chose (override before W2 if wrong)

- **[default] Link interception:** only same-origin, plain left-clicks on `<a>` tags with no modifier keys, no `target`, no `download`, not `#hash` only. Everything else is a normal browser navigation.
- **[default] Failure fallback:** if a fetch or swap fails, do a normal full navigation. The site must never be left half-swapped.
- **[default] Viewport:** wandering was desktop-only (≥1392 px). Keep that rule for gliding; mobile stays static at the bottom-right corner, as today.
- **[default] Model failure:** if the model fails to load, the companion is hidden and the page works normally.
- **[default] Share a single model download:** the model stays in the Cache API; each page reads it from cache, not the network.

## Technical architecture

- **Host module** `scripts/root/js/companion-host.js` (new): owns the `<model-viewer>` element, mounted on `document.body` outside `<main>`. It survives content swaps.
- **Navigation module** `scripts/root/js/companion-nav.js` (new): intercepts internal links, fetches the target HTML, swaps `<main>` and `<title>`, updates `history`, re-runs page scripts, and calls `scrollTo` as a normal navigation would.
- **Section map:** built after each swap from `main section h2, main h2`, using page-relative coordinates recomputed on resize and scroll.
- **Existing modules kept:** `bot.js` (loader and cache), `bot-companion.js` (clip priorities and idle timers), `bot-brain.js` (`RLBrain` bandit), `js/bot/*`. Changes are surgical; `RLCompanion.react` keeps its API.
- **No new dependencies.** Plain JS, no bundler, matching the project rule.

## Milestone dependencies

`W0 → W1 → W2 → W3 → W4 → W5 → W6 → W7 → W8`. W4 and W5 can be developed in parallel after W2 (they touch different functions), but are merged in order.

## Milestones and tasks

### W0 — Baseline (no behaviour change)
- Record a browser baseline on `/`: a screenshot, the home-page wander, and console output.
- Save the Python inspection output (model header, clip list) to `new-feature/website-companion/evidence/`.
- Run `node --test scripts/tests/` and record the pass count.
- Acceptance: baseline numbers written to the tracker.

### W1 — Persistent host (companion moves out of `<main>`)
- Create `companion-host.js`; move the `<model-viewer>` mount point out of page content; keep `bot-companion.js` unchanged on `/`.
- Acceptance: home page looks and behaves identically to W0.

### W2 — Navigation interception
- Create `companion-nav.js`: intercept internal links, swap `<main>`, `<title>`, and `history.pushState`; handle `popstate`.
- Re-run page-specific scripts for the new content.
- Fallback to full navigation on any error.
- Acceptance: navigating between all pages in `scripts/root/` keeps the companion mounted; back/forward work; a forced fetch error falls back to a full load.

### W3 — Continuity state
- Save `{position, mode, lastSection}` in `sessionStorage` on each swap; restore on full loads.
- Acceptance: after a fallback full load, the companion reappears at its last position.

### W4 — Section visiting
- Build the section map on every page, not only home. Glide between targets with the existing CSS transition.
- Acceptance: on a long page, the companion visits each section in turn; no page errors.

### W5 — Overlap-light boundaries
- While gliding, use `document.elementsFromPoint` to detect content under the companion. Lower opacity over content; never stop or overlap interactive elements (`a, button, input, select, textarea, [role=button]`).
- Acceptance: a hit test over controls finds no overlap at any stop point.

### W6 — Idle while moving
- Allow idle clips (`Blink`, `Look_*`, `Head_Tilt`, `Eyes_Dart`) to play during glides, respecting the existing priority rules (expression > reaction > idle).
- Acceptance: idle clips fire during at least one glide in a recorded run; expressions still interrupt.

### W7 — Learned choices
- Extend the `RLBrain` candidate set to section targets; reward = visitor engagement signals already used by `evaluate.js`.
- Acceptance: the candidate set covers every section on every page; existing bandit tests still pass.

### W8 — Verification and hardening
- Browser pass over every page, checking navigation, console errors and the companion's presence.
- Performance: frame time during glides, memory after 20 navigations, model not re-downloaded.
- Mobile and reduced-motion checks.
- Regression: all existing Node tests pass.

## Testing strategy

- **Unit (Node):** pure helpers (section map, anchor math, link-interception predicate) in `scripts/tests/companion-*.test.mjs`.
- **Browser (preview):** the preview tools on `/` and two other pages; check console, screenshots, and `read_page`.
- **Regression:** `node --test scripts/tests/` must keep its baseline pass count, plus the existing bot tests.

## Performance considerations

- The 117 MiB model is loaded once per full page load from the Cache API; navigation via W2 must not refetch it.
- Gliding uses CSS transitions, not a render loop.
- Section maps are rebuilt on resize and after swaps only, not on every scroll frame.

## Regression requirements

- Home page behaviour matches W0 until W4 is deliberately changed.
- Existing `RLCompanion.react` callers keep working.
- Site works with JavaScript disabled (companion absent, pages fine).
- Footer identity and `<meta>` tags unchanged on every page.

## Completion criteria

All W0–W8 acceptance criteria pass; tracker updated with evidence; unresolved defects listed. Feature marked **COMPLETE** only after W8. No commit, push, merge or deploy without your explicit authorization.
