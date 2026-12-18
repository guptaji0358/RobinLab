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


def is_production() -> bool:
    return os.environ.get("PROJECTS_ENV", "").strip().lower() == "production"


def check_database_config() -> None:
    """Refuse to fall back to a local SQLite file when a cloud database is expected.

    A container's disk is recreated on redeploy, so records written to SQLite there
    would be lost without any error. Never include the URL in the message.
    """
    if is_postgres():
        return
    if get_database_url():
        raise RuntimeError("DATABASE_URL must start with postgresql:// or postgres://")
    if is_production():
        raise RuntimeError(
            "DATABASE_URL is not set. Production requires the cloud PostgreSQL database."
        )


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
            open=True,
            # Hosted PostgreSQL drops idle connections; test each one before use.
            check=ConnectionPool.check_connection,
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
    if db_path is None:
        check_database_config()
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


def init_db(db_path: Path | None = None, *, seed: bool = True) -> None:
    """Bring the database up to the current schema version (see migrations.py)."""
    from .migrations import run_migrations

    with get_connection(db_path) as conn:
        run_migrations(conn, seed=seed)
