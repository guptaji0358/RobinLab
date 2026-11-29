"""Tests for folder-based skill discovery and loading in devserver.skills."""

import io
import json
import sys
import unittest
import urllib.parse
from pathlib import Path
from unittest.mock import patch

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from devserver.core.caches import listing_cache, skills_cache  # noqa: E402
from devserver.skills.ids import skill_folder_name, skill_id  # noqa: E402
from devserver.skills.routes import serve_skill, serve_skills_list  # noqa: E402


TREE_FILES = [
    {"path": "Ai/Skills/old-flat-skill.md", "name": "old-flat-skill.md", "folder": "Ai/Skills", "size": 100},
    {"path": "Ai/Skills/Missing-Skill-File/notes.md", "name": "notes.md", "folder": "Ai/Skills/Missing-Skill-File", "size": 50},
    {"path": "Ai/Skills/Python-Expert/SKILL.md", "name": "SKILL.md", "folder": "Ai/Skills/Python-Expert", "size": 240, "uploadedAt": "2026-01-03T00:00:00Z"},
    {"path": "Ai/Skills/Python-Expert/README.md", "name": "README.md", "folder": "Ai/Skills/Python-Expert", "size": 50},
    {"path": "Ai/Skills/Python-Expert/references/SKILL.md", "name": "SKILL.md", "folder": "Ai/Skills/Python-Expert/references", "size": 60},
    {"path": "Ai/Skills/Git-Expert/SKILL.md", "name": "SKILL.md", "folder": "Ai/Skills/Git-Expert", "size": 110},
]

FILE_BODIES = {
    "Ai/Skills/Python-Expert/SKILL.md": (
        "---\n"
        "description: Idiomatic Python guidance.\n"
        "---\n"
        "# Python Expert\n"
        "## Type Hints\n"
        "## Testing\n"
    ),
    "Ai/Skills/Git-Expert/SKILL.md": "Always write clear commit messages.\n",
}


class _FakeConn:
    def close(self) -> None:
        pass


class _FakeResp:
    def __init__(self, status: int, body: bytes) -> None:
        self.status = status
        self._body = body

    def read(self) -> bytes:
        return self._body


class _FakeHandler:
    def __init__(self, command: str = "GET") -> None:
        self.token = "test-token"
        self.command = command
        self.status = 0
        self.headers: dict[str, str] = {}
        self.wfile = io.BytesIO()

    def send_response(self, code: int) -> None:
        self.status = code

    def send_header(self, key: str, value: str) -> None:
        self.headers[key] = value

    def end_headers(self) -> None:
        pass


def _fake_stream(_token: str, path: str):
    if path in FILE_BODIES:
        return _FakeConn(), _FakeResp(200, FILE_BODIES[path].encode("utf-8"))
    return _FakeConn(), _FakeResp(404, b"Not found")


class SkillsDiscoveryTests(unittest.TestCase):
    def setUp(self) -> None:
        skills_cache["at"] = 0
        skills_cache["items"] = None
        listing_cache["at"] = 0
        listing_cache["files"] = None
        listing_cache["thumbs"] = None

    def test_skill_folder_name_filters_correctly(self) -> None:
        self.assertEqual(skill_folder_name(TREE_FILES[2]), "Python-Expert")
        self.assertEqual(skill_folder_name(TREE_FILES[5]), "Git-Expert")
        self.assertIsNone(skill_folder_name(TREE_FILES[0]))  # flat file
        self.assertIsNone(skill_folder_name(TREE_FILES[1]))  # missing SKILL.md
        self.assertIsNone(skill_folder_name(TREE_FILES[3]))  # README.md
        self.assertIsNone(skill_folder_name(TREE_FILES[4]))  # nested SKILL.md
        self.assertEqual(skill_id("Python-Expert"), "python-expert")

    def test_serve_skills_list_and_serve_skill(self) -> None:
        listing = {"files": TREE_FILES, "thumbs": {}}
        with (
            patch("devserver.skills.store.get_listing", return_value=listing),
            patch("devserver.skills.routes.get_listing", return_value=listing),
            patch("devserver.skills.store.open_file_stream", side_effect=_fake_stream),
            patch("devserver.skills.routes.open_file_stream", side_effect=_fake_stream),
        ):
            h = _FakeHandler()
            serve_skills_list(h)
            self.assertEqual(h.status, 200)
            payload = json.loads(h.wfile.getvalue().decode("utf-8"))
            self.assertEqual(payload["count"], 2)
            self.assertEqual([s["id"] for s in payload["skills"]], ["git-expert", "python-expert"])
            self.assertEqual(payload["skills"][0]["title"], "Git-Expert")
            self.assertEqual(payload["skills"][1]["title"], "Python Expert")
            self.assertEqual(payload["skills"][1]["skillName"], "Python-Expert")
            self.assertEqual(payload["skills"][1]["sections"], ["Type Hints", "Testing"])

            h2 = _FakeHandler()
            serve_skill(h2, urllib.parse.urlsplit("/api/collection/skill?id=python-expert&download=1"))
            self.assertEqual(h2.status, 200)
            self.assertEqual(h2.headers.get("Content-Disposition"), 'attachment; filename="Python-Expert.md"')
            self.assertEqual(h2.wfile.getvalue().decode("utf-8"), FILE_BODIES["Ai/Skills/Python-Expert/SKILL.md"])

            h3 = _FakeHandler()
            serve_skill(h3, urllib.parse.urlsplit("/api/collection/skill?id=old-flat-skill"))
            self.assertEqual(h3.status, 404)

            h4 = _FakeHandler()
            serve_skill(h4, urllib.parse.urlsplit("/api/collection/skill?id=missing-skill-file"))
            self.assertEqual(h4.status, 404)


if __name__ == "__main__":
    unittest.main()
