"""Versioned, one-time schema and data migrations for projects_service.

Every entry in MIGRATIONS runs at most once per database; applied versions are
recorded in `schema_migrations`. Restarting or redeploying the service therefore
never re-inserts deleted records or rewrites edited ones.

To change the schema, append a new migration. Never edit one that has shipped,
and write statements that only add (no DROP, TRUNCATE or blanket UPDATE).
"""

from __future__ import annotations

from typing import Any

PG_SCHEMA = """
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

SQLITE_SCHEMA = """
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

_AI_DEFAULT = (
    '[{"name": "Claude Code", "role": "AI Developer"}, '
    '{"name": "ChatGPT", "role": "AI Prompt Engineer"}]'
)
_AI_SEEDED_SLUGS = ("pywix", "codelens")

# Starting content for a brand-new database only.
INITIAL_PROJECTS = [
    (
        "pywix",
        "PyWix",
        "A PySide6 desktop tool that wraps PyInstaller in a guided interface, turning Python scripts into Windows apps without hand-written build commands.",
        "/projects/Pywix/",
        "#6ea8ff",
        None,  # type_id, filled in by _seed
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
        None,  # type_id, filled in by _seed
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
        None,  # type_id, filled in by _seed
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
        None,  # type_id, filled in by _seed
        "projects/Motiva/Assets/logo/favicon.svg",
        0,
        4,
    ),
]


def _table_exists(conn: Any, name: str) -> bool:
    if conn._pg:
        row = conn.execute("SELECT to_regclass(?) IS NOT NULL AS found", (name,)).fetchone()
        return bool(row["found"])
    return (
        conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,)
        ).fetchone()
        is not None
    )


def _schema(conn: Any, seed: bool) -> None:
    script = PG_SCHEMA if conn._pg else SQLITE_SCHEMA
    for statement in filter(None, (s.strip() for s in script.split(";"))):
        conn.execute(statement)
    # Databases created before these columns existed.
    for column in ("built_with", "ai_contributors"):
        if conn._pg:
            conn.execute(f"ALTER TABLE projects ADD COLUMN IF NOT EXISTS {column} TEXT")
        else:
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(projects)").fetchall()}
            if column not in cols:
                conn.execute(f"ALTER TABLE projects ADD COLUMN {column} TEXT")


def _seed(conn: Any, seed: bool) -> None:
    """Insert the starting projects. `seed` is False for a database that already existed."""
    if not seed:
        return
    conn.execute(
        "INSERT INTO project_types (slug, label, icon_url, icon_alt) "
        "VALUES ('desktop-app', 'Desktop App', NULL, '') ON CONFLICT (slug) DO NOTHING"
    )
    type_id = conn.execute(
        "SELECT id FROM project_types WHERE slug = 'desktop-app'"
    ).fetchone()["id"]
    for slug, title, description, url, color, _, icon, featured, order in INITIAL_PROJECTS:
        conn.execute(
            "INSERT INTO projects (slug, title, description, url, accent_color, type_id, "
            "icon_url, is_featured, sort_order, built_with, ai_contributors) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING",
            (slug, title, description, url, color, type_id, icon, featured, order,
             "Claude Code", _AI_DEFAULT if slug in _AI_SEEDED_SLUGS else None),
        )


def _indexes(conn: Any, seed: bool) -> None:
    for statement in (
        "CREATE INDEX IF NOT EXISTS idx_projects_order ON projects (sort_order, id)",
        "CREATE INDEX IF NOT EXISTS idx_projects_type ON projects (type_id)",
        "CREATE INDEX IF NOT EXISTS idx_project_contributors_contributor "
        "ON project_contributors (contributor_id)",
    ):
        conn.execute(statement)


def _companion_sync(conn: Any, seed: bool) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS companion_profiles ("
        "code_hash TEXT PRIMARY KEY, version INTEGER NOT NULL, "
        "schema_version INTEGER NOT NULL, data TEXT NOT NULL, "
        "created_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_companion_updated ON companion_profiles (updated_at)"
    )


MIGRATIONS = (
    ("0001_schema", _schema),
    ("0002_initial_projects", _seed),
    ("0003_indexes", _indexes),
    ("0004_companion_sync", _companion_sync),
)


def run_migrations(conn: Any, *, seed: bool = True) -> list[str]:
    """Apply pending migrations in one transaction and return their versions."""
    # Serialise instances that start at the same time.
    if conn._pg:
        conn.execute("SELECT pg_advisory_xact_lock(hashtext('robinlab_projects_migrations'))")
    else:
        conn.execute("BEGIN IMMEDIATE")

    # A database that already has a projects table holds real data: never seed it.
    seed = seed and not _table_exists(conn, "projects")

    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        "version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)"
    )
    applied = {r["version"] for r in conn.execute("SELECT version FROM schema_migrations").fetchall()}

    ran = []
    for version, migrate in MIGRATIONS:
        if version in applied:
            continue
        migrate(conn, seed)
        conn.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?, CURRENT_TIMESTAMP)",
            (version,),
        )
        ran.append(version)
    return ran
