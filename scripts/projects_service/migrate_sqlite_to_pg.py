"""Idempotent migration from local SQLite (projects.db) to PostgreSQL (DATABASE_URL).

Never overwrites existing production records (uses ON CONFLICT DO NOTHING), so it
is safe to repeat. The source file is opened read-only and copied to
`<name>.<timestamp>.bak` first. Records that already exist in PostgreSQL with
different values are reported, not changed.

    python -m scripts.projects_service.migrate_sqlite_to_pg            # migrate + verify
    python -m scripts.projects_service.migrate_sqlite_to_pg --verify   # compare only
"""

from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from .db import get_db_path, init_db, is_postgres

# Columns compared during verification; ids and timestamps are assigned by each database.
_COMPARED = {
    "project_types": ("slug", ("label", "icon_url", "icon_alt")),
    "projects": (
        "slug",
        ("title", "description", "url", "accent_color", "icon_url", "built_with",
         "ai_contributors", "is_featured", "sort_order"),
    ),
    "metadata_entries": ("key", ("contributors_json", "values_json")),
}


def _open_source(path: Path) -> sqlite3.Connection:
    if not path.exists():
        raise FileNotFoundError(f"SQLite source not found: {path}")
    src = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    return src


def backup_sqlite(path: Path) -> Path:
    """Copy the source database with SQLite's online backup API."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    target = path.with_name(f"{path.name}.{stamp}.bak")
    src = _open_source(path)
    dst = sqlite3.connect(str(target))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return target


def migrate_sqlite_to_pg(sqlite_path: Path | None = None) -> dict[str, int]:
    """Copy rows from SQLite to PostgreSQL without overwriting existing records."""
    if not is_postgres():
        raise RuntimeError("DATABASE_URL must be set to a PostgreSQL URL")

    src_path = sqlite_path or get_db_path()
    backup_sqlite(src_path)

    # Schema only: seed rows would otherwise win over the records being migrated.
    init_db(seed=False)

    import psycopg
    from psycopg.rows import dict_row

    src = _open_source(src_path)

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
                        type_id, icon_url, built_with, ai_contributors,
                        is_featured, sort_order, created_at, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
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
                        _optional(r, "built_with"),
                        _optional(r, "ai_contributors"),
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


def _optional(row: sqlite3.Row, column: str) -> object:
    """Older SQLite files do not have every column."""
    return row[column] if column in row.keys() else None


def verify_pg_migration(sqlite_path: Path | None = None) -> dict[str, object]:
    """Check that every SQLite record exists in PostgreSQL; list value differences."""
    if not is_postgres():
        raise RuntimeError("DATABASE_URL must be set to a PostgreSQL URL")

    import psycopg
    from psycopg.rows import dict_row

    report: dict[str, object] = {"counts": {}, "missing": [], "different": []}
    src = _open_source(sqlite_path or get_db_path())
    try:
        with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as pg:
            for table, (key, columns) in _COMPARED.items():
                source = src.execute(f"SELECT * FROM {table}").fetchall()
                target = {r[key]: r for r in pg.execute(f"SELECT * FROM {table}").fetchall()}
                report["counts"][table] = {"sqlite": len(source), "postgres": len(target)}
                for row in source:
                    found = target.get(row[key])
                    if found is None:
                        report["missing"].append(f"{table}:{row[key]}")
                        continue
                    changed = [c for c in columns if _optional(row, c) != found[c]]
                    if changed:
                        report["different"].append(f"{table}:{row[key]}:{','.join(changed)}")
            for table, sql in (
                ("contributors", "SELECT name, role FROM contributors"),
                (
                    "project_contributors",
                    "SELECT p.slug, c.name, c.role FROM project_contributors pc "
                    "JOIN projects p ON p.id = pc.project_id "
                    "JOIN contributors c ON c.id = pc.contributor_id",
                ),
            ):
                source = {tuple(r) for r in src.execute(sql).fetchall()}
                target = {tuple(r.values()) for r in pg.execute(sql).fetchall()}
                report["counts"][table] = {"sqlite": len(source), "postgres": len(target)}
                report["missing"].extend(f"{table}:{item}" for item in source - target)
    finally:
        src.close()
    return report


if __name__ == "__main__":
    import sys

    if "--verify" not in sys.argv:
        print("Migration complete (new rows inserted):", migrate_sqlite_to_pg())
    report = verify_pg_migration()
    print("Verification:", report)
    sys.exit(1 if report["missing"] else 0)
