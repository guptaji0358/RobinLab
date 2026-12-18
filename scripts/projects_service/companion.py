"""Opt-in cloud copy of the robot companion's memory (see docs/COMPANION-SYNC.md).

A visitor is identified only by a random 128-bit sync code sent as a Bearer token.
The code itself is never stored or logged: rows are keyed by its SHA-256.
Separate from the projects write token, which grants nothing here.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from starlette.concurrency import run_in_threadpool

from .db import get_connection

MAX_BODY_BYTES = 512 * 1024
# 128 bits in base32 is 26 characters.
CODE_RE = re.compile(r"^[A-Z2-7]{26}$")
DATA_KEYS = {"epoch", "brain", "episodes", "semantic", "procedural", "meta", "lessons"}
NO_STORE = {"Cache-Control": "no-store"}

router = APIRouter()


class CompanionPut(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    version: int = Field(..., ge=0, le=2_000_000_000)
    schema_version: int = Field(..., ge=1, le=1000)
    data: Dict[str, Any]

    @field_validator("data")
    @classmethod
    def known_keys_only(cls, value: Dict[str, Any]) -> Dict[str, Any]:
        if set(value) - DATA_KEYS:
            raise ValueError("unknown key in data")
        return value


def _fail(status: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status, detail=detail, headers=NO_STORE)


def code_hash(authorization: str | None = Header(default=None)) -> str:
    """Hash of the sync code, accepting the grouped, lower-case form people type."""
    if authorization and authorization.lower().startswith("bearer "):
        code = authorization[7:].replace("-", "").replace(" ", "").upper()
        if CODE_RE.match(code):
            return hashlib.sha256(code.encode("ascii")).hexdigest()
    raise _fail(401, "Missing or invalid sync code")


@router.get("/api/companion")
def read_profile(response: Response, key: str = Depends(code_hash)) -> dict:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT version, schema_version, data FROM companion_profiles WHERE code_hash = ?",
            (key,),
        ).fetchone()
    if row is None:
        raise _fail(404, "No saved robot for this code")
    response.headers.update(NO_STORE)
    return {
        "version": row["version"],
        "schema_version": row["schema_version"],
        "data": json.loads(row["data"]),
    }


def _save(key: str, payload: CompanionPut, data: str) -> int:
    """Write only if the caller saw the latest version; return the new version."""
    with get_connection() as conn:
        if payload.version == 0:
            cur = conn.execute(
                "INSERT INTO companion_profiles "
                "(code_hash, version, schema_version, data, created_at, updated_at) "
                "VALUES (?, 1, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) "
                "ON CONFLICT (code_hash) DO NOTHING",
                (key, payload.schema_version, data),
            )
        else:
            cur = conn.execute(
                "UPDATE companion_profiles SET version = version + 1, schema_version = ?, "
                "data = ?, updated_at = CURRENT_TIMESTAMP WHERE code_hash = ? AND version = ?",
                (payload.schema_version, data, key, payload.version),
            )
        if cur.rowcount == 1:
            return payload.version + 1
        exists = conn.execute(
            "SELECT 1 FROM companion_profiles WHERE code_hash = ?", (key,)
        ).fetchone()
    # A deleted profile must not be re-created by a device that still has a copy.
    if exists is None:
        raise _fail(404, "No saved robot for this code")
    raise _fail(409, "The saved robot has changed; download it first")


@router.put("/api/companion")
async def write_profile(
    request: Request, response: Response, key: str = Depends(code_hash)
) -> dict:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise _fail(413, "Saved robot is too large")
    try:
        payload = CompanionPut.model_validate_json(bytes(body))
        data = json.dumps(payload.data, separators=(",", ":"), allow_nan=False)
    except (ValidationError, ValueError, RecursionError):
        # No echo of the submitted content.
        raise _fail(422, "Invalid saved robot") from None
    version = await run_in_threadpool(_save, key, payload, data)
    response.headers.update(NO_STORE)
    return {"version": version}


@router.delete("/api/companion", status_code=204)
def delete_profile(key: str = Depends(code_hash)) -> Response:
    with get_connection() as conn:
        conn.execute("DELETE FROM companion_profiles WHERE code_hash = ?", (key,))
    return Response(status_code=204, headers=NO_STORE)
