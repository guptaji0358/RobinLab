"""Tests for the git-commit-push automation safeguards.

Every test works in throwaway repositories (a bare "origin" and a working clone) under a
temporary directory, so nothing touches the real project repository or any real remote.
"""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
SCRIPT = PROJECT_ROOT / ".claude" / "lias" / "automation" / "scripts" / "git_commit_push.py"


def git(cwd, *args):
    p = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8")
    if p.returncode:
        raise RuntimeError(f"git {args} failed: {p.stderr}")
    return p.stdout.strip()


def run_script(cwd, payload):
    raw = payload if isinstance(payload, str) else json.dumps(payload)
    p = subprocess.run(
        ["python", str(SCRIPT)], cwd=cwd, input=raw, capture_output=True, text=True, encoding="utf-8"
    )
    try:
        return p.returncode, json.loads(p.stdout)
    except json.JSONDecodeError:
        raise AssertionError(f"script produced no JSON: rc={p.returncode} out={p.stdout!r} err={p.stderr!r}")


class GitCommitPushTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        root = Path(self._tmp.name)
        self.origin = root / "origin.git"
        self.work = root / "work"
        git(root, "init", "--bare", "-b", "main", str(self.origin))
        self.work.mkdir()
        git(self.work, "init", "-b", "main")
        git(self.work, "config", "user.email", "test@example.invalid")
        git(self.work, "config", "user.name", "Test")
        git(self.work, "remote", "add", "origin", str(self.origin))
        self._write("base.txt", "base\n")
        git(self.work, "add", "base.txt")
        git(self.work, "commit", "-m", "base")
        git(self.work, "push", "-u", "origin", "main")

    def tearDown(self):
        self._tmp.cleanup()

    # helpers
    def _write(self, rel, text):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")

    def _remote_head(self):
        return git(self.origin, "rev-parse", "refs/heads/main")

    def _local_head(self):
        return git(self.work, "rev-parse", "HEAD")

    def _commit_count(self):
        return int(git(self.work, "rev-list", "--count", "HEAD"))

    # commit-only behaviour
    def test_commit_only_without_push_leaves_remote_untouched(self):
        self._write("a.html", "<p>a</p>\n")
        before = self._remote_head()
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": False})
        self.assertEqual(rc, 0, res)
        self.assertEqual(res["status"], "success")
        self.assertIsNone(res["result"]["pushed"])
        self.assertEqual(self._remote_head(), before)
        self.assertIn("a.html", git(self.work, "show", "--name-only", "--format=", "HEAD"))

    def test_commit_carries_haiku_attribution_trailer(self):
        self._write("a.html", "a\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": False})
        self.assertEqual(rc, 0, res)
        body = git(self.work, "log", "-1", "--format=%B")
        self.assertIn("Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>", body)
        self.assertNotIn("Sonnet", body)

    def test_commit_only_takes_listed_paths_not_other_files(self):
        self._write("a.html", "a\n")
        self._write("b.html", "b\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": False})
        self.assertEqual(rc, 0, res)
        self.assertEqual(git(self.work, "show", "--name-only", "--format=", "HEAD").strip(), "a.html")
        self.assertIn("b.html", git(self.work, "status", "--porcelain"))

    # fail-closed input
    def test_missing_push_is_refused(self):
        self._write("a.html", "a\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a"})
        self.assertNotEqual(rc, 0)
        self.assertEqual(res["status"], "error")
        self.assertEqual(self._commit_count(), 1)

    def test_non_boolean_push_is_refused(self):
        self._write("a.html", "a\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": "true"})
        self.assertNotEqual(rc, 0)
        self.assertEqual(self._commit_count(), 1)

    def test_unknown_key_is_refused(self):
        self._write("a.html", "a\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": False, "branch": "x"})
        self.assertNotEqual(rc, 0)
        self.assertIn("unknown input keys", res["result"]["error"])
        self.assertEqual(self._commit_count(), 1)

    def test_invalid_json_is_refused(self):
        rc, res = run_script(self.work, "{not json")
        self.assertNotEqual(rc, 0)
        self.assertEqual(res["status"], "error")

    def test_push_true_without_expected_count_is_refused(self):
        self._write("a.html", "a\n")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main"})
        self.assertNotEqual(rc, 0)
        self.assertIn("expected_unpushed", res["result"]["error"])
        self.assertEqual(self._commit_count(), 1)

    def test_push_true_with_bool_expected_count_is_refused(self):
        self._write("a.html", "a\n")
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": True},
        )
        self.assertNotEqual(rc, 0)
        self.assertEqual(self._commit_count(), 1)

    # broad / magic paths
    def test_broad_and_magic_paths_are_refused(self):
        self._write("a.html", "a\n")
        for bad in [".", "./", "-A", "--all", "*", "*.html", "docs/*", "a?.html", "[ab].html", ":/", ":(glob)a.html", "-x"]:
            with self.subTest(path=bad):
                rc, res = run_script(self.work, {"paths": [bad], "message": "m", "push": False})
                self.assertNotEqual(rc, 0)
                self.assertEqual(res["status"], "error")
        self.assertEqual(self._commit_count(), 1)

    # staged-change guard
    def test_unexpected_staged_file_is_refused_and_not_committed(self):
        self._write("a.html", "a\n")
        self._write("other.html", "other\n")
        git(self.work, "add", "other.html")
        rc, res = run_script(self.work, {"paths": ["a.html"], "message": "Add a", "push": False})
        self.assertNotEqual(rc, 0)
        self.assertIn("other.html", res["result"]["staged_outside"])
        self.assertEqual(self._commit_count(), 1)

    def test_staged_file_inside_approved_folder_is_allowed(self):
        self._write("site/a.html", "a\n")
        self._write("site/b.html", "b\n")
        git(self.work, "add", "site/a.html")
        rc, res = run_script(self.work, {"paths": ["site"], "message": "Add site", "push": False})
        self.assertEqual(rc, 0, res)

    # push authorization
    def test_push_true_pushes_branch_to_branch_when_approved(self):
        self._write("a.html", "a\n")
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": 1},
        )
        self.assertEqual(rc, 0, res)
        self.assertEqual(res["result"]["pushed"]["branch"], "main")
        self.assertEqual(self._remote_head(), self._local_head())

    def test_wrong_push_branch_is_refused_before_commit(self):
        self._write("a.html", "a\n")
        before_remote = self._remote_head()
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "other", "expected_unpushed": 1},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("not the checked-out branch", res["result"]["error"])
        self.assertEqual(self._commit_count(), 1)
        self.assertEqual(self._remote_head(), before_remote)

    def test_wrong_expected_count_pushes_nothing(self):
        self._write("a.html", "a\n")
        before_remote = self._remote_head()
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": 2},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("expected 2", res["result"]["error"])
        self.assertEqual(self._remote_head(), before_remote)
        self.assertEqual(self._commit_count(), 2, "local commit must stay in place for review")

    def test_out_of_scope_commit_in_range_is_refused_even_if_reverted(self):
        # An earlier unpushed commit touched secret.txt; a later commit reverts it.
        self._write("secret.txt", "x\n")
        git(self.work, "add", "secret.txt")
        git(self.work, "commit", "-m", "add secret")
        git(self.work, "rm", "-q", "secret.txt")
        git(self.work, "commit", "-m", "remove secret")
        self._write("a.html", "a\n")
        before_remote = self._remote_head()
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": 3},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("secret.txt", res["result"]["outside"])
        self.assertEqual(self._remote_head(), before_remote)

    def test_missing_remote_branch_is_refused(self):
        git(self.work, "checkout", "-q", "-b", "feature")
        self._write("a.html", "a\n")
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "feature", "expected_unpushed": 1},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("feature", res["result"]["error"])
        self.assertEqual(self._commit_count(), 2)

    def test_range_is_computed_from_fresh_remote_not_stale_tracking_ref(self):
        # Local commit D is already on the remote, but the local origin/main tracking ref is stale
        # (still at base). Without a fresh fetch the range would be 2; with it, 1.
        self._write("d.txt", "d\n")
        git(self.work, "add", "d.txt")
        git(self.work, "commit", "-m", "D")
        git(self.work, "push", "origin", "main")
        git(self.work, "update-ref", "refs/remotes/origin/main", "HEAD~1")
        self._write("a.html", "a\n")
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": 1},
        )
        self.assertEqual(rc, 0, res)
        self.assertEqual(len(res["result"]["pushed"]["commits"]), 1)
        self.assertEqual(self._remote_head(), self._local_head())

    def test_fetch_failure_pushes_nothing(self):
        self._write("a.html", "a\n")
        before_remote = self._remote_head()
        git(self.work, "remote", "set-url", "origin", str(self.work / "does-not-exist.git"))
        rc, res = run_script(
            self.work,
            {"paths": ["a.html"], "message": "Add a", "push": True, "push_branch": "main", "expected_unpushed": 1},
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("could not fetch", res["result"]["error"])
        self.assertEqual(self._remote_head(), before_remote)


if __name__ == "__main__":
    unittest.main()
