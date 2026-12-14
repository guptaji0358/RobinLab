"""Unit and integration tests for scripts/projects_service."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from scripts.projects_service.app import app
from scripts.projects_service.db import init_db


class ProjectsServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmp.name) / "test_projects.db"
        os.environ["PROJECTS_DB_PATH"] = str(self._db_path)
        os.environ["PROJECTS_API_TOKEN"] = "test-secret-token"
        self._auth = {"Authorization": "Bearer test-secret-token"}
        init_db(self._db_path)
        self.client = TestClient(app)

    def tearDown(self) -> None:
        os.environ.pop("PROJECTS_DB_PATH", None)
        os.environ.pop("PROJECTS_API_TOKEN", None)
        self._tmp.cleanup()

    def test_health(self) -> None:
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok"})

    def test_project_types_and_crud(self) -> None:
        # Create project type with roveuth.com/logos icon URL
        t_res = self.client.post(
            "/api/project-types",
            headers=self._auth,
            json={
                "slug": "python-cli",
                "label": "Python CLI",
                "icon_url": "/api/collection/file?path=LOGO%2Fpython.png",
                "icon_alt": "Python",
            },
        )
        self.assertEqual(t_res.status_code, 201)
        ptype = t_res.json()
        self.assertEqual(ptype["slug"], "python-cli")

        # Create project without contributors -> contributors must be []
        p_res = self.client.post(
            "/api/projects",
            headers=self._auth,
            json={
                "slug": "sample-tool",
                "title": "Sample Tool",
                "description": "A test project.",
                "url": "/projects/Sample/",
                "accent_color": "#4fe3c1",
                "type_id": ptype["id"],
            },
        )
        self.assertEqual(p_res.status_code, 201)
        proj = p_res.json()
        self.assertEqual(proj["contributors"], [])
        self.assertEqual(
            proj["effective_icon_url"],
            "/api/collection/file?path=LOGO%2Fpython.png",
        )

        # Override icon_url on project
        patch_res = self.client.patch(
            "/api/projects/sample-tool",
            headers=self._auth,
            json={"icon_url": "/api/collection/file?path=LOGO%2Fgithub%2Fgithub.png"},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(
            patch_res.json()["effective_icon_url"],
            "/api/collection/file?path=LOGO%2Fgithub%2Fgithub.png",
        )

        # List projects (4 seeded + 1 created = 5)
        list_res = self.client.get("/api/projects")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.json()), 5)

        # Delete project
        del_res = self.client.delete("/api/projects/sample-tool", headers=self._auth)
        self.assertEqual(del_res.status_code, 204)
        self.assertEqual(self.client.get("/api/projects/sample-tool").status_code, 404)

    def test_manual_contributor_assignment_and_removal(self) -> None:
        c1 = self.client.post(
            "/api/contributors",
            headers=self._auth,
            json={"name": "Robin Gupta", "role": "Creator"},
        ).json()
        c2 = self.client.post(
            "/api/contributors",
            headers=self._auth,
            json={"name": "Alex Rivera", "role": "Design"},
        ).json()

        self.client.post(
            "/api/projects",
            headers=self._auth,
            json={"slug": "collab-app", "title": "Collab App"},
        )

        # Assign contributors explicitly
        put_res = self.client.put(
            "/api/projects/collab-app/contributors",
            headers=self._auth,
            json={
                "contributors": [
                    {"contributor_id": c1["id"], "role_override": "Lead", "sort_order": 1},
                    {"contributor_id": c2["id"], "sort_order": 2},
                ]
            },
        )
        self.assertEqual(put_res.status_code, 200)
        contribs = put_res.json()["contributors"]
        self.assertEqual([c["name"] for c in contribs], ["Robin Gupta", "Alex Rivera"])
        self.assertEqual(contribs[0]["role_override"], "Lead")

        # Remove all contributors
        clear_res = self.client.put(
            "/api/projects/collab-app/contributors",
            headers=self._auth,
            json={"contributors": []},
        )
        self.assertEqual(clear_res.status_code, 200)
        self.assertEqual(clear_res.json()["contributors"], [])

    def test_write_endpoints_require_bearer_token(self) -> None:
        # GET endpoints remain publicly accessible
        self.assertEqual(self.client.get("/api/projects").status_code, 200)
        self.assertEqual(self.client.get("/api/project-types").status_code, 200)
        self.assertEqual(self.client.get("/api/contributors").status_code, 200)

        # Missing token -> 401
        self.assertEqual(
            self.client.post("/api/projects", json={"slug": "x", "title": "X"}).status_code,
            401,
        )
        # Invalid token -> 401
        bad = {"Authorization": "Bearer wrong-token"}
        self.assertEqual(
            self.client.post(
                "/api/project-types", headers=bad, json={"slug": "t", "label": "T"}
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.post(
                "/api/contributors", headers=bad, json={"name": "A"}
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.patch("/api/projects/x", headers=bad, json={"title": "Y"}).status_code,
            401,
        )
        self.assertEqual(
            self.client.delete("/api/projects/x", headers=bad).status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/projects/x/contributors", headers=bad, json={"contributors": []}
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.put(
                "/api/metadata/test-key",
                headers=bad,
                json={"contributors": [], "values": ["v1"]},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.delete("/api/metadata/test-key", headers=bad).status_code,
            401,
        )

    def test_seeded_projects_and_idempotency(self) -> None:
        # Re-run init_db to verify idempotency
        init_db(self._db_path)
        res = self.client.get("/api/projects")
        self.assertEqual(res.status_code, 200)
        projects = res.json()
        self.assertEqual(
            [p["slug"] for p in projects],
            ["pywix", "codelens", "contact-book", "motiva"],
        )
        for p in projects:
            self.assertEqual(p["contributors"], [])
            self.assertEqual(p["type"]["slug"], "desktop-app")
            self.assertEqual(p["built_with"], "Claude Code")
            if p["slug"] == "pywix":
                self.assertEqual(
                    p["ai_contributors"],
                    [
                        {"name": "Claude Code", "role": "AI Developer"},
                        {"name": "ChatGPT", "role": "AI Prompt Engineer"},
                    ],
                )
            elif p["slug"] == "codelens":
                self.assertEqual(
                    p["ai_contributors"],
                    [
                        {"name": "Claude Code", "role": "AI Developer"},
                        {"name": "ChatGPT", "role": "AI Prompt Engineer"},
                    ],
                )
            else:
                self.assertEqual(p["ai_contributors"], [])

    def test_built_with_field(self) -> None:
        create_res = self.client.post(
            "/api/projects",
            headers=self._auth,
            json={"slug": "no-tool", "title": "No Tool"},
        )
        self.assertEqual(create_res.status_code, 201)
        self.assertIsNone(create_res.json()["built_with"])

        patch_res = self.client.patch(
            "/api/projects/no-tool",
            headers=self._auth,
            json={"built_with": "Python"},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.json()["built_with"], "Python")

        ai_res = self.client.patch(
            "/api/projects/no-tool",
            headers=self._auth,
            json={
                "ai_contributors": [
                    {"name": "Claude Code", "role": "AI Developer"},
                    {"name": "ChatGPT", "role": "AI Prompt Engineer"},
                ]
            },
        )
        self.assertEqual(ai_res.status_code, 200)
        self.assertEqual(
            ai_res.json()["ai_contributors"],
            [
                {"name": "Claude Code", "role": "AI Developer"},
                {"name": "ChatGPT", "role": "AI Prompt Engineer"},
            ],
        )

    def test_metadata_key_value_crud(self) -> None:
        put_res = self.client.put(
            "/api/metadata/platforms",
            headers=self._auth,
            json={"contributors": ["robin"], "values": ["Windows", "Desktop"]},
        )
        self.assertEqual(put_res.status_code, 200)
        self.assertEqual(put_res.json()["values"], ["Windows", "Desktop"])

        get_res = self.client.get("/api/metadata/platforms")
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.json()["contributors"], ["robin"])

        list_res = self.client.get("/api/metadata")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.json()), 1)

        del_res = self.client.delete("/api/metadata/platforms", headers=self._auth)
        self.assertEqual(del_res.status_code, 204)
        self.assertEqual(self.client.get("/api/metadata/platforms").status_code, 404)


if __name__ == "__main__":
    unittest.main()
