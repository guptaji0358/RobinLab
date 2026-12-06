"""Pydantic schemas for project types, projects, and manual contributors."""

from __future__ import annotations

from typing import List, Optional, Union
from pydantic import BaseModel, Field, field_validator
import re

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _validate_slug(value: str) -> str:
    v = value.strip().lower()
    if not SLUG_RE.match(v):
        raise ValueError("slug must be lowercase alphanumeric with hyphens only")
    return v


class ProjectTypeCreate(BaseModel):
    slug: str = Field(..., min_length=1, max_length=64)
    label: str = Field(..., min_length=1, max_length=80)
    icon_url: Optional[str] = Field(default=None, max_length=512)
    icon_alt: str = Field(default="", max_length=120)

    @field_validator("slug")
    @classmethod
    def check_slug(cls, v: str) -> str:
        return _validate_slug(v)


class ProjectTypeOut(BaseModel):
    id: int
    slug: str
    label: str
    icon_url: Optional[str] = None
    icon_alt: str = ""
    created_at: str


class ContributorCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    role: str = Field(default="", max_length=100)
    url: str = Field(default="", max_length=512)
    avatar_url: str = Field(default="", max_length=512)


class ContributorOut(BaseModel):
    id: int
    name: str
    role: str = ""
    url: str = ""
    avatar_url: str = ""
    role_override: str = ""
    sort_order: int = 0


class ContributorAssignmentItem(BaseModel):
    contributor_id: int = Field(..., ge=1)
    role_override: str = Field(default="", max_length=100)
    sort_order: int = Field(default=0)


class ProjectContributorsUpdate(BaseModel):
    contributors: List[ContributorAssignmentItem] = Field(default_factory=list)


class AIContributorOut(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    role: str = Field(..., min_length=1, max_length=120)


class ProjectCreate(BaseModel):
    slug: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    url: str = Field(default="", max_length=512)
    accent_color: str = Field(default="#6ea8ff", max_length=32)
    type_id: Optional[int] = Field(default=None, ge=1)
    icon_url: Optional[str] = Field(default=None, max_length=512)
    built_with: Optional[str] = Field(default=None, max_length=120)
    ai_contributors: Optional[List[AIContributorOut]] = None
    is_featured: bool = False
    sort_order: int = 0

    @field_validator("slug")
    @classmethod
    def check_slug(cls, v: str) -> str:
        return _validate_slug(v)


class ProjectUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=1000)
    url: Optional[str] = Field(default=None, max_length=512)
    accent_color: Optional[str] = Field(default=None, max_length=32)
    type_id: Optional[int] = Field(default=None, ge=1)
    icon_url: Optional[str] = Field(default=None, max_length=512)
    built_with: Optional[str] = Field(default=None, max_length=120)
    ai_contributors: Optional[List[AIContributorOut]] = None
    is_featured: Optional[bool] = None
    sort_order: Optional[int] = None


class ProjectOut(BaseModel):
    id: int
    slug: str
    title: str
    description: str
    url: str
    accent_color: str
    type_id: Optional[int] = None
    type: Optional[ProjectTypeOut] = None
    icon_url: Optional[str] = None
    effective_icon_url: Optional[str] = None
    built_with: Optional[str] = None
    ai_contributors: List[AIContributorOut] = Field(default_factory=list)
    is_featured: bool
    sort_order: int
    contributors: List[ContributorOut] = Field(default_factory=list)
    created_at: str
    updated_at: str


class MetadataEntryUpsert(BaseModel):
    contributors: List[str] = Field(default_factory=list)
    values: List[str] = Field(default_factory=list)


class MetadataEntryOut(BaseModel):
    id: int
    key: str
    contributors: List[str] = Field(default_factory=list)
    values: List[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
