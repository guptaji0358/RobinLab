"""FastAPI application for RobinLab project metadata (PostgreSQL in production, SQLite locally)."""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager
from typing import List, Optional, Union

from fastapi import Depends, FastAPI, Header, HTTPException, Response, status
from fastapi.middleware.cors import CORSMiddleware

from .companion import router as companion_router
from .db import check_database_config, close_pg_pool, get_connection, init_db, insert_returning_id, is_postgres
from .models import (
    AIContributorOut,
    ContributorCreate,
    ContributorOut,
    MetadataEntryOut,
    MetadataEntryUpsert,
    ProjectContributorsUpdate,
    ProjectCreate,
    ProjectOut,
    ProjectTypeCreate,
    ProjectTypeOut,
    ProjectUpdate,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    check_database_config()
    init_db()
    yield
    close_pg_pool()


app = FastAPI(
    title="RobinLab Projects Metadata API",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(companion_router)

_default_origins = "http://localhost:8788,http://127.0.0.1:8788,https://roveuth.com"
_origins = [
    o.strip()
    for o in os.environ.get("PROJECTS_CORS_ORIGINS", _default_origins).split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


def require_write_token(authorization: str | None = Header(default=None)) -> None:
    """Require a valid Bearer token from PROJECTS_API_TOKEN for write operations."""
    expected = os.environ.get("PROJECTS_API_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Write API token not configured",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    provided = authorization[7:].strip()
    if not secrets.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def _serialize_ai_contributors(value: Optional[List[AIContributorOut]]) -> Optional[str]:
    if value is None:
        return None
    return json.dumps([{"name": item.name.strip(), "role": item.role.strip()} for item in value])


def _deserialize_ai_contributors(raw: Optional[str]) -> List[AIContributorOut]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [
                AIContributorOut(name=str(item["name"]), role=str(item["role"]))
                for item in parsed
                if isinstance(item, dict) and item.get("name") and item.get("role")
            ]
    except (json.JSONDecodeError, KeyError, TypeError):
        pass
    return []


def _fetch_project_out(conn: sqlite3.Connection, project_id: int) -> ProjectOut:
    row = conn.execute(
        "SELECT * FROM projects WHERE id = ?", (project_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")

    ptype: ProjectTypeOut | None = None
    if row["type_id"] is not None:
        trow = conn.execute(
            "SELECT * FROM project_types WHERE id = ?", (row["type_id"],)
        ).fetchone()
        if trow is not None:
            ptype = ProjectTypeOut(**dict(trow))

    contrib_rows = conn.execute(
        """
        SELECT c.id, c.name, c.role, c.url, c.avatar_url,
               pc.role_override, pc.sort_order
        FROM project_contributors pc
        JOIN contributors c ON c.id = pc.contributor_id
        WHERE pc.project_id = ?
        ORDER BY pc.sort_order ASC, c.id ASC
        """,
        (project_id,),
    ).fetchall()
    contributors = [ContributorOut(**dict(cr)) for cr in contrib_rows]

    effective_icon = row["icon_url"] or (ptype.icon_url if ptype else None)

    return ProjectOut(
        id=row["id"],
        slug=row["slug"],
        title=row["title"],
        description=row["description"],
        url=row["url"],
        accent_color=row["accent_color"],
        type_id=row["type_id"],
        type=ptype,
        icon_url=row["icon_url"],
        effective_icon_url=effective_icon,
        built_with=row["built_with"],
        ai_contributors=_deserialize_ai_contributors(row["ai_contributors"]),
        is_featured=bool(row["is_featured"]),
        sort_order=row["sort_order"],
        contributors=contributors,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


@app.get("/health")
def health() -> dict[str, str]:
    try:
        with get_connection() as conn:
            conn.execute("SELECT 1")
    except Exception as exc:
        # No exception text: it can contain the database host or user.
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return {"status": "ok"}


@app.get("/api/project-types", response_model=List[ProjectTypeOut])
def list_project_types() -> List[ProjectTypeOut]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM project_types ORDER BY id ASC"
        ).fetchall()
        return [ProjectTypeOut(**dict(r)) for r in rows]


@app.post(
    "/api/project-types",
    response_model=ProjectTypeOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_write_token)],
)
def create_project_type(payload: ProjectTypeCreate) -> ProjectTypeOut:
    with get_connection() as conn:
        try:
            new_id = insert_returning_id(
                conn,
                """
                INSERT INTO project_types (slug, label, icon_url, icon_alt)
                VALUES (?, ?, ?, ?)
                """,
                (payload.slug, payload.label, payload.icon_url, payload.icon_alt),
            )
        except Exception as exc:
            if "unique" in str(exc).lower() or isinstance(exc, sqlite3.IntegrityError):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Project type slug already exists",
                ) from exc
            raise
        row = conn.execute(
            "SELECT * FROM project_types WHERE id = ?", (new_id,)
        ).fetchone()
        return ProjectTypeOut(**dict(row))


@app.get("/api/contributors", response_model=List[ContributorOut])
def list_contributors() -> List[ContributorOut]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT id, name, role, url, avatar_url FROM contributors ORDER BY id ASC"
        ).fetchall()
        return [ContributorOut(**dict(r)) for r in rows]


@app.post(
    "/api/contributors",
    response_model=ContributorOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_write_token)],
)
def create_contributor(payload: ContributorCreate) -> ContributorOut:
    with get_connection() as conn:
        new_id = insert_returning_id(
            conn,
            """
            INSERT INTO contributors (name, role, url, avatar_url)
            VALUES (?, ?, ?, ?)
            """,
            (payload.name, payload.role, payload.url, payload.avatar_url),
        )
        row = conn.execute(
            "SELECT id, name, role, url, avatar_url FROM contributors WHERE id = ?",
            (new_id,),
        ).fetchone()
        return ContributorOut(**dict(row))


