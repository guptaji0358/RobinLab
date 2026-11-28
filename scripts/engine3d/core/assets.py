"""Texture files named by a scene spec: containment, format and size checks.

Contract: scripts/docs/ENGINE3D.md, "Texture files". No bpy. Files are only
read. The header and the end of the file are checked here; Blender decodes the
pixels during a build.
"""

import hashlib
import os
import stat

from .spec import SpecError

MAX_TEXTURE_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 256 * 1024 * 1024
MAX_SIDE = 8192
MAX_TOTAL_PIXELS = 4 * MAX_SIDE * MAX_SIDE  # decoded size is what fills memory

_PNG = b"\x89PNG\r\n\x1a\n"
# JPEG start-of-frame markers (C4, C8 and CC share the range but are not frames).
_SOF = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


class _Problem(Exception):
    pass


def image_header(data):
    """Return ``(format, width, height)`` or ``None`` if not a PNG or JPEG."""
    if data.startswith(_PNG):
        if len(data) < 33 or data[8:16] != b"\0\0\0\rIHDR":
            return None
        return ("png", int.from_bytes(data[16:20], "big"),
                int.from_bytes(data[20:24], "big"))
    if not data.startswith(b"\xff\xd8"):
        return None
    position = 2
    while position + 4 <= len(data):
        if data[position] != 0xFF:
            return None
        marker = data[position + 1]
        if marker == 0xFF:  # fill byte
            position += 1
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:  # markers without a length
            position += 2
            continue
        if marker in (0xD9, 0xDA):  # end or scan data before any frame header
            return None
        length = int.from_bytes(data[position + 2:position + 4], "big")
        if length < 2:
            return None
        if marker in _SOF:
            if length < 7 or position + 9 > len(data):
                return None
            return ("jpeg", int.from_bytes(data[position + 7:position + 9], "big"),
                    int.from_bytes(data[position + 5:position + 7], "big"))
        position += 2 + length
    return None


def is_complete(data, kind):
    """False for a cut-off file, which Blender may load without any error."""
    if kind == "png":
        position = len(_PNG)
        while position + 12 <= len(data):
            end = position + 12 + int.from_bytes(data[position:position + 4], "big")
            if data[position + 4:position + 8] == b"IEND":
                return end <= len(data)
            position = end
        return False
    # Skip the header segments, whose thumbnails have their own end marker.
    position = 2
    while position + 4 <= len(data) and data[position] == 0xFF:
        marker = data[position + 1]
        if marker == 0xDA:
            return data.find(b"\xff\xd9", position + 2) != -1
        if marker == 0xFF:
            position += 1
        elif marker == 0x01 or 0xD0 <= marker <= 0xD7:
            position += 2
        else:
            position += 2 + int.from_bytes(data[position + 2:position + 4], "big")
    return False


def _inspect(base, relative):
    """Check one file and return its record."""
    try:
        path = os.path.realpath(os.path.join(base, relative))
        root = os.path.normcase(base)
        if os.path.commonpath([root, os.path.normcase(path)]) != root:
            raise _Problem("texture file is outside the spec folder")
        information = os.stat(path)
        if not stat.S_ISREG(information.st_mode):
            raise _Problem("texture is not a regular file")
        too_big = f"texture file is larger than {MAX_TEXTURE_BYTES} bytes"
        if information.st_size > MAX_TEXTURE_BYTES:
            raise _Problem(too_big)
        with open(path, "rb") as handle:
            data = handle.read(MAX_TEXTURE_BYTES + 1)
    except FileNotFoundError:
        raise _Problem("texture file was not found") from None
    except (OSError, ValueError) as exc:
        reason = getattr(exc, "strerror", None) or type(exc).__name__
        raise _Problem(f"cannot read texture file: {reason}") from None
    if len(data) > MAX_TEXTURE_BYTES:
        raise _Problem(too_big)
    header = image_header(data)
    if header is None:
        raise _Problem("not a readable PNG or JPEG image")
    kind, width, height = header
    expected = "png" if relative.lower().endswith(".png") else "jpeg"
    if kind != expected:
        raise _Problem(f"file content is {kind.upper()} but the name says otherwise")
    if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE):
        raise _Problem(f"image is {width}x{height}; each side must be 1 to {MAX_SIDE}")
    if not is_complete(data, kind):
        raise _Problem("image file is incomplete (cut off or damaged)")
    return {"path": path, "format": kind, "width": width, "height": height,
            "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def check_textures(spec, base_folder):
    """Check every texture of a normalised spec against ``base_folder``.

    Returns ``(records, errors)``: ``records`` maps the path written in the spec
    to its file record; ``errors`` is a list of ``SpecError`` with JSON paths.
    """
    base = os.path.realpath(base_folder)
    records, problems, errors = {}, {}, []
    for index, material in enumerate(spec["materials"]):
        for slot, relative in material.get("textures", {}).items():
            if relative not in records and relative not in problems:
                try:
                    records[relative] = _inspect(base, relative)
                except _Problem as exc:
                    problems[relative] = str(exc)
            if relative in problems:
                errors.append(SpecError(
                    f"$.materials[{index}].textures.{slot}", problems[relative]))
    unique = {record["path"]: record for record in records.values()}.values()
    if sum(record["bytes"] for record in unique) > MAX_TOTAL_BYTES:
        errors.append(SpecError(
            "$.materials", f"texture files total more than {MAX_TOTAL_BYTES} bytes"))
    if sum(r["width"] * r["height"] for r in unique) > MAX_TOTAL_PIXELS:
        errors.append(SpecError(
            "$.materials", f"textures total more than {MAX_TOTAL_PIXELS} pixels"))
    return records, errors
