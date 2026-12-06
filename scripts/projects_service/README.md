# RobinLab Projects Metadata Service

FastAPI + SQLite service for managing extensible project types, logo-page icon references (`https://roveuth.com/logos`), manually assigned contributors, and extensible key–value metadata. Completely independent of Hugging Face and `watermark_service`.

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

Because `roveuth.com` is a static Cloudflare Pages site:
1. **Backend Hosting:** Deploy `scripts/projects_service/` (e.g., via `scripts/projects_service/Dockerfile`) to a Python host/container with a **persistent volume** mounted at `/data` (`PROJECTS_DB_PATH=/data/projects.db`).
2. **Cloudflare Pages Proxy:** [scripts/functions/api/projects/[[path]].js](file:///d:/Apps/MyApps/Pendiing/projects/website(s))/RobinLabs/scripts/functions/api/projects/%5B%5Bpath%5D%5D.js) and [scripts/functions/api/metadata/[[path]].js](file:///d:/Apps/MyApps/Pendiing/projects/website(s))/RobinLabs/scripts/functions/api/metadata/%5B%5Bpath%5D%5D.js) proxy same-origin `/api/projects*` and `/api/metadata*` requests to `PROJECTS_API_URL`.
3. **Cloudflare Pages Environment Variable:** Set `PROJECTS_API_URL` (e.g. `https://projects-api.yourdomain.com`) in Cloudflare Pages → Settings → Environment variables.
4. **Graceful Fallback:** If `PROJECTS_API_URL` is unset or the backend is unreachable, the proxy returns `503`/`502` and `scripts/root/js/projects.js` preserves the static HTML cards.

## Database Backup & Recovery

- **Backup (online-safe):**
  ```bash
  sqlite3 /data/projects.db ".backup '/data/projects-backup.db'"
  ```
- **Recovery:** Stop the service, replace `/data/projects.db` with the verified backup file, and restart `uvicorn`.
