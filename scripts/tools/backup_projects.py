"""Snapshot every record in the cloud Projects database through its public API.

Read-only and needs no token. Writes out/backups/projects-<timestamp>.json.
Run it before and after a deploy; --compare fails if any record was lost or changed:

  python scripts/tools/backup_projects.py
  python scripts/tools/backup_projects.py --compare out/backups/projects-<earlier>.json

This is a logical export for verification and manual recovery, not a replacement
for the database host's own backups or pg_dump.
"""

import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# table -> (endpoint, identity field)
TABLES = {
    "project_types": ("/api/project-types", "slug"),
    "projects": ("/api/projects", "slug"),
    "contributors": ("/api/contributors", "id"),
    "metadata": ("/api/metadata", "key"),
}


def fetch(url):
    req = urllib.request.Request(url)
    req.add_header("Accept", "application/json")
    # Cloudflare blocks Python's default urllib agent with 403.
    req.add_header("User-Agent", "robinlab-tools/1.0")
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def compare(before, after):
    """Return one line per record that disappeared or changed."""
    problems = []
    for table, (_, key) in TABLES.items():
        now = {row[key]: row for row in after.get(table, [])}
        for row in before.get(table, []):
            if row[key] not in now:
                problems.append(f"{table}:{row[key]} is missing")
            elif now[row[key]] != row:
                fields = sorted(k for k in set(row) | set(now[row[key]]) if row.get(k) != now[row[key]].get(k))
                problems.append(f"{table}:{row[key]} changed ({', '.join(fields)})")
    return problems


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--api-url", default=os.environ.get("PROJECTS_API_URL") or "https://roveuth.com")
    p.add_argument("--out", default=str(ROOT / "out" / "backups"))
    p.add_argument("--compare", help="an earlier snapshot to check against")
    args = p.parse_args(argv)

    api = args.api_url.strip().rstrip("/")
    snapshot = {table: fetch(api + path) for table, (path, _) in TABLES.items()}

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    target = out / f"projects-{stamp}.json"
    target.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")
    print("saved", target)
    print("records:", {table: len(rows) for table, rows in snapshot.items()})

    if args.compare:
        problems = compare(json.loads(Path(args.compare).read_text(encoding="utf-8")), snapshot)
        print("\n".join(problems) or "no record lost or changed")
        return 1 if problems else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
