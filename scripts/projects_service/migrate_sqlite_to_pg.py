"""Idempotent migration from local SQLite (projects.db) to PostgreSQL (DATABASE_URL).

Never overwrites existing production records (uses ON CONFLICT DO NOTHING).
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

from .db import get_db_path, init_db, is_postgres


def migrate_sqlite_to_pg(sqlite_path: Path | None = None) -> dict[str, int]:
    """Copy rows from SQLite to PostgreSQL without overwriting existing records."""
    if not is_postgres():
        raise RuntimeError("DATABASE_URL must be set to a PostgreSQL URL")

    src_path = sqlite_path or get_db_path()
    if not src_path.exists():
        raise FileNotFoundError(f"SQLite source not found: {src_path}")

    # Ensure target schema exists
    init_db()

    import psycopg
    from psycopg.rows import dict_row

    src = sqlite3.connect(str(src_path))
    src.row_factory = sqlite3.Row

    counts = {
        "project_types": 0,
        "projects": 0,
        "contributors": 0,
        "project_contributors": 0,
        "metadata_entries": 0,
    }

    try:
        with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as pg:
            # 1. project_types (map slug -> id)
            for r in src.execute("SELECT * FROM project_types").fetchall():
                cur = pg.execute(
                    """
                    INSERT INTO project_types (slug, label, icon_url, icon_alt, created_at)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (slug) DO NOTHING
                    """,
                    (r["slug"], r["label"], r["icon_url"], r["icon_alt"], r["created_at"]),
                )
                counts["project_types"] += cur.rowcount

            type_id_map = {
                r["slug"]: r["id"]
                for r in pg.execute("SELECT id, slug FROM project_types").fetchall()
            }
            src_type_slug_by_id = {
                r["id"]: r["slug"]
                for r in src.execute("SELECT id, slug FROM project_types").fetchall()
            }

            # 2. projects (map slug -> id)
            for r in src.execute("SELECT * FROM projects").fetchall():
                t_slug = src_type_slug_by_id.get(r["type_id"])
                pg_type_id = type_id_map.get(t_slug) if t_slug else None
                cur = pg.execute(
                    """
                    INSERT INTO projects (
                        slug, title, description, url, accent_color,
                        type_id, icon_url, is_featured, sort_order, created_at, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (slug) DO NOTHING
                    """,
                    (
                        r["slug"],
                        r["title"],
                        r["description"],
                        r["url"],
                        r["accent_color"],
                        pg_type_id,
                        r["icon_url"],
                        r["is_featured"],
                        r["sort_order"],
                        r["created_at"],
                        r["updated_at"],
                    ),
                )
                counts["projects"] += cur.rowcount

            # 3. contributors (insert if name+role not already present)
            src_contrib_to_pg: dict[int, int] = {}
            for r in src.execute("SELECT * FROM contributors").fetchall():
                existing = pg.execute(
                    "SELECT id FROM contributors WHERE name = %s AND role = %s",
                    (r["name"], r["role"]),
                ).fetchone()
                if existing:
                    src_contrib_to_pg[r["id"]] = existing["id"]
                else:
                    row = pg.execute(
                        """
                        INSERT INTO contributors (name, role, url, avatar_url, created_at)
                        VALUES (%s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (r["name"], r["role"], r["url"], r["avatar_url"], r["created_at"]),
                    ).fetchone()
                    src_contrib_to_pg[r["id"]] = row["id"]
                    counts["contributors"] += 1

            # 4. project_contributors
            proj_id_map = {
                r["slug"]: r["id"]
                for r in pg.execute("SELECT id, slug FROM projects").fetchall()
            }
            src_proj_slug_by_id = {
                r["id"]: r["slug"]
                for r in src.execute("SELECT id, slug FROM projects").fetchall()
            }
            for r in src.execute("SELECT * FROM project_contributors").fetchall():
                p_slug = src_proj_slug_by_id.get(r["project_id"])
                pg_pid = proj_id_map.get(p_slug) if p_slug else None
                pg_cid = src_contrib_to_pg.get(r["contributor_id"])
                if pg_pid and pg_cid:
                    cur = pg.execute(
                        """
                        INSERT INTO project_contributors (
                            project_id, contributor_id, role_override, sort_order
                        )
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (project_id, contributor_id) DO NOTHING
                        """,
                        (pg_pid, pg_cid, r["role_override"], r["sort_order"]),
                    )
                    counts["project_contributors"] += cur.rowcount

            # 5. metadata_entries
            for r in src.execute("SELECT * FROM metadata_entries").fetchall():
                cur = pg.execute(
                    """
                    INSERT INTO metadata_entries (
                        key, contributors_json, values_json, created_at, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (key) DO NOTHING
                    """,
                    (
                        r["key"],
                        r["contributors_json"],
                        r["values_json"],
                        r["created_at"],
                        r["updated_at"],
                    ),
                )
                counts["metadata_entries"] += cur.rowcount

            pg.commit()
    finally:
        src.close()

    return counts


def verify_pg_migration() -> dict[str, object]:
    """Verify the 4 expected projects and their contributor counts in PostgreSQL."""
    if not is_postgres():
        raise RuntimeError("DATABASE_URL must be set to a PostgreSQL URL")

    import psycopg
    from psycopg.rows import dict_row

    expected_slugs = {"pywix", "codelens", "contact-book", "motiva"}
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as pg:
        rows = pg.execute(
            """
            SELECT p.slug, p.title, COUNT(pc.contributor_id) AS contributor_count
            FROM projects p
            LEFT JOIN project_contributors pc ON pc.project_id = p.id
            GROUP BY p.id, p.slug, p.title
            ORDER BY p.sort_order ASC, p.id ASC
            """
        ).fetchall()
        found = {r["slug"]: dict(r) for r in rows}
        missing = sorted(expected_slugs - set(found.keys()))
        if missing:
            raise RuntimeError(f"Missing expected projects in PostgreSQL: {missing}")
        return {"projects": list(found.values()), "missing": missing}


if __name__ == "__main__":
    import sys

    if "--verify" in sys.argv:
        print("Verification OK:", verify_pg_migration())
    else:
        result = migrate_sqlite_to_pg()
        print("Migration complete (new rows inserted):", result)
