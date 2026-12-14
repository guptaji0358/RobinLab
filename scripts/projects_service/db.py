"""Dual SQLite (local/test) and PostgreSQL (production) database layer."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Sequence

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "projects.db"
_PG_POOL: Any = None


def get_database_url() -> str:
    """Return DATABASE_URL if configured for PostgreSQL, else empty string."""
    return os.environ.get("DATABASE_URL", "").strip()


def is_postgres() -> bool:
    url = get_database_url().lower()
    return url.startswith("postgresql://") or url.startswith("postgres://")


def get_db_path() -> Path:
    """Return the configured SQLite database path."""
    raw = os.environ.get("PROJECTS_DB_PATH", "").strip()
    return Path(raw) if raw else DEFAULT_DB_PATH


def _get_pg_pool():
    global _PG_POOL
    if _PG_POOL is None:
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        _PG_POOL = ConnectionPool(
            conninfo=get_database_url(),
            min_size=1,
            max_size=5,
            kwargs={"row_factory": dict_row},
        )
    return _PG_POOL


def close_pg_pool() -> None:
    """Close the PostgreSQL connection pool on application shutdown."""
    global _PG_POOL
    if _PG_POOL is not None:
        _PG_POOL.close()
        _PG_POOL = None


class DBConnection:
    """Thin wrapper unifying sqlite3 and psycopg3 parameter placeholders."""

    def __init__(self, raw: Any, pg: bool) -> None:
        self._raw = raw
        self._pg = pg

    def execute(self, sql: str, params: Sequence[Any] = ()) -> Any:
        if self._pg:
            sql = sql.replace("?", "%s")
        return self._raw.execute(sql, params)

    def executemany(self, sql: str, seq_of_params: Sequence[Sequence[Any]]) -> Any:
        if self._pg:
            sql = sql.replace("?", "%s")
            with self._raw.cursor() as cur:
                cur.executemany(sql, seq_of_params)
                return cur
        return self._raw.executemany(sql, seq_of_params)

    def executescript(self, sql: str) -> None:
        if self._pg:
            self._raw.execute(sql)
        else:
            self._raw.executescript(sql)


def insert_returning_id(conn: DBConnection, sql: str, params: Sequence[Any]) -> int:
    """Execute an INSERT and return the newly created row ID."""
    if conn._pg:
        row = conn.execute(f"{sql} RETURNING id", params).fetchone()
        return int(row["id"])
    cur = conn.execute(sql, params)
    return int(cur.lastrowid)


@contextmanager
def get_connection(db_path: Path | None = None) -> Iterator[DBConnection]:
    """Yield a database connection (PostgreSQL if DATABASE_URL is set, else SQLite)."""
    if is_postgres() and db_path is None:
        pool = _get_pg_pool()
        with pool.connection() as raw:
            try:
                yield DBConnection(raw, pg=True)
                raw.commit()
            except Exception:
                raw.rollback()
                raise
        return

    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    raw_sqlite = sqlite3.connect(str(path), check_same_thread=False)
    raw_sqlite.row_factory = sqlite3.Row
    raw_sqlite.execute("PRAGMA foreign_keys = ON;")
    try:
        yield DBConnection(raw_sqlite, pg=False)
        raw_sqlite.commit()
    except Exception:
        raw_sqlite.rollback()
        raise
    finally:
        raw_sqlite.close()


def init_db(db_path: Path | None = None) -> None:
    """Create tables and seed the 4 initial projects idempotently."""
    pg = is_postgres() and db_path is None
    with get_connection(db_path) as conn:
        if pg:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS project_types (
                    id SERIAL PRIMARY KEY,
                    slug TEXT NOT NULL UNIQUE,
                    label TEXT NOT NULL,
                    icon_url TEXT,
                    icon_alt TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
                );

                CREATE TABLE IF NOT EXISTS projects (
                    id SERIAL PRIMARY KEY,
                    slug TEXT NOT NULL UNIQUE,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL DEFAULT '',
                    accent_color TEXT NOT NULL DEFAULT '#6ea8ff',
                    type_id INTEGER REFERENCES project_types(id) ON DELETE SET NULL,
                    icon_url TEXT,
                    built_with TEXT,
                    ai_contributors TEXT,
                    is_featured INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
                );

                CREATE TABLE IF NOT EXISTS contributors (
                    id SERIAL PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL DEFAULT '',
                    avatar_url TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
                );

                CREATE TABLE IF NOT EXISTS project_contributors (
                    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                    contributor_id INTEGER NOT NULL REFERENCES contributors(id) ON DELETE CASCADE,
                    role_override TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (project_id, contributor_id)
                );

                CREATE TABLE IF NOT EXISTS metadata_entries (
                    id SERIAL PRIMARY KEY,
                    key TEXT NOT NULL UNIQUE,
                    contributors_json TEXT NOT NULL DEFAULT '[]',
                    values_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
                );
                """
            )
            conn.execute(
                """
                ALTER TABLE projects ADD COLUMN IF NOT EXISTS built_with TEXT
                """
            )
            conn.execute(
                """
                ALTER TABLE projects ADD COLUMN IF NOT EXISTS ai_contributors TEXT
                """
            )
            conn.execute(
                """
                INSERT INTO project_types (slug, label, icon_url, icon_alt)
                VALUES ('desktop-app', 'Desktop App', NULL, '')
                ON CONFLICT (slug) DO NOTHING
                """
            )
        else:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS project_types (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    slug TEXT NOT NULL UNIQUE,
                    label TEXT NOT NULL,
                    icon_url TEXT,
                    icon_alt TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    slug TEXT NOT NULL UNIQUE,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL DEFAULT '',
                    accent_color TEXT NOT NULL DEFAULT '#6ea8ff',
                    type_id INTEGER REFERENCES project_types(id) ON DELETE SET NULL,
                    icon_url TEXT,
                    built_with TEXT,
                    ai_contributors TEXT,
                    is_featured INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS contributors (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT '',
                    url TEXT NOT NULL DEFAULT '',
                    avatar_url TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS project_contributors (
                    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                    contributor_id INTEGER NOT NULL REFERENCES contributors(id) ON DELETE CASCADE,
                    role_override TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (project_id, contributor_id)
                );

                CREATE TABLE IF NOT EXISTS metadata_entries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    key TEXT NOT NULL UNIQUE,
                    contributors_json TEXT NOT NULL DEFAULT '[]',
                    values_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                """
            )
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(projects)").fetchall()}
            if "built_with" not in cols:
                conn.execute("ALTER TABLE projects ADD COLUMN built_with TEXT")
            if "ai_contributors" not in cols:
                conn.execute("ALTER TABLE projects ADD COLUMN ai_contributors TEXT")
            conn.execute(
                """
                INSERT OR IGNORE INTO project_types (slug, label, icon_url, icon_alt)
                VALUES ('desktop-app', 'Desktop App', NULL, '')
                """
            )

        trow = conn.execute(
            "SELECT id FROM project_types WHERE slug = 'desktop-app'"
        ).fetchone()
        desktop_type_id = trow["id"] if trow is not None else None

        initial_projects = [
            (
                "pywix",
                "PyWix",
                "A PySide6 desktop tool that wraps PyInstaller in a guided interface, turning Python scripts into Windows apps without hand-written build commands.",
                "/projects/Pywix/",
                "#6ea8ff",
                desktop_type_id,
                "assets/app-icon/pywix-icon-192.webp",
                1,
                1,
            ),
            (
                "codelens",
                "CodeLens",
                "A precision line and symbol search tool for any text file, with a terminal app and a desktop app sharing one search engine.",
                "/projects/CodeLens/",
                "#4fe3c1",
                desktop_type_id,
                "assets/app-icon/codelens-icon.ico",
                1,
                2,
            ),
            (
                "contact-book",
                "Contact Book",
                "A private desktop address book built with Python and PySide6: multiple contact books, VCF import and calling through Phone Link.",
                "/projects/Contact%20Book/",
                "#ffb454",
                desktop_type_id,
                "assets/app-icon/contactbook-icon.png",
                1,
                3,
            ),
            (
                "motiva",
                "Motiva",
                "A native Windows app that plays videos and GIFs as a live desktop wallpaper, behind your desktop icons.",
                "/projects/Motiva/",
                "#b48cff",
                desktop_type_id,
                "projects/Motiva/Assets/logo/favicon.svg",
                0,
                4,
            ),
        ]
        if pg:
            conn.executemany(
                """
                INSERT INTO projects (
                    slug, title, description, url, accent_color,
                    type_id, icon_url, is_featured, sort_order
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (slug) DO NOTHING
                """,
                initial_projects,
            )
        else:
            conn.executemany(
                """
                INSERT OR IGNORE INTO projects (
                    slug, title, description, url, accent_color,
                    type_id, icon_url, is_featured, sort_order
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                initial_projects,
            )
        conn.execute(
            """
            UPDATE projects
            SET built_with = 'Claude Code'
            WHERE slug IN ('pywix', 'codelens', 'contact-book', 'motiva')
              AND (built_with IS NULL OR built_with = '' OR built_with = '["Claude Code"]' OR built_with = '["Claude Code", "ChatGPT"]')
            """
        )
        conn.execute(
            """
            UPDATE projects
            SET ai_contributors = '[{"name": "Claude Code", "role": "AI Developer"}, {"name": "ChatGPT", "role": "AI Prompt Engineer"}]'
            WHERE slug = 'pywix'
              AND (ai_contributors IS NULL OR ai_contributors = '' OR ai_contributors = '[]')
            """
        )
        conn.execute(
            """
            UPDATE projects
            SET ai_contributors = '[{"name": "Claude Code", "role": "AI Developer"}, {"name": "ChatGPT", "role": "AI Prompt Engineer"}]'
            WHERE slug = 'codelens'
              AND (ai_contributors IS NULL OR ai_contributors = '' OR ai_contributors = '[]'
                   OR ai_contributors = '[{"name": "Claude Code", "role": "AI Developer"}, {"name": "ChatGPT", "role": "AI Prompt Engineer"}]'
                   OR ai_contributors = '[{"name": "Claude", "role": "AI Developer"}, {"name": "ChatGPT", "role": "AI Prompt Engineer"}]')
            """
        )
