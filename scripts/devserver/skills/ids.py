"""Stable ids and folder-based discovery helpers for skill files."""

import re

from devserver.core.config import SKILLS_FOLDER

SKILL_FILENAME = "SKILL.md"


def skill_id(name: str) -> str:
    base = re.sub(r"\.md$", "", name, flags=re.I).lower()
    return re.sub(r"^-|-$", "", re.sub(r"[^a-z0-9]+", "-", base))


def skill_folder_name(entry: dict) -> str | None:
    """Return the skill subfolder name if entry is `<SKILLS_FOLDER>/<skill>/SKILL.md`."""
    prefix = f"{SKILLS_FOLDER}/"
    folder = entry.get("folder", "")
    if not folder.startswith(prefix):
        return None
    subfolder = folder[len(prefix):]
    if not subfolder or "/" in subfolder:
        return None
    if entry.get("name", "").lower() != SKILL_FILENAME.lower():
        return None
    return subfolder
