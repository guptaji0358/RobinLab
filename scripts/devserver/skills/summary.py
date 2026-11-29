"""Title, description and section outline of one skill."""

import re

from devserver.skills.frontmatter import parse_front_matter, strip_markdown
from devserver.skills.ids import skill_folder_name, skill_id


def summarise_skill(entry: dict, text: str, folder_name: str | None = None) -> dict:
    """Title, description and section outline only; full text comes from /skill."""
    meta, body = parse_front_matter(text.replace("\r\n", "\n"))
    title = ""
    sections: list[str] = []
    fenced = False
    for line in body.split("\n"):
        if re.match(r"^\s*(```|~~~)", line):
            fenced = not fenced
        if fenced:
            continue
        h1 = re.match(r"^#\s+(.+)", line)
        if h1 and not title:
            title = strip_markdown(h1.group(1))
        h2 = re.match(r"^##\s+(.+)", line)
        if h2 and len(sections) < 12:
            sections.append(strip_markdown(h2.group(1)))
    skill_name_raw = folder_name or skill_folder_name(entry) or re.sub(r"\.md$", "", entry["name"], flags=re.I)
    return {
        "id": skill_id(skill_name_raw),
        "title": title or meta.get("name") or skill_name_raw,
        "skillName": meta.get("name") or skill_name_raw,
        "description": meta.get("description", ""),
        "sections": sections,
        "size": entry["size"],
        "uploadedAt": entry.get("uploadedAt"),
    }
