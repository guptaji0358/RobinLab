# RobinLab web (React rewrite, home page only)

Vite + React 19 + TypeScript version of the home page in `scripts/root/index.html`.
Status: **not deployed.** The live site still serves `scripts/root/`. Cutover needs
your approval (see "Not done" below).

## Commands

```powershell
cd scripts/web
npm install
npm run dev        # dev server, http://localhost:5173
npm run build      # type-check (tsc --noEmit) + production build into dist/
npm run preview    # serve dist/ locally
```

## Layout

- `index.html`: head copied from the old page (meta tags, OG/Twitter, JSON-LD, icons, fonts, CSS links).
- `src/main.tsx`: entry, `createRoot` + `StrictMode`.
- `src/App.tsx`: page composition.
- `src/content.ts`: nav, project cards, contact links, footer year.
- `src/components/`: Header, Hero, Marquee, Bento, Projects, About, Contact, Footer.
- `public/css/`: copies of the old site stylesheets (not bundled; see below).
- `public/assets/`, `public/projects/`: copies of the images and SVGs the page uses.
- `dist/`: build output (git-ignored).

## Why these choices

- **Vite** with `@vitejs/plugin-react`: the standard React build tool; the plugin provides JSX transform and fast refresh. No other runtime library was added. React and React DOM are the only runtime dependencies.
- **CSS is copied and linked, not imported.** The old stylesheets use `url(../assets/...)`. Importing them through Vite would need the assets moved under `src/`. Linking them from `public/` keeps those URLs working unchanged. Side effect: the CSS is still render-blocking, as it is on the old site.
- **Project links** are `projects/<Name>/index.html` (relative, as the task and `.claude/CLAUDE.md` specify). The old page used `/projects/<Name>/`. Both point at the same file on the deployed site.
- **Footer year** is computed in React. The old page filled it with JS.

## Measurements

Method: Lighthouse 12, performance category only, default mobile emulation, one run each, headless Chrome on this machine. Before = `scripts/root/` served by `python -m http.server`. After = `npm run preview` of `dist/`. Single runs vary; treat the numbers as indicative.

| Metric | Before (old index.html) | After (React build) |
|---|---|---|
| Performance score | 40 | 96 |
| First Contentful Paint | 2.7 s | 1.8 s |
| Largest Contentful Paint | 3.9 s | 2.6 s |
| Total Blocking Time | 6,580 ms | 0 ms |
| Cumulative Layout Shift | 0.156 | 0 |
| Speed Index | 8.2 s | 1.8 s |
| Time to Interactive | 29.5 s | 2.7 s |

**The score gain is not caused by React alone.** The old page also loads a 3D "bot"
(a remote GLB from Vercel Blob), a boot animation (`fx.js`), a motion layer, and about
200 KB of unminified bot/effects JS. The React page does not port any of those (see
"Not ported"). A like-for-like comparison would need the same features in both.

Bundle sizes (raw / gzip):

| Asset set | Before | After |
|---|---|---|
| JavaScript | 192.4 KB / 65.7 KB (22 scripts) | 241.2 KB / 74.4 KB (one bundle) |
| CSS (8 files, same in both) | 110.0 KB / 24.7 KB | 110.0 KB / 24.7 KB (served from `public/css/`) |
| Total | 302.5 KB / 90.4 KB | 351.2 KB / 99.1 KB |

"Before" is the sum of the 8 stylesheets and the 22 scripts the old `index.html` loads,
measured with Node's gzip (default level). "After" is the Vite output in `dist/`. The
React build is about 9 KB gzip (49 KB raw) larger than the old page's files combined.
That is a bundle-size regression. The Lighthouse gain comes from dropping the bot, boot
and effects code, not from the React build.

## Verified

- `npm run build` passes: `tsc --noEmit` clean, Vite production build succeeds.
- The rendered page (checked in the browser) has the same header nav, footer text
  (`Robin Gupta Studios · RGS™ · Built & maintained by Robin Gupta · Copyright © <year> Robin Gupta · All rights reserved`),
  section headings (Projects, About, Contact), 5 project cards + the Voicely placeholder,
  the 8 bento tiles and 5 contact links. Main text was compared by eye against the old page's `innerText`; the header and footer strings match exactly.
