"""Add an AI contributor to a project's metadata in one command.

Reads the project's current ai_contributors, adds the given name/role pairs
(skipping names already present), PATCHes the list back, then re-reads the
project and checks that every requested contributor is there.

Usage (PowerShell):
  $env:PROJECTS_API_TOKEN = "<write token>"
  python scripts/tools/add_ai_contributor.py codelens --name "Claude Code" --role "AI Developer"
  python scripts/tools/add_ai_contributor.py codelens --name "ChatGPT" --role "AI Prompt Engineer" --api-url http://127.0.0.1:8001

Options:
  --name / --role   repeatable; pairs are matched by position
  --api-url         default: PROJECTS_API_URL env, else https://roveuth.com
  --dry-run         show what would be written, do not PATCH
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

DEFAULT_API = "https://roveuth.com"


def _request(method, url, token=None, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Accept", "application/json")
    # Cloudflare blocks Python's default urllib agent with 403; send a plain client name.
    req.add_header("User-Agent", "robinlab-tools/1.0")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_project(api, slug):
    return _request("GET", f"{api}/api/projects/{slug}")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("slug")
    p.add_argument("--name", action="append", required=True)
    p.add_argument("--role", action="append", required=True)
    p.add_argument("--api-url", default=os.environ.get("PROJECTS_API_URL") or DEFAULT_API)
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args(argv)

    if len(args.name) != len(args.role):
        p.error("each --name needs a matching --role")
    api = args.api_url.strip().rstrip("/")
    token = os.environ.get("PROJECTS_API_TOKEN", "").strip()
    if not args.dry_run and not token:
        p.error("PROJECTS_API_TOKEN is not set")

    try:
        project = get_project(api, args.slug)
    except urllib.error.HTTPError as exc:
        print(f"Cannot read project '{args.slug}': HTTP {exc.code}")
        return 1

    current = list(project.get("ai_contributors") or [])
    names = {c["name"].strip().lower() for c in current}
    merged = [{"name": c["name"], "role": c["role"]} for c in current]
    for name, role in zip(args.name, args.role):
        if name.strip().lower() in names:
            print(f"skip (already present): {name}")
            continue
        merged.append({"name": name.strip(), "role": role.strip()})
        names.add(name.strip().lower())

    if len(merged) == len(current):
        print("Nothing to add; the project already lists these contributors.")
        return 0

    print(f"{args.slug} @ {api}")
    print("new ai_contributors:", json.dumps(merged, ensure_ascii=False))
    if args.dry_run:
        print("dry run: nothing written")
        return 0

    try:
        _request("PATCH", f"{api}/api/projects/{args.slug}", token=token, body={"ai_contributors": merged})
        after = get_project(api, args.slug)
    except urllib.error.HTTPError as exc:
        print(f"Write failed: HTTP {exc.code} {exc.read().decode('utf-8', 'replace')[:200]}")
        return 1

    stored = {c["name"].strip().lower() for c in after.get("ai_contributors") or []}
    missing = [n for n in args.name if n.strip().lower() not in stored]
    if missing:
        print("Verification FAILED, not stored:", ", ".join(missing))
        return 1
    print("Verified: live API now lists", ", ".join(args.name))
    return 0


if __name__ == "__main__":
    sys.exit(main())
