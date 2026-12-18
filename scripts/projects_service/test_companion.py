"""Companion sync endpoints, on SQLite and (if configured) PostgreSQL."""

from __future__ import annotations

import hashlib
import unittest

from fastapi.testclient import TestClient

from scripts.projects_service import test_persistence as base
from scripts.projects_service.app import app
from scripts.projects_service.companion import MAX_BODY_BYTES
from scripts.projects_service.db import get_connection

CODE = "ABCD2345EFGH6723IJKL4567MN"
OTHER = "Z" * 26


def auth(code=CODE):
    return {"Authorization": f"Bearer {code}"}


def body(version, **data):
    return {"version": version, "schema_version": 1, "data": data}


class CompanionCases:
    def setUp(self):
        super().setUp()
        self.client = TestClient(app)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def put(self, payload, code=CODE):
        return self.client.put("/api/companion", headers=auth(code), json=payload)

    def get(self, code=CODE):
        return self.client.get("/api/companion", headers=auth(code))

    def test_create_read_update_delete(self):
        self.assertEqual(self.get().status_code, 404)
        self.assertEqual(self.put(body(0, epoch=0)).json(), {"version": 1})
        saved = self.get()
        self.assertEqual(saved.json()["data"], {"epoch": 0})
        self.assertEqual(saved.headers["cache-control"], "no-store")
        self.assertEqual(self.put(body(1, epoch=1)).json(), {"version": 2})
        self.assertEqual(self.client.delete("/api/companion", headers=auth()).status_code, 204)
        self.assertEqual(self.get().status_code, 404)

    def test_stale_writes_are_refused(self):
        self.put(body(0, epoch=0))
        self.put(body(1, epoch=1))
        self.assertEqual(self.put(body(1, epoch=9)).status_code, 409)
        self.assertEqual(self.put(body(0, epoch=9)).status_code, 409)
        self.assertEqual(self.get().json()["data"], {"epoch": 1})

    def test_deleted_profile_is_not_recreated_by_an_old_copy(self):
        self.put(body(0, epoch=0))
        self.client.delete("/api/companion", headers=auth())
        self.assertEqual(self.put(body(1, epoch=0)).status_code, 404)
        self.assertEqual(self.get().status_code, 404)

    def test_codes_are_isolated_and_stored_only_as_hashes(self):
        self.put(body(0, epoch=0))
        self.assertEqual(self.get(OTHER).status_code, 404)
        grouped = "-".join(CODE[i:i + 4] for i in range(0, len(CODE), 4)).lower()
        self.assertEqual(self.get(grouped).status_code, 200)
        with get_connection() as conn:
            row = conn.execute("SELECT * FROM companion_profiles").fetchone()
        self.assertEqual(row["code_hash"], hashlib.sha256(CODE.encode()).hexdigest())
        self.assertNotIn(CODE, str(dict(row)))

    def test_bad_requests(self):
        self.assertEqual(self.client.get("/api/companion").status_code, 401)
        self.assertEqual(self.get("short").status_code, 401)
        self.assertEqual(self.get("test-token").status_code, 401)
        self.assertEqual(self.put(body(0, password="x")).status_code, 422)
        self.assertEqual(self.put({"version": 0, "data": {}}).status_code, 422)
        for raw in (b"not json", b'{"version":0,"schema_version":1,"data":{"brain":NaN}}'):
            res = self.client.put("/api/companion", headers=auth(), content=raw)
            self.assertEqual(res.status_code, 422, raw)
        big = body(0, brain="x" * MAX_BODY_BYTES)
        self.assertEqual(self.put(big).status_code, 413)
        self.assertEqual(self.get().status_code, 404)

    def test_profile_survives_restart(self):
        self.put(body(0, brain={"visits": 3}))
        base.restart()
        self.assertEqual(self.get().json()["data"], {"brain": {"visits": 3}})


class SQLiteCompanionTests(CompanionCases, base.SQLiteEnv):
    pass


@unittest.skipUnless(base.PG_URL, "PROJECTS_TEST_PG_URL not set")
class PostgresCompanionTests(CompanionCases, base.PostgresEnv):
    pass


if __name__ == "__main__":
    unittest.main()