- Every project link (`projects/{Pywix,CodeLens,Contact Book,Motiva,Dockly}/index.html`)
  exists in `scripts/root/projects/`. Every header and bento route (`/projects`, `/collection`,
  `/logos`, `/certificates`, `/presentations`, `/music`, `/3d`, `/skills`, `/projects.html`)
  has a matching file in `scripts/root/`. These resolve only when `dist/` is served next to
  `scripts/root/` (or after cutover). `dist/` alone does not contain them.
- Images and icons used by the page are present under `dist/` (`/assets/...`, `/projects/Motiva/...`, `/projects/Dockly/...`).
- Dev-server screenshots: desktop hero and project grid render with the original styles.

## Ported in this session: boot, motion, companion

How: the old scripts are copied unchanged into `public/js/` (and the globe and
model-viewer vendor files into `public/assets/`), then loaded by `src/legacy.ts`
after React mounts. The logic was not rewritten in React. A rewrite is a follow-up
if the cutover goes ahead.

- **Boot loader:** `src/components/BootLoader.tsx` renders the curtain markup. The inline
  script in `index.html` sets `fx-booting` before first paint (same rule as the old page:
  skipped on repeat visits in a session and under reduced motion). `public/js/fx.js` runs it.
- **Motion:** `public/js/fx.js` (background canvas, hero globe, scramble, reveal, scroll
  effects, cursor) and `public/js/motion.js` (velocity ink, springs, tilt, gravity, liquid
  headings). Both return early under `prefers-reduced-motion`. `css/motion.css` and
  `css/fx.css` were already linked.
- **Project-card spotlight:** ported from `js/main.js` to `Projects.tsx` (`onPointerMove`).
- **Companion (3D bot):** `public/js/bot.js`, `bot/*.js`, `bot-brain.js`, `bot-companion.js`
  plus the model-viewer 4.4.0 vendor. These load after the window `load` event, so they
  do not delay first render. The model is still the remote GLB in `links.js`.
