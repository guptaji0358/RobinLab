"""Persistence guarantees: restarts keep data, and migrations copy without loss.

PostgreSQL tests run only when PROJECTS_TEST_PG_URL names an empty, disposable
database. They DROP its tables.
"""

from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from scripts.projects_service import db
from scripts.projects_service.app import app
from scripts.projects_service.db import check_database_config, get_connection, init_db
from scripts.projects_service.migrate_sqlite_to_pg import (
    migrate_sqlite_to_pg,
    verify_pg_migration,
)

PG_URL = os.environ.get("PROJECTS_TEST_PG_URL", "").strip()
AUTH = {"Authorization": "Bearer test-token"}
TABLES = (
    "schema_migrations, project_contributors, metadata_entries, "
    "contributors, projects, project_types, companion_profiles"
)


class ConfigTests(unittest.TestCase):
    def test_production_never_falls_back_to_sqlite(self):
        with mock.patch.dict(os.environ, {"PROJECTS_ENV": "production", "DATABASE_URL": ""}):
            with self.assertRaises(RuntimeError):
                check_database_config()
            with self.assertRaises(RuntimeError):
                with get_connection():
                    pass

    def test_unrecognised_url_is_rejected_without_leaking_it(self):
        with mock.patch.dict(os.environ, {"DATABASE_URL": "mysql://u:secret@h/d"}):
            with self.assertRaises(RuntimeError) as ctx:
                check_database_config()
        self.assertNotIn("secret", str(ctx.exception))


def restart():
    db.close_pg_pool()
    init_db()


class SQLiteEnv(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = mock.patch.dict(os.environ, {
            "DATABASE_URL": "", "PROJECTS_API_TOKEN": "test-token",
            "PROJECTS_DB_PATH": str(Path(tmp.name) / "t.db")})
        env.start()
        self.addCleanup(env.stop)


class PostgresEnv(unittest.TestCase):
    def setUp(self):
        env = mock.patch.dict(os.environ, {
            "DATABASE_URL": PG_URL, "PROJECTS_API_TOKEN": "test-token",
            "PROJECTS_ENV": "production"})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(db.close_pg_pool)
        self._drop()

    def _drop(self):
        import psycopg

        with psycopg.connect(PG_URL) as conn:
            conn.execute(f"DROP TABLE IF EXISTS {TABLES}")


class LifecycleMixin:
    """Run against whichever database the environment selects."""

    def _slugs(self, client):
        return [p["slug"] for p in client.get("/api/projects").json()]

    def test_changes_survive_restart(self):
        with TestClient(app) as client:
            self.assertEqual(client.post("/api/projects", headers=AUTH,
                                         json={"slug": "kept", "title": "Kept"}).status_code, 201)
            client.delete("/api/projects/motiva", headers=AUTH)
            client.patch("/api/projects/pywix", headers=AUTH,
                         json={"ai_contributors": [], "built_with": ""})
        restart()
        with TestClient(app) as client:
            self.assertEqual(client.get("/health").status_code, 200)
            self.assertIn("kept", self._slugs(client))
            self.assertNotIn("motiva", self._slugs(client))
            pywix = client.get("/api/projects/pywix").json()
            self.assertEqual(pywix["ai_contributors"], [])
            self.assertEqual(pywix["built_with"], "")

    def test_existing_database_is_adopted_without_seeding(self):
        init_db()
        with get_connection() as conn:
            conn.execute("DELETE FROM projects")
            conn.execute("DROP TABLE schema_migrations")
        init_db()
        with TestClient(app) as client:
            self.assertEqual(self._slugs(client), [])


class SQLiteLifecycleTests(LifecycleMixin, SQLiteEnv):
    pass


@unittest.skipUnless(PG_URL, "PROJECTS_TEST_PG_URL not set")
class PostgresTests(LifecycleMixin, PostgresEnv):
    def test_migration_keeps_values_and_is_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "old.db"
            init_db(source)
            raw = sqlite3.connect(source)
            raw.execute("UPDATE projects SET title = 'Edited', built_with = 'Python' "
                        "WHERE slug = 'pywix'")
            raw.execute("INSERT INTO contributors (name, role) VALUES ('A', 'B')")
            raw.execute("INSERT INTO project_contributors (project_id, contributor_id) "
                        "VALUES (1, 1)")
            raw.execute("INSERT INTO metadata_entries (key) VALUES ('k')")
            raw.commit()
            raw.close()

            first = migrate_sqlite_to_pg(source)
            self.assertEqual(first["projects"], 4)
            self.assertEqual(set(migrate_sqlite_to_pg(source).values()), {0})
            report = verify_pg_migration(source)
            self.assertEqual((report["missing"], report["different"]), ([], []))
            self.assertEqual(report["counts"]["projects"], {"sqlite": 4, "postgres": 4})
            self.assertTrue(list(Path(tmp).glob("old.db.*.bak")))


if __name__ == "__main__":
    unittest.main()
