#!/usr/bin/env python3
"""LIAS Automation: git commit, with an explicit opt-in push.

Invoked by the LIAS runner with JSON on stdin (see ../manifests/git-commit-push.json):

  {"paths": ["a.html", "folder/"],          # required, non-empty array of paths
   "message": "...",                        # required
   "push": false,                           # required boolean. Commit authorization never implies push.
   "push_branch": "<current branch>",       # required when push is true; must equal the checked-out branch
   "expected_unpushed": 1,                  # required when push is true; must equal the real unpushed count
   "log": "short|long|none"}                # optional

Safety rules (each one stops the run with status "error" and changes nothing further):
  * Unknown keys, a missing "push", or a wrong type is refused (the runner's schema check
    rejects these before this script runs; this script re-checks them as a second guard).
  * Broad pathspecs ('.', '-A', '*', ...) and anything starting with '-' are refused.
  * Commits only the listed paths (git commit --only), never other staged files.
  * Push happens only when push is true. It pushes the checked-out branch to origin, and only
    after the unpushed range (origin/<branch>..HEAD) has been inspected: the number of commits must
    equal expected_unpushed, and every file those commits touch must lie inside the listed paths.
    Otherwise nothing is pushed and the local commit is left in place for review.
"""
import json
import subprocess
import sys

FORBIDDEN = {".", "-A", "-a", "--all", "*", ":/", "./"}
# Keep in step with the model that writes the commit (change here when the model changes).
TRAILER = "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
# Pathspec glob and magic characters: a path must name one file or folder exactly.
GLOB_CHARS = set("*?[]")
ALLOWED_KEYS = {"paths", "message", "push", "push_branch", "expected_unpushed", "log"}
LOG_MODES = {"short", "long", "none"}


def git(*args):
    p = subprocess.run(["git", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    return p.returncode, (p.stdout + p.stderr).strip()


def out(status, **kw):
    print(json.dumps({"status": status, "result": kw}))
    sys.exit(0 if status == "success" else 1)


def under_allowed(path, allowed):
    """True when a repo-relative file path is one of the allowed paths or inside an allowed folder."""
    for a in allowed:
        a = a.rstrip("/")
        if path == a or path.startswith(a + "/"):
            return True
    return False


def check_input(data):
    if not isinstance(data, dict):
        out("error", error="STOP: input must be a JSON object")
    unknown = set(data) - ALLOWED_KEYS
    if unknown:
        out("error", error=f"STOP: unknown input keys refused: {sorted(unknown)}")
    if "push" not in data or not isinstance(data["push"], bool):
        out("error", error="STOP: 'push' is required and must be true or false (no default)")
    paths = data.get("paths")
    if not isinstance(paths, list) or not paths or not all(isinstance(p, str) and p.strip() for p in paths):
        out("error", error="STOP: 'paths' must be a non-empty array of strings")
    message = data.get("message")
    if not isinstance(message, str) or not message.strip():
        out("error", error="STOP: 'message' is required")
    bad = [p for p in paths if p.strip() in FORBIDDEN or p.startswith("-") or p.startswith(":")
           or (GLOB_CHARS & set(p))]
    if bad:
        out("error", error=f"STOP: refused broad/unsafe paths (globs and pathspec magic are not allowed): {bad}")
    if data.get("log", "short") not in LOG_MODES:
        out("error", error="STOP: 'log' must be short, long or none")
    if data["push"]:
        if not isinstance(data.get("push_branch"), str) or not data["push_branch"].strip():
            out("error", error="STOP: push=true requires 'push_branch' (the checked-out branch name)")
        eu = data.get("expected_unpushed")
        if not isinstance(eu, int) or isinstance(eu, bool) or eu < 1:
            out("error", error="STOP: push=true requires 'expected_unpushed' (integer >= 1)")
    return paths, message.strip()


def inspect_unpushed(branch, expected, paths):
    """Refuse the push unless the exact unpushed range is what the caller approved."""
    code, _ = git("rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}")
    if code:
        out("error", error=f"STOP: origin/{branch} does not exist; push by hand after review")
    _, revs = git("rev-list", f"origin/{branch}..HEAD")
    commits = [c for c in revs.splitlines() if c]
    if len(commits) != expected:
        out("error", error=f"STOP: unpushed range has {len(commits)} commit(s), expected {expected}; nothing pushed",
            unpushed=commits)
    # Every file touched by every commit in the range, not the net tree diff: a commit that
    # touches an out-of-scope file and a later commit that reverts it must still be refused.
    _, files_out = git("log", "--name-only", "--format=", f"origin/{branch}..HEAD")
    files = sorted({f for f in files_out.splitlines() if f})
    outside = [f for f in files if not under_allowed(f, paths)]
    if outside:
        out("error", error="STOP: unpushed commits touch files outside the approved paths; nothing pushed",
            outside=outside)
    return commits


def main():
    try:
        data = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError as exc:
        out("error", error=f"STOP: input is not valid JSON: {exc}")
    paths, message = check_input(data)

    code, o = git("rev-parse", "--show-toplevel")
    if code:
        out("error", error="STOP: not a git repository: " + o)
    _, branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if branch == "HEAD":
        out("error", error="STOP: detached HEAD; refusing to commit or push")

    code, o = git("add", "--", *paths)
    if code:
        out("error", error="FAILED: git add: " + o)
    code, o = git("diff", "--cached", "--quiet", "--", *paths)
    if code == 0:
        out("error", error="STOP: nothing staged for the given paths")
    code, o = git("commit", "-m", message, "-m", TRAILER, "--only", "--", *paths)
    if code:
        out("error", error="FAILED: git commit: " + o)

    pushed = None
    if data["push"]:
        if data["push_branch"].strip() != branch:
            out("error", error=f"STOP: push_branch {data['push_branch']!r} is not the checked-out branch {branch!r}; commit is local")
        commits = inspect_unpushed(branch, data["expected_unpushed"], paths)
        code, o = git("push", "origin", branch)
        if code:
            out("error", error="FAILED: git push (commit is local): " + o)
        pushed = {"branch": branch, "commits": commits}

    _, head = git("log", "-1", "--format=%h %s")
    res = {"commit": head, "pushed": pushed}
    log = data.get("log", "short")
    if log == "short":
        res["log"] = git("log", "--oneline", "-5")[1]
    elif log == "long":
        res["log"] = git("log", "-5", "--stat")[1]
    out("success", **res)


if __name__ == "__main__":
    main()
