# Data architecture

Audited 2026-12-19. Status: repository changes are made and tested locally; **the backend has not been redeployed**.

## Architecture

```
browser ──> Cloudflare Pages (static site + Functions)
               ├─ /api/projects|project-types|contributors|metadata ──> projects_service ──> PostgreSQL  (records)
               └─ /api/collection/*, /decks/*                       ──> Hugging Face bucket              (files)
```

PostgreSQL is the only source of truth for application records. The bucket is the object store for images, decks, skills and 3D sources. Database and write token live only on the backend host.

## Inventory

| Data | Location | Used by | Persistent | Cloud | Migration |
| --- | --- | --- | --- | --- | --- |
| Projects, types, contributors, assignments, metadata | PostgreSQL via `projects_service` | project cards, `add_ai_contributor.py` | yes | yes | none needed |
| `projects_service/projects.db`, `.db.bak` | developer machine, git-ignored | local development | local only | no | none: its 4 rows match the cloud |
| Seed rows | `projects_service/migrations.py` | new empty databases only | in code | n/a | none |
| Static project cards | `root/index.html`, `root/projects.html` | fallback when the API is down | in git | n/a | **Dockly exists only here, not in the database** |
| Images, logos, certificates, decks, skills, `.blend` | HF bucket | vault pages | yes | yes | none |
| Image sizes | MongoDB via `kind_service`, rebuilt from the bucket | lightbox Kind/Quality | derived cache | yes | none; `KIND_URL` is not set in Pages, so the feature is off |
| Robot companion: beliefs, needs, episodes, lessons, macros | `localStorage` (`rl-bot-*`), IndexedDB `rl-bot` | companion behaviour | per browser | no | **open decision**, see below |
| Companion position, greeting time | `sessionStorage`, `localStorage` | companion | temporary | no | no (UI state) |
| Collection view and file list, logo background, theme, effects level, boot flag | web storage | UI | preference/cache | no | no |
| `bot.glb` download | Cache API | companion model | cache | no | no |
| Canva pending path | `sessionStorage` | Canva edit | temporary | no | no |
| Canva tokens | encrypted cookie (production), memory (dev server) | Canva edit | session | no | no |
| Share links | signed token, nothing stored | sharing | no record | n/a | no |
| `AnimeWatchURL.json`, `data/anime-watch.json`, `assets/3d/manifest.json` | git / generated | watch buttons, 3D page | build input/output | n/a | no (ships with code) |
| Dockly sample JSON | static downloads | Dockly pages | sample files | n/a | no |
| Companion debug log | `out/logs/` | local debugging | temporary | no | no |

## What changed

- `migrations.py` (new): versioned, run-once schema and seed steps, recorded in `schema_migrations`; indexes added. Before this, every restart re-inserted deleted seed projects and rewrote `built_with` / `ai_contributors`.
- `db.py`: production refuses to run without `DATABASE_URL` (previously a silent SQLite file on a disposable disk); pooled connections are checked before use.
- `app.py`: startup config check; `/health` fails with 503 when the database is unreachable.
- `migrate_sqlite_to_pg.py`: now copies `built_with` and `ai_contributors` (previously dropped), backs up and opens the source read-only, verifies every record.
- `.dockerignore` (new): the image no longer includes local database files or `.env`.
- `docker-compose.yml`, `.env.example`, `README.md`: use `DATABASE_URL`, no local volume.
- `scripts/tools/backup_projects.py` (new): snapshot and before/after comparison.

API routes, request and response shapes are unchanged.

## Environment

| Where | Variables |
| --- | --- |
| Backend host | `DATABASE_URL` (existing database), `PROJECTS_API_TOKEN`, `PROJECTS_ENV=production`, `PROJECTS_CORS_ORIGINS` |
| Cloudflare Pages | `PROJECTS_API_URL`, `HF_TOKEN`, `WATERMARK_URL`, `WATERMARK_KEY` (present); `SHARE_SECRET` (absent, so share links are signed with `HF_TOKEN`) |

## Verification

| Check | Result |
| --- | --- |
| Service tests, SQLite and a temporary PostgreSQL 18 | 26 passed, including companion sync |
| Create, restart, delete, restart, update on a running server (PostgreSQL) | records persisted; deleted seed project stayed deleted |
| Production mode without `DATABASE_URL` | startup refused |
| Local SQLite against live cloud rows | 4 of 4 identical; no other local records |
| Live cloud snapshot | 1 type, 4 projects, 0 contributors, 0 metadata (`out/backups/`) |

**Not verified:** writes against the production database, a production redeploy, and access from a second device after it. These need the backend host and write token.

## Deploy

1. `python scripts/tools/backup_projects.py`, and take a `pg_dump` or host snapshot.
2. Confirm the backend host has `DATABASE_URL` set, then redeploy `scripts/projects_service/`. The first start records the migrations, adds indexes and creates the empty `companion_profiles` table; it inserts and changes no records.
3. `python scripts/tools/backup_projects.py --compare out/backups/<step 1 file>.json`
4. Check `https://<backend host>/health` returns 200.

The Pages site does not need a redeploy for these changes.

## Remaining local dependencies and open decisions

- **Robot companion memory** stays in the browser. An opt-in sync-code design is in `COMPANION-SYNC.md`; it is built behind `?sync=1` and not deployed.
- **Dockly** should be added with `POST /api/projects` (needs the write token).
- A project deleted from the database **still appears if it has a static card**, because `js/projects.js` keeps unmatched cards. Fix after Dockly is in the database.
- `POST /api/contributors` does not reject a duplicate name and role.
