"""Debug log sink for the website companion (local dev only).

The browser posts batches of events to ``POST /__companion-log``. Each event is
appended as one JSON line to ``<repo>/out/logs/companion.log.jsonl`` so bugs can
be read from a file instead of watching the Browser pane.

Only loopback clients are accepted, and nothing is written in production: the
Cloudflare Pages build never runs this module.
"""

import datetime
import json
import pathlib

from devserver.web.responses import send_json

PATH = "/__companion-log"
MAX_BODY = 64 * 1024
MAX_EVENTS = 200
LOCAL = ("127.0.0.1", "::1", "::ffff:127.0.0.1")
LOG_FILE = pathlib.Path(__file__).resolve().parents[3] / "out" / "logs" / "companion.log.jsonl"


def handle(handler, path):
    """Return True when the request was for this endpoint (and was answered)."""
    if path != PATH:
        return False
    if handler.client_address[0] not in LOCAL:
        send_json(handler, {"error": "forbidden"}, 403)
        return True
    try:
        length = int(handler.headers.get("Content-Length", "0"))
    except ValueError:
        length = -1
    if length < 0 or length > MAX_BODY:
        send_json(handler, {"error": "bad_length"}, 413)
        return True
    try:
        body = json.loads(handler.rfile.read(length) or b"[]")
    except ValueError:
        send_json(handler, {"error": "bad_json"}, 400)
        return True
    events = body if isinstance(body, list) else [body]
    events = [e for e in events[:MAX_EVENTS] if isinstance(e, dict)]
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds")
    with LOG_FILE.open("a", encoding="utf-8") as out:
        for event in events:
            event.setdefault("serverTime", now)
            out.write(json.dumps(event, ensure_ascii=False, default=str) + "\n")
    send_json(handler, {"ok": True, "written": len(events)}, 200)
    return True