@app.get("/api/projects", response_model=List[ProjectOut])
def list_projects() -> List[ProjectOut]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT id FROM projects ORDER BY sort_order ASC, id ASC"
        ).fetchall()
        return [_fetch_project_out(conn, r["id"]) for r in rows]


@app.get("/api/projects/{slug}", response_model=ProjectOut)
def get_project(slug: str) -> ProjectOut:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id FROM projects WHERE slug = ?", (slug,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")
        return _fetch_project_out(conn, row["id"])


@app.post(
    "/api/projects",
    response_model=ProjectOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_write_token)],
)
def create_project(payload: ProjectCreate) -> ProjectOut:
    with get_connection() as conn:
        if payload.type_id is not None:
            trow = conn.execute(
                "SELECT id FROM project_types WHERE id = ?", (payload.type_id,)
            ).fetchone()
            if trow is None:
                raise HTTPException(status_code=400, detail="Invalid type_id")
        try:
            new_id = insert_returning_id(
                conn,
                """
                INSERT INTO projects (
                    slug, title, description, url, accent_color,
                    type_id, icon_url, built_with, ai_contributors, is_featured, sort_order
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload.slug,
                    payload.title,
                    payload.description,
                    payload.url,
                    payload.accent_color,
                    payload.type_id,
                    payload.icon_url,
                    payload.built_with,
                    _serialize_ai_contributors(payload.ai_contributors),
                    int(payload.is_featured),
                    payload.sort_order,
                ),
            )
        except Exception as exc:
            if "unique" in str(exc).lower() or isinstance(exc, sqlite3.IntegrityError):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Project slug already exists",
                ) from exc
            raise
        return _fetch_project_out(conn, new_id)


@app.patch(
    "/api/projects/{slug}",
    response_model=ProjectOut,
    dependencies=[Depends(require_write_token)],
)
def update_project(slug: str, payload: ProjectUpdate) -> ProjectOut:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id FROM projects WHERE slug = ?", (slug,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")

        updates = payload.model_dump(exclude_unset=True)
        if "type_id" in updates and updates["type_id"] is not None:
            trow = conn.execute(
                "SELECT id FROM project_types WHERE id = ?", (updates["type_id"],)
            ).fetchone()
            if trow is None:
                raise HTTPException(status_code=400, detail="Invalid type_id")

        if updates:
            if "is_featured" in updates:
                updates["is_featured"] = int(bool(updates["is_featured"]))
            if "ai_contributors" in updates:
                updates["ai_contributors"] = _serialize_ai_contributors(payload.ai_contributors)
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            values = list(updates.values()) + [row["id"]]
            now_expr = "CURRENT_TIMESTAMP::text" if is_postgres() else "datetime('now')"
            conn.execute(
                f"UPDATE projects SET {set_clause}, updated_at = {now_expr} WHERE id = ?",
                values,
            )

        return _fetch_project_out(conn, row["id"])


@app.delete(
    "/api/projects/{slug}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_write_token)],
)
def delete_project(slug: str) -> Response:
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM projects WHERE slug = ?", (slug,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.put(
    "/api/projects/{slug}/contributors",
    response_model=ProjectOut,
    dependencies=[Depends(require_write_token)],
)
def set_project_contributors(
    slug: str, payload: ProjectContributorsUpdate
) -> ProjectOut:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id FROM projects WHERE slug = ?", (slug,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")
        project_id = row["id"]

        for item in payload.contributors:
            crow = conn.execute(
                "SELECT id FROM contributors WHERE id = ?", (item.contributor_id,)
            ).fetchone()
            if crow is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid contributor_id: {item.contributor_id}",
                )

        conn.execute(
            "DELETE FROM project_contributors WHERE project_id = ?", (project_id,)
        )
        for item in payload.contributors:
            conn.execute(
                """
                INSERT INTO project_contributors (
                    project_id, contributor_id, role_override, sort_order
                )
                VALUES (?, ?, ?, ?)
                """,
                (
                    project_id,
                    item.contributor_id,
                    item.role_override,
                    item.sort_order,
                ),
            )

        return _fetch_project_out(conn, project_id)


def _row_to_metadata_out(row: sqlite3.Row) -> MetadataEntryOut:
    return MetadataEntryOut(
        id=row["id"],
        key=row["key"],
        contributors=json.loads(row["contributors_json"] or "[]"),
        values=json.loads(row["values_json"] or "[]"),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


@app.get("/api/metadata", response_model=List[MetadataEntryOut])
def list_metadata() -> List[MetadataEntryOut]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM metadata_entries ORDER BY key ASC"
        ).fetchall()
        return [_row_to_metadata_out(r) for r in rows]


@app.get("/api/metadata/{key}", response_model=MetadataEntryOut)
def get_metadata(key: str) -> MetadataEntryOut:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM metadata_entries WHERE key = ?", (key,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Metadata key not found")
        return _row_to_metadata_out(row)


@app.put(
    "/api/metadata/{key}",
    response_model=MetadataEntryOut,
    dependencies=[Depends(require_write_token)],
)
def upsert_metadata(key: str, payload: MetadataEntryUpsert) -> MetadataEntryOut:
    contributors_json = json.dumps(payload.contributors)
    values_json = json.dumps(payload.values)
    now_expr = "CURRENT_TIMESTAMP::text" if is_postgres() else "datetime('now')"
    with get_connection() as conn:
        conn.execute(
            f"""
            INSERT INTO metadata_entries (key, contributors_json, values_json)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                contributors_json = excluded.contributors_json,
                values_json = excluded.values_json,
                updated_at = {now_expr}
            """,
            (key, contributors_json, values_json),
        )
        row = conn.execute(
            "SELECT * FROM metadata_entries WHERE key = ?", (key,)
        ).fetchone()
        return _row_to_metadata_out(row)


@app.delete(
    "/api/metadata/{key}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_write_token)],
)
def delete_metadata(key: str) -> Response:
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM metadata_entries WHERE key = ?", (key,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Metadata key not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
