# Frontend map (root/)

Plain HTML + vanilla JS (IIFEs, no modules). Line numbers ≈ 2026-11-06.

## Pages → scripts

| Page (route)               | HTML (lines)            | JS it loads                       |
| -------------------------- | ----------------------- | --------------------------------- |
| `index.html` `/`           | 636 — hub, about, contact, JSON-LD | `main.js`, `fx.js`, `site.js`, `links.js` |
| `collection.html`          | 196                     | `collection.js`, `names.js`       |
| `logos.html`               | 200                     | `logos.js`, `names.js`            |
| `certificates.html`        | 173                     | `collection.js`, `names.js`       |
| `presentations.html`       | 142                     | `presentations.js`, `names.js`    |
| `skills.html`              | 150                     | `skills.js`, `names.js`           |
| `music.html`               | 101                     | `music.js`                        |
| `3d.html` `/3d`            | ~130                    | `viewer3d.js`, `viewport3d.js`, `viewport3d-math.js` (+ `css/viewer3d.css`) |
| `projects.html`            | ~290                    | none (links.js, site.js, fx.js)   |

(Verify the exact `<script>` list with `grep -n "<script" scripts/root/<page>.html`.)

## JS files

- `bot.js` — home-page corner bot (`.site-bot` in style.css), display only; model URL is `RL_LINKS.bot.model` in links.js (empty = off).
- `links.js` (74) — `window.RL_LINKS`: the single place for site/social URLs. Change URLs here, not in HTML.
- `site.js` (79) — builds shared header/nav/footer (`el`, `icon`, `local`, `resolve`). Nav and footer identity edits start here.
- `names.js` (31) — `pretty()` Title Case display names, `ext()`.
- `main.js` (12) — tiny hub bootstrap.
- `fx.js` (601) — visual effects: `boot` loader 20, `background` canvas 64, `hero` 213, `marquee` 292, `cursor` 308, `reveal` 394, `hscroll` 489, `scrollFx` 540. Pair: `css/fx.css`.
- `motion.js` + `css/motion.css` — additive "kinetic layer", loaded after `fx.js` on all 8 pages, no shared state with it: pointer-velocity ink trail canvas (`.rlm-ink`), damped-spring chips/tags (`.pf-chips li, .pf-skills span, .project-tag`, via the `translate` property) with click/tap shockwave, device-tilt drift of `#fx-bg` (Android only; iOS skipped, needs a permission prompt). Off under reduced motion. `RLMotion.disable()/enable()`.
- `viewer3d.js` — reads `assets/3d/manifest.json`; poster first, loads self-hosted `<model-viewer>` + Draco (`assets/vendor/`) on **View in 3D**: `loadLibrary`, `view3d`, `showViewport`, `fallBack`.
- `viewport3d.js` — camera navigation, gizmo, axes (`RLViewport.attach`); drives model-viewer's internal `scene.camera`. Pure maths in `viewport3d-math.js` (`tests/viewport3d.test.mjs`).
- `music.js` (163) — audio player: `load` 59, `step` 78, `stopAll` 53.
- `skills.js` (158) — `buildCard` 48, `copySkill` 111, `load` 130 (calls `/api/collection/skills`, `/skill`).
- `presentations.js` (319) — `buildCard` 120, `render` 156, `openDeck` 182 (Office Web Viewer embed), `closeDeck` 243, `load` 284.
- `logos.js` (330) — `/logos`: filters `/api/collection/files` to `LOGO/`, groups by bucket folder (`renderChips`, `buildSections`: folder = category, deeper = subcategory, loose files = "General"), preview cards, full-size viewer (arrow keys, dark/light/checker), and Blob-URL downloads of the original.
- `collection.js` (1188) — the big one:
  - **image scheduler** (top, before `prefersReduced`): `MAX_ACTIVE=3` queue, nearest-to-viewport first, `setThumbSrc`/`cancelImage`/`resetImageQueue`/`pumpImages`; paused while `body.lb-open`. All grid/cover images go through it; originals untouched. **Observe the card (`.col-card`, `_img` → `<img>`), never the `<img>`:** the img starts at `clip-path: inset(0 0 100% 0)` and IntersectionObserver reports it as 0% visible, so it would never load.
  - names/labels 142–172 · toast/copy 202–214 · search & chips 251–320
  - pack covers/slideshows 323–425 · pack tree & list 477–557 · tabs/stats 558–581
  - `buildCard` 582 · title→character grouping (`titleAndCharacter`, `buildGroups`: h1 anime / h2 character, collapsible, jump bar) ~652 · `render` ~770 · "All images" is the default tab
  - lightbox 748–853 (`openLightbox`, `paintLightbox`, `step`)
  - **share** `shareCurrent` 854 · **download** `downloadCurrent` 892
  - data: `buildPacks` 996 · `ingest` 1031 · cached manifest 1064–1081 · `load` 1082 · `openShared` 1131 · `boot` 1181
  - `isLogo` (near `CERT_SCOPE`) keeps the bucket's `LOGO/` folder out of the artwork grid.

