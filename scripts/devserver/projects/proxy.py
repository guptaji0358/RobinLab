"""Forward /api/projects*, /api/metadata* and /api/companion to the local projects_service.

Mirrors scripts/functions/api/_projects_proxy.js (production). The target is
PROJECTS_API_URL from the environment, else http://127.0.0.1:8001 (where
`uvicorn scripts.projects_service.app:app --port 8001` listens). When the service
is not running, the caller gets 502 so the homepage falls back to its static cards.
"""

import os
import urllib.error
import urllib.request

from devserver.web.responses import send_json

DEFAULT_TARGET = "http://127.0.0.1:8001"
FORWARDED_HEADERS = ("Accept", "Content-Type", "Authorization")


def projects_route(route: str) -> bool:
    return (
        route.startswith("/api/projects")
        or route.startswith("/api/metadata")
        or route == "/api/companion"
    )


def serve_projects(h, parsed) -> None:
    base = (os.environ.get("PROJECTS_API_URL") or DEFAULT_TARGET).strip().rstrip("/")
    target = f"{base}{parsed.path}"
    if parsed.query:
        target += f"?{parsed.query}"

    body = None
    length = int(h.headers.get("Content-Length") or 0)
    if h.command not in ("GET", "HEAD") and length:
        body = h.rfile.read(length)

    req = urllib.request.Request(target, data=body, method=h.command)
    for name in FORWARDED_HEADERS:
        value = h.headers.get(name)
        if value:
            req.add_header(name, value)

    try:
        with urllib.request.urlopen(req, timeout=5) as upstream:
            status, payload = upstream.status, upstream.read()
            ctype = upstream.headers.get("Content-Type", "application/json; charset=utf-8")
    except urllib.error.HTTPError as exc:
        status, payload = exc.code, exc.read()
        ctype = exc.headers.get("Content-Type", "application/json; charset=utf-8")
    except (urllib.error.URLError, OSError):
        send_json(h, {"error": "projects_api_unreachable"}, 502)
        return

    h.send_response(status)
    h.send_header("Content-Type", ctype)
    h.send_header("Content-Length", str(len(payload)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    if h.command != "HEAD":
        h.wfile.write(payload)
