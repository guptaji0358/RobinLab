# RobinLab Projects Metadata Service

FastAPI service (PostgreSQL in production, SQLite for local development) for managing extensible project types, logo-page icon references (`https://roveuth.com/logos`), manually assigned contributors, and extensible key–value metadata. Completely independent of Hugging Face and `watermark_service`.

## Local Development

1. Install dependencies (if not already installed):
   ```bash
   pip install -r scripts/projects_service/requirements.txt
   ```
2. Set a local write token and run the FastAPI server on port `8001` (matching `scripts/root/js/projects.js` localhost default):
   ```bash
   set PROJECTS_API_TOKEN=dev-local-token
   uvicorn scripts.projects_service.app:app --host 127.0.0.1 --port 8001 --reload
   ```
3. Environment variables:
   - `PROJECTS_API_TOKEN`: **Required for write endpoints** (`POST`, `PATCH`, `PUT`, `DELETE`). Clients must send `Authorization: Bearer <token>`. `GET` endpoints remain public. Never expose this token in frontend JS.
   - `PROJECTS_DB_PATH`: Path to SQLite file (default: `scripts/projects_service/projects.db`).
   - `PROJECTS_CORS_ORIGINS`: Comma-separated allowed origins (default: `http://localhost:8788,http://127.0.0.1:8788,https://roveuth.com`).
   - `PROJECTS_ENV`: Set to `production` in production deployments.

## Production Architecture

`roveuth.com` is a static Cloudflare Pages site. The cloud PostgreSQL database is the only source of truth:

`browser -> Pages Function proxy -> this service -> PostgreSQL`

1. **Backend host:** run `scripts/projects_service/` (see `Dockerfile`) with `PROJECTS_ENV=production`, `DATABASE_URL` (the **existing** database, do not create another) and `PROJECTS_API_TOKEN`. In production the service refuses to start without `DATABASE_URL`, so it can never write to a disposable local file. No disk volume is needed.
2. **Pages proxy:** set `PROJECTS_API_URL` in Cloudflare Pages. It forwards `/api/projects*`, `/api/project-types*`, `/api/contributors*` and `/api/metadata*`.
3. **Fallback:** if the API is unreachable, `js/projects.js` shows the static HTML cards. This is display only; nothing is written locally.

## Companion sync

`/api/companion` stores one opt-in robot memory per sync code (`GET`, `PUT`, `DELETE`; see `scripts/docs/COMPANION-SYNC.md`). It uses the code, not `PROJECTS_API_TOKEN`. The site calls it only when a visitor uses sync, offered behind `?sync=1`.

## Migrations

`migrations.py` holds versioned steps, recorded in the `schema_migrations` table. Each runs once. Starting or redeploying never re-inserts deleted projects or rewrites edited ones; initial projects are inserted only into a database with no `projects` table. Add schema changes as a new, additive step.

To copy an old SQLite file into PostgreSQL (backs it up first, never overwrites):

```bash
DATABASE_URL=... python -m scripts.projects_service.migrate_sqlite_to_pg
DATABASE_URL=... python -m scripts.projects_service.migrate_sqlite_to_pg --verify
```

## Backup, Verification & Recovery

- **Before and after every deploy** (read-only, no token):
  ```bash
  python scripts/tools/backup_projects.py
  python scripts/tools/backup_projects.py --compare out/backups/projects-<earlier>.json
  ```
- **Full backup:** `pg_dump --format=custom "$DATABASE_URL" > projects.dump`, plus the database host's automatic backups.
- **Recovery:** restore into an empty database with `pg_restore --no-owner -d "$TARGET_URL" projects.dump`, verify, then point `DATABASE_URL` at it.

## Tests

```bash
python -m pytest scripts/projects_service -q
```

The PostgreSQL tests run when `PROJECTS_TEST_PG_URL` points at an **empty, disposable** database. They drop its tables.
