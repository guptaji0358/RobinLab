# React home page: accessibility and layout audit

**Scope:** `scripts/web/` (Vite + React 19 home page), commit `58707b2` on branch `Claude/musing-lichterman-5d8326`.
**Method:** independent, report-only test. No source was changed, nothing was committed or pushed.
**Mode:** Haiku 5.5 run in the checkout on `editorial-studio-theme`. The branch was not checked out. The commit was exported with `git archive` into a scratch folder, and the build and browser checks ran there.

## How it was tested

1. `npm ci` and `npm run build` (runs `tsc --noEmit` then `vite build`). **Passed** with no type errors. Output: `index.html` 4.42 kB, JS 241 kB (74 kB gzip), 24 modules.
2. The build output was overlaid onto a copy of `scripts/root` (the root copy supplies `projects/*`, `collection.html` and the rest), then served on `http://127.0.0.1:5601/`. The first attempt served `dist` alone; the project links then 404'd because `dist/projects` only holds Dockly and Motiva. That was a test-setup gap, not an app bug.
3. Browser checks: DOM accessibility-tree read, computed styles, tab order from the DOM, a real Tab-key press with a focus screenshot, 375 px and 1024 px viewports, `prefers-color-scheme: light` emulation, and a `document.getAnimations()` count.
4. Limitation: the browser pane can emulate colour scheme but not `prefers-reduced-motion`, so the reduced-motion row below is partly static analysis.

