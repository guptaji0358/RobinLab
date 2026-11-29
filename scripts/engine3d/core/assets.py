"""Image files named by a scene spec: containment, format and size checks.

Contract: scripts/docs/ENGINE3D.md, "Texture files". No bpy. Files are only
read. The header and the end of the file are checked here; Blender decodes the
pixels during a build.
"""

import hashlib
import os
import re
import stat

from .spec import SpecError

MAX_TEXTURE_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 256 * 1024 * 1024
MAX_SIDE = 8192
MAX_TOTAL_PIXELS = 4 * MAX_SIDE * MAX_SIDE  # decoded size is what fills memory

_PNG = b"\x89PNG\r\n\x1a\n"
# JPEG start-of-frame markers (C4, C8 and CC share the range but are not frames).
_SOF = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


_HDR_SIGNATURES = (b"#?RADIANCE\n", b"#?RGBE\n")
_HDR_FORMAT = b"FORMAT=32-bit_rle_rgbe"
_HDR_SIZE = re.compile(rb"-Y ([0-9]{1,6}) \+X ([0-9]{1,6})\n")
_MAX_HDR_HEADER = 64 * 1024


class _Problem(Exception):
    pass


def hdr_header(data):
    """Return ``(width, height, pixel_start)`` or ``None``.

    Only Radiance RGBE with top-to-bottom, left-to-right rows is accepted.
    """
    if not data.startswith(_HDR_SIGNATURES):
        return None
    end = data.find(b"\n\n", 0, _MAX_HDR_HEADER)
    if end == -1 or _HDR_FORMAT not in data[:end].split(b"\n"):
        return None
    size = _HDR_SIZE.match(data, end + 2)
    if size is None:
        return None
    return int(size.group(2)), int(size.group(1)), size.end()


def hdr_complete(data, width, height, position):
    """False unless every row is present, run-length encoded or flat."""
    length = len(data)
    encoded = (8 <= width <= 0x7FFF and data[position:position + 2] == b"\2\2"
               and position + 4 <= length and not data[position + 2] & 0x80)
    if not encoded:
        return length - position >= 4 * width * height
    row = bytes((2, 2, width >> 8, width & 255))
    for _ in range(height):
        if data[position:position + 4] != row:
            return False
        position += 4
        for _channel in range(4):
            filled = 0
            while filled < width:
                if position >= length:
                    return False
                count = data[position]
                if count > 128:  # a run: one value repeated
                    filled += count - 128
                    position += 2
                elif count:  # that many literal values
                    filled += count
                    position += 1 + count
                else:
                    return False
            if filled != width or position > length:
                return False
    return True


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
    if relative.lower().endswith(".hdr"):
        header = hdr_header(data)
        if header is None:
            raise _Problem("not a readable Radiance HDR image")
        kind, (width, height, start) = "hdr", header
    else:
        header = image_header(data)
        if header is None:
            raise _Problem("not a readable PNG or JPEG image")
        kind, width, height = header
        expected = "png" if relative.lower().endswith(".png") else "jpeg"
        if kind != expected:
            raise _Problem(
                f"file content is {kind.upper()} but the name says otherwise")
    if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE):
        raise _Problem(f"image is {width}x{height}; each side must be 1 to {MAX_SIDE}")
    if not (hdr_complete(data, width, height, start) if kind == "hdr"
            else is_complete(data, kind)):
        raise _Problem("image file is incomplete (cut off or damaged)")
    return {"path": path, "format": kind, "width": width, "height": height,
            "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def check_textures(spec, base_folder):
    """Check every texture, and the HDRI, of a normalised spec.

    Returns ``(records, errors)``: ``records`` maps the path written in the spec
    to its file record; ``errors`` is a list of ``SpecError`` with JSON paths.
    """
    base = os.path.realpath(base_folder)
    records, problems, errors = {}, {}, []
    named = [(f"$.materials[{index}].textures.{slot}", relative)
             for index, material in enumerate(spec["materials"])
             for slot, relative in material.get("textures", {}).items()]
    if "world" in spec:
        named.append(("$.world.hdri", spec["world"]["hdri"]))
    for path, relative in named:
        if relative not in records and relative not in problems:
            try:
                records[relative] = _inspect(base, relative)
            except _Problem as exc:
                problems[relative] = str(exc)
        if relative in problems:
            errors.append(SpecError(path, problems[relative]))
    unique = {record["path"]: record for record in records.values()}.values()
    if sum(record["bytes"] for record in unique) > MAX_TOTAL_BYTES:
        errors.append(SpecError(
            "$.materials", f"texture files total more than {MAX_TOTAL_BYTES} bytes"))
    if sum(r["width"] * r["height"] for r in unique) > MAX_TOTAL_PIXELS:
        errors.append(SpecError(
            "$.materials", f"textures total more than {MAX_TOTAL_PIXELS} pixels"))
    return records, errors