## CSS files

- `style.css` (2070) — shared by all pages. Sections (grep `^/\* ` to refresh):
  header 71 · hero 182 · projects 260–400 · about/contact 401–580 · footer 580–643 ·
  collection toolbar 691 · tabs 787 · pack covers 879 · packs tree 1001 · chips 1026 ·
  grid/landscape 1101–1218 · states 1275 · **lightbox 1317** · toast 1556 ·
  **deck viewer 1724** · responsive 1898 · skills page 1990 · nav 2060.
- `theme.css` (164) — colour/theme variables.
- `profile.css` (191) — about/profile blocks.
- `fx.css` (477) — effects (pairs with `fx.js`). `music.css` (54) — music page.
- `logos.css` — the `/logos` grid, dark/light stages, broken-preview state and full-size viewer.

## Projects (scripts/root/projects/, each self-contained)

`CodeLens/` (index+style) · `Contact Book/` (index+script+style; link as `Contact%20Book`) ·
`Motiva/` (css/, js/, Assets/) · `Pywix/` (css/, js/main.js).
Hub icons: `scripts/root/assets/`. See `workflows.md` → Add a project.

## Footer identity (change all pages together)

Robin Gupta Studios / RGS™ / Built & maintained by Robin Gupta / Copyright © year —
plus `<meta name="author|publisher|copyright">` in every `<head>`; `index.html` also has JSON-LD.

## Earth globe (replaces the old hero HUD clock + mouse X/Y)
- `fx.js` hero(): creates `.fx-hud` host, lazy-loads (IntersectionObserver) `js/globe-data.js` → `globe.js` → `globe-scene.js`, then `RLGlobe.start(host)`.
- `globe-data.js`: offline tz→city table + NOAA sunrise/sunset. `globe.js`: DOM + info panel. `globe-scene.js`: three.js scene + hover/drag/click.
- Self-hosted in `assets/globe/`: three.module.min.js (r160) + NASA-derived textures from the three.js examples.
- Location = browser timezone → approximate city; precise GPS only after clicking "Use precise location". No weather (would need sending location to a third party). Nothing is transmitted.
- Styles: end of `css/fx.css`. Behaviour, geography checks, limitations: `scripts/docs/GLOBE.md`; tests: `scripts/tests/globe.test.mjs`.
- Render loop stops when settled/off-screen/reduced-motion; panel rebuilds markup only when its structure changes (clock updates just the time node).

## Performance rules (2026-11-26)
- `css/perf.css` is linked last on every page: phone/small-window overrides (`pointer: coarse` or `max-width: 900px`) and the `.rl-offscreen` animation pause. A new always-on animation or blur needs a rule there.
- Don't animate layout/paint properties forever (`top`, `inset`, `box-shadow`, `background-position` every frame) or add `will-change` to repeated cards.
- `fx.js`: `guardedLoop(step, canRun, fps)` caps backdrop frames (20/24/30); `onResize` ignores mobile URL-bar resizes; `restOffscreen` pauses off-screen animations; no wallpaper scene on phones / low memory / Data Saver.
- `motion.js`: touch devices get only device tilt; desktop loop sleeps 2 s after the pointer stops.
- `collection.js`: grid still loads originals (owner's choice, 2026-11-26). Cards use `content-visibility`; `farObserver`/`releaseImage` drop images far from the viewport; `IntersectionObserver` watches the `.col-card` (`_img`); shimmer only on `.is-loading`.
- Globe textures in use are `assets/globe/earth_*_1024.*`; `site.js` prefetches same-origin pages on hover/touch.
