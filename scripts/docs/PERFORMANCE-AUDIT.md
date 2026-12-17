# RobinLab — Phase 1 audit (2026-12-16)

Scope: repository audit plus one live sample of https://roveuth.com. No code was changed.

## 1. Actual stack (measured, not from the portfolio toolbox)

| Layer | What is really used | Evidence |
| --- | --- | --- |
| Markup | Hand-written static HTML5, 11 pages in `scripts/root/` | `ls scripts/root/*.html` |
| Styling | Plain CSS, 9 stylesheets on the home page, no preprocessor, no Tailwind | `css/*.css` |
| Scripts | Vanilla JS, classic `<script>` tags, no modules, no bundler | 26 files on `index.html`, 217 KB unminified |
| Package manager | **None.** No `package.json`, no lockfile | `git ls-files` shows none |
| Build step | **None.** Only `scripts/root/` is published as-is | `CLAUDE.md`, `wrangler.toml` |
| Hosting | Cloudflare Pages, Direct Upload (not Git-connected) | `CLAUDE.md`, `scripts/wrangler.toml` |
| Backend | Cloudflare Pages Functions (`scripts/functions/`) proxying a Hugging Face bucket | `functions/api/*` |
| Local dev | Python `dev_server.py` + `devserver/` package | `scripts/dev_server.py` |
| Side services | FastAPI + Pillow watermark (HF Space), kind_service, projects_service (Docker/Postgres) | `scripts/*_service/` |
| 3D | Vendored `three.module.min.js` and `model-viewer` 4.4.0, Draco WASM | `assets/globe`, `assets/vendor` |
| Tests | Node test files (`*.test.mjs`) and Python tests; runner not yet verified | `scripts/tests/` |
| Fonts | Google Fonts (JetBrains Mono, Space Grotesk) via render-blocking CSS | `index.html:21` |

Not used: TypeScript, React, Next.js, Vite, Tailwind, Motion library, any SSG. The public portfolio toolbox lists frameworks that are **not** how this site is built.

## 2. Repository facts

- 742 tracked files. About 60% of them are research and experiment material under `new-feature/` and `scripts/tests/`, which the public site never loads.
- `scripts/root/projects/` (Motiva, Pywix, Dockly, CodeLens, Contact Book) is the single copy of each project, as CLAUDE.md requires.
- `scripts/root/js/bot/*.js` (about 15 files, ~110 KB) is an experiment harness for a "bot" companion and is loaded on every page, including the home page.
- `scripts/root/css/style.css` is 72 KB and loaded on every page.

## 3. Measured payload of the home page (`index.html`)

| Item | Size | Load behaviour |
| --- | --- | --- |
| HTML | 32 KB | One request |
| CSS (8 files, one 72 KB) | ~110 KB | All render-blocking in `<head>` |
| Google Fonts CSS | external | Render-blocking, extra DNS/TLS round trips |
| JS (26 files) | 217 KB, unminified | Classic `<script>` tags, no `defer`/`async` on most |
| Images | lazy-loaded, the hero mark is `robinlab-mark-384.webp` 11 KB | Fine |

Live sample from the audit machine (single run, network-dependent, not a benchmark):

| URL | Status | Bytes | Time |
| --- | --- | --- | --- |
| `/` | 200 | 31.8 KB | 2.5 s |
| `/css/style.css` | 200 | 72.5 KB | 8.7 s |
| `/js/fx.js` | 200 | 37.8 KB | 1.0 s |
| `/assets/globe/earth_atmos_2048.jpg` | 200 | 513 KB | 3.3 s |

Headers: CSS and JS are `Cache-Control: public, max-age=14400, must-revalidate` (4 h, revalidated every time). Assets are `max-age=86400`. Hashed file names are not used, so long-term caching is not possible yet.

## 4. Bottlenecks and weaknesses found

1. **Render-blocking CSS and fonts.** Eight stylesheets plus Google Fonts block first paint. Font loading happens after CSS parsing.
2. **Unnecessary JavaScript on every page.** About 217 KB of unminified scripts, including the bot harness (`bot/*`, `bot-brain.js`, `bot-companion.js`) that runs regardless of page. This is the largest runtime cost.
3. **No minification, no bundling, no hashing.** Every request is a separate file; cache busting depends on the 4 h CSS/JS TTL.
4. **Experimental code shipped to production.** The `bot` modules serve research work, not the site. Removing them from the public pages would change behaviour, so this needs your decision.
5. **Duplicated code.** `style.css`, `profile.css`, `soft-edges.css`, `veins.css`, `perf.css`, `motion.css` and `fx.css` overlap in purpose. A consolidation needs a visual regression check before it is safe.
6. **Large unoptimized images.** `earth_atmos_2048.jpg` is 513 KB and loads on the globe view; a WebP/AVIF version would cut that, but the globe view must be retested.
7. **Caching.** The 4 h `must-revalidate` policy means returning visitors re-fetch CSS/JS on each visit. Fingerprinted names with a one-year TTL would fix this.
8. **Missing security headers.** `_headers` sets only `X-Content-Type-Options` and `Referrer-Policy`. No CSP, HSTS or `Permissions-Policy`.

## 5. What this means for the stack choice

The brief asks to adopt the best technologies where they give measurable gains. The measured problems above are **delivery** problems (blocking CSS, unneeded JS, no caching strategy), not framework problems. A React/Next.js rewrite would:

- add a Node toolchain to a project whose CLAUDE.md says "no framework, no bundler, no build step";
- change the Cloudflare deploy (`pages_build_output_dir`, Direct Upload) and the Function routing;
- risk the working globe, collection, presentation and bot pages, which are custom vanilla code.

The recommended path is therefore a **static-first, no-framework** optimisation (see section 6), not a framework migration. A framework is only worth considering if you want a rewrite; that is a decision for you, not something to start without asking.

## 6. Proposed next steps (not yet implemented)

1. **Baseline:** run Lighthouse (mobile and desktop) on `/`, `/projects`, `/collection`, `/3d` and record LCP, INP, CLS, TBT and bundle size before any change. Needs a Lighthouse run that I can execute here; I have not yet done that.
2. **Delivery fixes (low risk):** `defer` the non-critical scripts, load the Google Fonts CSS non-blocking with `font-display: swap` and a preload, inline only critical CSS, and set `Cache-Control: immutable` on hashed assets.
3. **Load the bot harness only where used** (`/skills`, companion pages), not on the home page. This needs your confirmation because it changes what runs on the home page.
4. **Images:** convert the 2048 px globe texture and large JPGs to WebP (AVIF optional), with the same URLs kept for compatibility.
5. **Security headers** in `_headers` (CSP in report-only first, HSTS, Permissions-Policy).
6. Keep the four docs (`TECH_STACK.md`, `ARCHITECTURE.md`, `PERFORMANCE.md`, `MIGRATION.md`) for the phase where measurements exist.

## 7. Limits of this audit

- I did not run Lighthouse, a browser performance trace or a bundle analysis. The numbers above are file sizes and single HTTP samples, not Core Web Vitals.
- I did not read every JS file in full; the sizes come from `wc -c` and the file list from `git ls-files`.
- The live sample was taken from one network with large variance (the stylesheet took 8.7 s). Treat it as a rough signal only.