- **Not copied:** `site.js` (nav and contact built from `links.js`; React renders them
  itself), `projects.js` (Projects API, another session's task), and the Projects page.

## Bundle sizes after the port

Method: Node `zlib.gzipSync` default level, the same method as the table above.

| Set | Raw | Gzip |
|---|---|---|
| Old page JS, 22 scripts (before) | 192.4 KB | 65.7 KB |
| React bundle only (`dist/assets/*.js`) | 237.0 KB | 72.4 KB |
| Initial page JS after port (bundle + fx, motion, links, bot, 15 bot files) | 661.6 KB | 137.0 KB |
| Hero globe, loaded by `fx.js` on demand (globe-data, globe, globe-scene; three.js from `assets/globe/`) | 25.6 KB | 9.9 KB (+ three.module 163.6 KB gz) |
| Companion `model-viewer.min.js`, loaded with the bot | 1,045 KB | 285.1 KB |
| CSS (8 files, unchanged) | 110.0 KB | 24.7 KB |

**The port makes the page heavier, not lighter.** Initial JS is about 137 KB gzip against
65.7 KB for the old page. The React build alone was already larger than the old page, and
the ported scripts add about 65 KB. The companion's `model-viewer` and the remote model
add much more, and they load after `load`. The Lighthouse numbers above predate the port
and were measured without these features, so they do not describe this build.

## Verified (this session)

- `npm run build` passes (`tsc --noEmit` and the Vite build).
- Served with `vite preview` (port 4173) in the built-in browser:
  - The boot curtain runs and is removed (`.fx-loader` gone after about 6 s). `fx.js` loaded.
  - `#fx-bg` canvas, `window.RLMotion`, and the `.fx-hud` globe canvas with `window.RLGlobe` exist.
  - The project-card spotlight sets `--mx`/`--my` on pointer move (checked in source and style).
  - The companion scripts load (`window.RLCompanion` and `RLBrain` exist). Console showed no errors
    after the first load; a 404 for `globe-data.js` from the first build was fixed by copying the globe files.
- Reduced motion: the code paths were read (`motion.js` and `fx.js` return early), not tested with
  emulated `prefers-reduced-motion`.

## Not verified

- The companion's `<model-viewer>` never appeared in the browser. No request to the Vercel Blob
  model was logged, so I could not confirm the model loads or animates. Test on the deployed host.
- No mobile, dark or light, or screen-reader check. The legacy effects were not audited against WCAG.
- `npm run build` output and the Lighthouse run were not repeated after the port.

## Not done (follow-ups)

- **Cutover / deploy:** not done. `scripts/wrangler.toml`, `deploy.bat` and `.claude/CLAUDE.md` are unchanged. Cloudflare still publishes `scripts/root/`.
- **Performance audit items** (render-blocking CSS and Google Fonts, the unminified 217 KB of scripts): `scripts/docs/PERFORMANCE-AUDIT.md` does not exist in this worktree, so it was not read. The CSS here is the same 8 files, still render-blocking. Pruning it to home-page rules and self-hosting fonts are follow-ups.
- **Accessibility:** no automated audit (axe) was run. The markup keeps the old alt texts, aria labels and link targets, but was not tested with a screen reader.
- **Mobile and dark/light checks:** not run.
- **Other pages** (`collection`, `logos`, `projects`, etc.) are not rewritten.

## Projects API (ported from js/projects.js)

- `src/components/Projects.tsx` renders the static list from `src/content.ts` first, then
  calls `GET /api/projects` on the same origin (Cloudflare Pages Function
  `scripts/functions/api/projects/[[path]].js` in production; `vite.config.ts` proxies
  `/api` to `127.0.0.1:8001` in dev). No key or secret is sent from the client.
- If the response is not OK, is not an array, is empty, or the request fails or takes
  longer than 4 s, the static list stays. So the page always shows cards.
- API items are matched to `content.ts` by title. A known project keeps its curated
  `projects/<Name>/index.html` link, image, colour and label. An unknown project uses the
  API's `url`. Shown from the API: title, description, accent colour, icon
  (`effective_icon_url`), type label, `built_with` and `ai_contributors`. Contributors
  (`contributors`) are not shown.
- The legacy `js/projects.js` also rebuilt contributor avatars and the project-type icon.
  Only the type label is ported, not the icon.

**Verified:** `npm run build` passes (`tsc --noEmit` + Vite build). The API contract was read
from `scripts/projects_service/models.py` and `app.py` (`GET /api/projects` returns a list of
`ProjectOut`).

**Not verified:**
- Live API: `https://roveuth.com/api/projects` returned **HTTP 503**
  ("This app is starting. Try again in a few seconds.") when checked from this machine. The
  live fetch path was therefore not seen working. The fallback path is what visitors get now.
- The API-driven card rendering in a browser (no dev server run here against the local
  projects service).
- `js/projects.js` is still loaded by nothing in this React build; the legacy page is
  unchanged.

## Accessibility fixes (from scripts/docs/HOME-A11Y-AUDIT.md)

Changes: `public/css/home-a11y.css` (new, linked from `index.html`), `src/App.tsx` (skip
link, `main#main`), `src/components/Bento.tsx` (visually hidden H2). `scripts/root/`, the
Cloudflare config and `deploy.bat` are not touched.

| Finding | Before | After |
|---|---|---|
| BUG-1 mobile nav clipping, 375 px | nav `scrollWidth` 574 vs `clientWidth` 339, `overflow-x: auto`; Music, 3D, AI, About, Contact off-screen | nav `scrollWidth` 339 = `clientWidth`, `overflow: visible`, 2 rows, nothing clipped, all 10 links on screen |
| BUG-2 nav touch targets | `.nav-link` 19.5 px tall at 375 px (audit: 21 px at 1024) | 24 px at 375 and 1024 px (min 24) |
| BUG-3 heading order | H1 → H3 (five Bento tiles) with no H2 | H1 → H2 "Everything about me at a glance" (visually hidden) → H3 tiles |
| BUG-4 no skip link | 0 skip links; first Tab is the brand link | first Tab shows "Skip to main content" (visible on focus); Enter moves focus to `#main` |

Checked in the in-app browser against a copy of `scripts/root` with the Vite `dist` overlaid
(static server on 127.0.0.1:5601, as the audit did):

- **375 px:** the 10 nav links wrap onto 2 rows (Projects … Decks / Music … Contact). Page
  `scrollWidth` 375. Skip link focused on first Tab, activated to `#main`.
- **1024 px:** nav stays on one row (966 px wide, 24 px links). Page `scrollWidth` 1014, same as
  before (vertical scrollbar). Heading order H1 → H2 → H3.

**Not verified:**
- The 1024 px "before" numbers were not re-measured; the 21 px figure is from the audit.
- Screen reader output and the focus ring on every link were not checked one by one.
- Reduced motion (the pane cannot emulate it).
- The live site (`roveuth.com`) and Cloudflare deployment. Nothing was deployed.
- Other undersized targets remain outside the nav: a decorative `rl-globe-marker` is under
  24 px. Out of scope for this change.
