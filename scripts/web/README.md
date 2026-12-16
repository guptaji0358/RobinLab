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

## Not ported (behaviour differences from `scripts/root/index.html`)

- **Boot loader** (`fx.js`, `.fx-loader`): the old page shows a terminal-style boot screen on first visit. Not shown.
- **Bot companion and 3D bot** (`js/bot*.js`, `js/bot/*`): not ported. It loads a remote model from Vercel Blob.
- **Motion layer** (`js/motion.js`) and the scroll effects from `fx.js`: not ported. The marquee and the rest of the layout are static.
- **Projects metadata API** (`js/projects.js`): the old page fetches the Projects Metadata API and may add or update project cards, icons and contributors, with the static HTML as fallback. The React page renders only the static list in `src/content.ts`. Live metadata is not applied.
- **Site links from `js/links.js`**: the contact and nav URLs are copied into `src/content.ts`. Changing `links.js` will not change this page.

## Not done (follow-ups)

- **Cutover / deploy:** not done. `scripts/wrangler.toml`, `deploy.bat` and `.claude/CLAUDE.md` are unchanged. Cloudflare still publishes `scripts/root/`.
- **Performance audit items** (render-blocking CSS and Google Fonts, the unminified 217 KB of scripts): `scripts/docs/PERFORMANCE-AUDIT.md` does not exist in this worktree, so it was not read. The CSS here is the same 8 files, still render-blocking. Pruning it to home-page rules and self-hosting fonts are follow-ups.
- **Accessibility:** no automated audit (axe) was run. The markup keeps the old alt texts, aria labels and link targets, but was not tested with a screen reader.
- **Mobile and dark/light checks:** not run.
- **Other pages** (`collection`, `logos`, `projects`, etc.) are not rewritten.