Viewports tested: **375 x 812** (mobile) and **1024 x 768** (the pane's default desktop size). A 1280 px run was not done.

## Ratings summary

| Area | Rating | Status |
|---|---|---|
| Keyboard navigation and focus order | 7/10 | Working, with gaps (no skip link) |
| Visible focus | 7/10 | Working on the sampled controls |
| Heading order | 5/10 | Broken (level skip) |
| Alt text | 8/10 | Working |
| Colour contrast | 8/10 | Working on the sampled text |
| Touch target size | 5/10 | Partially broken (nav links) |
| Mobile width, 375 px | 5/10 | Partially broken (nav clipping) |
| Desktop width, 1024 px | 8/10 | Working |
| Dark mode | Not rated (design note) | Dark-only, no light theme |
| Reduced-motion behaviour | 6/10, partly verified | Nothing animates by default |

Overall: the page is in good shape visually and structurally, and it has no horizontal overflow at either width. Two issues should be fixed before cutover: the mobile nav hides two of its links, and the nav targets are under 24 px tall.

---

## Confirmed bugs

### BUG-1: Mobile nav hides About, Contact, Music, 3D and AI with no scroll cue (medium)

- **Reproduce:** Open `/` at 375 px wide. Look at the header nav.
- **Expected:** All 10 nav links (Projects, Collection, Logos, Certificates, Decks, Music, 3D, AI, About, Contact) are reachable. Either they wrap, collapse into a menu, or the overflow is obvious.
- **Actual:** The `.site-nav` element is a horizontal scroll box (`overflow-x: auto`). Its `scrollWidth` is 574 px against a `clientWidth` of 339 px. Only the first five links show. "About" (x 490–525) and "Contact" (x 548–592) sit off-screen to the right. Nothing signals that the row scrolls. The page itself does not overflow (`scrollWidth` 375).
- **Severity:** Medium. Two of the site's main sections are unreachable by sight on phones, and a keyboard user can reach them only by tabbing into hidden content.
- **Evidence:** `nav.scrollWidth=574, nav.clientWidth=339, overflow-x=auto`. Screenshot at 375 px shows Projects through Decks only.

### BUG-2: Nav links are 20–21 px tall, under the 24 px minimum (medium)

- **Reproduce:** At 375 px or 1024 px, measure `.nav-link` bounding boxes.
- **Expected:** Each interactive target is at least 24 x 24 CSS px (WCAG 2.2 SC 2.5.8, AA).
- **Actual:** `.nav-link` height is 20 px at 375 px and 21 px at 1024 px. Width is 12–68 px, e.g. "AI" is 12 px wide. The audit counted 24 undersized controls at 1024 px, nearly all nav links plus inline text links.
- **Severity:** Medium. It fails SC 2.5.8 and makes small nav targets hard to hit on touch.
- **Note:** Inline links inside body paragraphs are exempt under SC 2.5.8, so only the nav is counted here.

### BUG-3: Heading levels skip from H1 to H3 (low)

- **Reproduce:** Run the heading list (`h1..h6`) on `/`.
- **Expected:** No skipped levels. The Bento tile titles follow the H1, so they should be H2 (or the section should be restructured).
- **Actual:** Order is `H1 RobinLab` → `H3 Anime desktop wallpapers`, `H3 What I've learned`, `H3 What I work with`, `H3 Decks...`, `H3 Claude skills I use` → `H2 Projects`. The Bento tiles are H3 with no H2 above them. The "Projects" H2 comes after them, so the outline is out of order.
- **Severity:** Low to medium. Screen-reader heading navigation and the outline are wrong, though nothing is visually broken.
- **Source:** `src/components/Bento.tsx` (heading level for the tiles).

### BUG-4: No skip-to-content link (low)

- **Reproduce:** Load `/`, press Tab once.
- **Expected:** A "Skip to main content" link is the first stop.
- **Actual:** Focus goes to the brand link, then the 10 nav links, then the hero actions. There are 38 tab stops in total before the footer, and no skip link exists (`a[href^="#"]` count 0 on the page).
- **Severity:** Low. It is a WCAG 2.4.1 (Bypass Blocks) gap that gets worse on mobile, where the nav is long.

---

## Suspicions (not confirmed; need a decision or a closer look)

- **S-1: Reduced-motion behaviour is not verifiable here, and there is no motion to test.** `document.getAnimations()` returned 0 at default settings, and no element has a running animation. The marquee (`.fx-marquee`) is static: the `fx.css` rules set layout only, with no keyframes. The `index.html` loads `fx.css`, `motion.css`, `soft-edges.css`, `veins.css` and `perf.css`. The `html.fx-js` class that gates the reveal effects is never added, because no `fx.js` runs. Much of that CSS is therefore dead for this page. It is reduced-motion-guarded in source, but I could not emulate `prefers-reduced-motion: reduce` in the pane to see the rendered result. Recommend a check with the OS setting turned on.
- **S-2: Dark-only; ignores light OS preference.** There is no `prefers-color-scheme` rule and no toggle. With `colorScheme: light` emulated, the page stayed dark (`body` background `rgb(9,11,16)`). This is probably intentional. It is a design decision, not a bug, but it should be stated before cutover.
- **S-3: Bento link accessible names are very long.** Each tile is one `<a>` wrapping the whole card, so the name is the concatenation of every child, e.g. "Projects 5 live PyWix, CodeLens, Contact Book, Motiva and Dockly — with more on the way. Browse projects →". Screen-reader users hear the whole card as one link.
- **S-4: "AI" nav label is vague.** It links to `/skills`. Sighted users may not understand it, and the screen-reader name is just "AI". Consider "Skills" or "Claude skills".
- **S-5: Redundant contact link names.** The brand icons have `alt="Outlook"`, `alt="Gmail"`, etc. The link text is already the address, so the accessible name becomes "Outlook hema82471@outlook.com". Low impact.
- **S-6: Extensionless internal links 404 on a plain static server.** The nav and bento links point to `/collection`, `/logos`, `/certificates`, `/presentations`, `/music`, `/3d`, `/skills`. On a plain `python -m http.server` they 404, because the files are `collection.html` etc. Cloudflare Pages serves clean URLs, so these likely work in production, but this was not verified on the live site.
- **S-7: Focus indicator was checked on one control only.** The screenshot with Tab x12 shows a clear blue outline on "See my work" (focus moved from the brand link through the nav). The card links and nav links were not screenshot individually. Their focus style comes from `theme.css` (`:focus-visible { outline: 2px solid var(--accent) }`), which applies to all of them, so this is likely fine.

---

## Area detail

### 1. Keyboard navigation and focus order — 7/10

- Tab order follows DOM order, which matches visual order. No `tabindex` greater than 0 was found, and all 38 interactive elements are reached in sequence.
- The hero section, Bento tiles, project cards, About links and contact links are all reachable.
- Deduction: no skip link (BUG-4), and the 10-item nav is repeated on every page with nothing to bypass it.

### 2. Visible focus — 7/10

- A real Tab press (x12) put focus on "See my work". The screenshot shows a visible 2 px blue outline.
- Deduction: the outline is blue on a blue-tinted button, so contrast of the focus ring is marginal. Not measured numerically.

### 3. Heading order — 5/10

- One H1 ("RobinLab"), which is appropriate.
- Broken by BUG-3: H1 → H3 skips H2 in the Bento section.
- The About section is correct (H2 → H3 → H4).

### 4. Alt text — 8/10

- Hero avatar: `alt="Robin Gupta"`, a sensible name for the logo mark.
- Decorative images (project watermarks, logos, Claude icon): `alt=""`, correct, since the names appear in adjacent text.
- Contact brand icons: have alt text (see S-5).
- No missing `alt` attributes found on the 21 images checked.

### 5. Colour contrast — 8/10

Computed values from the page (alpha-aware sampling; decorative items noted):

| Element | Foreground on background | Ratio | Result |
|---|---|---|---|
| Body / H1 / H3 text | `#f1f5f9` on `#11141c` | 16.8 | Pass (AA and AAA) |
| Muted text (bio, status, project copy) | `#94a3b8` on `#11141c` | 7.2 | Pass |
| Nav links | `#94a3b8` on `#090b10` | 7.7 | Pass |
| Primary button | `#090b10` on `#5b8def` | 6.1 | Pass |
| Ghost button | `#f1f5f9` on `#11141c` | 16.8 | Pass |
| Footer text, RGS™ | 7.7 to 18.0 | — | Pass |
| Project-card tag "Desktop App" (11 px) | 7.7 | — | Pass |

- Chip backgrounds use `rgba(91,141,239,0.12)` over the card, so they are dark. A first pass that ignored alpha gave a false 2.95 ratio; that was corrected and is not a bug.
- The marquee words (`Python`, `Build`, …) have a transparent fill with an outline stroke. They are `aria-hidden` and decorative, so they are exempt.

### 6. Touch target size — 5/10

- Bento tiles: 43 px tall, pass.
- Hero buttons: 43 px tall, pass.
- Nav links: 20–21 px, fail (BUG-2).
- Inline links in paragraphs: 18 px tall, exempt as inline text.

### 7. Mobile width, 375 px — 5/10

- No page-level horizontal overflow (`scrollWidth` 375 = `clientWidth` 375).
- Hero, chips and buttons wrap cleanly. The avatar stacks above the text. Readable.
- Broken by BUG-1: the nav clips About and Contact off-screen with no cue.

### 8. Desktop width, 1024 px — 8/10

- Layout is clean. The hero shows a two-column arrangement, the nav fits on one line, and the marquee sits below the hero.
- Page `scrollWidth` 1014 with a vertical scrollbar, which is normal.
- Not checked at 1280 px (see Limitations).

### 9. Dark mode — not rated (design note)

- Dark-only. See S-2.

### 10. Reduced-motion behaviour — 6/10, partly verified

- No running animations at default settings (0 found). Nothing needs to stop, so the page is trivially compliant in its current state.
- Reduced-motion rules exist in `fx.css`, `motion.css` and `profile.css`, which is good practice, but they target animations this page does not run (see S-1).
- Not verified in a reduced-motion render (the pane cannot emulate it). The rating is capped for that reason.

---

## Limitations

- Testing used a plain Python static server, not Cloudflare Pages. Clean-URL routes (`/collection` and similar) therefore 404 here (S-6).
- The React build was served beside a copy of `scripts/root`, not the live deployment.
- Reduced motion was not rendered with the OS setting on.
- Width checks covered 375 and 1024 px only.
- Screen-reader output was inferred from the accessibility tree, not from a live screen reader.

## Build verification

- `npm ci`: 0 vulnerabilities reported.
- `npm run build` (`tsc --noEmit && vite build`): passed.
- Output confirmed: `dist/index.html`, `dist/assets/index-*.js`, plus `css/` and `projects/` copied from `public/`.

## Recommended order of fixes

1. BUG-1 and BUG-2 together: make the nav wrap or collapse at mobile widths, and set `.nav-link` to at least 24 px tall.
2. BUG-3: change the Bento tile headings to H2 (or add a visually hidden H2).
3. BUG-4: add a skip link as the first focusable element.
4. Decide on S-2 (dark-only) and state it on the page or in the README.
5. Verify reduced motion on a real OS setting once the page carries motion.

Report written by an independent tester. No source was modified, and nothing was committed or pushed.
