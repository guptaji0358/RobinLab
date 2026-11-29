"""Scene spec, version 1: validation, normalisation and hashing.

Contract: scripts/docs/ENGINE3D.md. No bpy. The public functions never raise on
any input content; every problem is returned as an error with a JSON path.
"""

import hashlib
import json
import math
import os
import re
import stat
from dataclasses import dataclass, field

MAX_BYTES = 1024 * 1024
MAX_ERRORS = 100  # keeps memory and output bounded for hostile specs
MAX_DEPTH = 64  # a valid spec nests 5 deep; this keeps parsing and paths bounded

PRIMITIVES = ("cube", "plane", "uv_sphere", "ico_sphere", "cylinder", "cone",
              "torus", "monkey", "empty")
LIGHT_TYPES = ("point", "sun", "spot", "area")
ENGINES = ("eevee", "cycles")
MODIFIER_TYPES = ("subdivision", "bevel")
TEXTURE_SLOTS = ("base_color", "metallic", "roughness", "normal")
MAX_TEXTURE_PATH = 255

_ID = re.compile(r"[a-z][a-z0-9_-]{0,63}")
_PLAIN_KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
# Strings (possibly unterminated) or brackets; possessive, so always linear.
_TOKEN = re.compile(r'"(?:[^"\\]++|\\.)*+"?|[\[\]{}]', re.DOTALL)
# One folder or file name: no leading dot, so "." and ".." cannot be written, and
# no trailing dot or space, which Windows silently removes.
_SEGMENT = re.compile(r"[A-Za-z0-9_-](?:[A-Za-z0-9_. -]*[A-Za-z0-9_-])?")
_DEVICE = re.compile(r"(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\..*)?", re.IGNORECASE)
_FLOAT_MAX = 1.7976931348623157e308
_REQUIRED = object()


@dataclass(frozen=True)
class SpecError:
    path: str
    message: str

    def as_dict(self):
        return {"path": self.path, "message": self.message}


@dataclass
class ValidationResult:
    valid: bool
    errors: list = field(default_factory=list)
    spec: "dict | None" = None
    spec_hash: "str | None" = None
    unreadable: bool = False  # the file could not be read at all
    # File records of the named assets, set by a caller that checks them.
    assets: dict = field(default_factory=dict)


class _Object(dict):
    """A parsed JSON object that remembers the values of repeated keys."""

    repeated = ()


class _HugeInt:
    """An integer literal too long for Python to convert."""


def _pairs(pairs):
    obj = _Object()
    repeated = []
    for key, value in pairs:
        if key in obj:
            repeated.append((key, obj[key]))
        obj[key] = value
    if repeated:
        obj.repeated = repeated
    return obj


def _parse_int(text):
    try:
        return int(text)
    except ValueError:
        return _HugeInt()


def _bad_number(value):
    """True for NaN, Infinity and numbers too large to be a finite float."""
    if isinstance(value, float):
        return not math.isfinite(value)
    if type(value) is int:
        return not -_FLOAT_MAX <= value <= _FLOAT_MAX
    return isinstance(value, _HugeInt)


def _key_path(path, key):
    if len(key) <= 80 and _PLAIN_KEY.fullmatch(key):
        return f"{path}.{key}"
    if len(key) > 80:
        key = key[:77] + "..."
    return f"{path}[{json.dumps(key)}]"  # ASCII-only, safe to print anywhere


def _too_deep(text):
    depth = 0
    for match in _TOKEN.finditer(text):
        token = match.group()
        if token in ("[", "{"):
            depth += 1
            if depth > MAX_DEPTH:
                return True
        elif token in ("]", "}"):
            depth -= 1
    return False


class _Checker:
    """Collects every error; each check returns the normalised value or None."""

    def __init__(self):
        self.errors = []

    def error(self, path, message):
        if len(self.errors) < MAX_ERRORS:
            self.errors.append(SpecError(path, message))
        elif len(self.errors) == MAX_ERRORS:
            self.errors.append(SpecError(
                "$", f"too many errors; only the first {MAX_ERRORS} are listed"))

    def scan(self, root):
        """Report repeated keys and non-finite numbers anywhere in the document."""
        stack = [(root, "$")]
        while stack:
            value, path = stack.pop()
            children = []
            if isinstance(value, dict):
                children = [(v, _key_path(path, k)) for k, v in value.items()]
                for key, dropped in getattr(value, "repeated", ()):
                    self.error(_key_path(path, key), "duplicate key")
                    children.append((dropped, _key_path(path, key)))
            elif isinstance(value, list):
                children = [(v, f"{path}[{i}]") for i, v in enumerate(value)]
            elif _bad_number(value):
                self.error(path, "number must be finite (NaN, Infinity and "
                                 "oversized numbers are not allowed)")
            stack.extend(reversed(children))

    # -- containers ---------------------------------------------------------

    def mapping(self, value, path, keys):
        if not isinstance(value, dict):
            self.error(path, "must be an object")
            return False
        for key in value:
            if key not in keys:
                self.error(_key_path(path, key), "unknown key")
        return True

    def get(self, obj, key, path, check, default=_REQUIRED):
        if key in obj:
            return check(obj[key], f"{path}.{key}")
        if default is _REQUIRED:
            self.error(f"{path}.{key}", "required key is missing")
            return None
        return default

    def array(self, item, maximum, minimum=0):
        def check(value, path):
            if not isinstance(value, list):
                self.error(path, "must be an array")
                return None
            if not minimum <= len(value) <= maximum:
                self.error(path, f"must have {minimum} to {maximum} items, "
                                 f"has {len(value)}")
            return [item(v, f"{path}[{i}]") for i, v in enumerate(value)]
        return check

    # -- scalars (non-finite numbers are already reported by scan) -----------

    def number(self, minimum=None, maximum=None, above=None, nonzero=False):
        def check(value, path):
            if _bad_number(value):
                return None
            if type(value) not in (int, float):
                self.error(path, "must be a number")
                return None
            number = float(value) + 0.0  # turns -0.0 into 0.0
            if above is not None and not number > above:
                self.error(path, f"must be greater than {above}")
            elif minimum is not None and number < minimum:
                self.error(path, f"must be at least {minimum}")
            elif maximum is not None and number > maximum:
                self.error(path, f"must be at most {maximum}")
            elif nonzero and number == 0.0:
                self.error(path, "must not be zero")
            else:
                return number
            return None
        return check

    def integer(self, minimum, maximum):
        def check(value, path):
            if _bad_number(value):
                return None
            if type(value) is not int:
                self.error(path, "must be an integer")
            elif not minimum <= value <= maximum:
                if minimum == maximum:
                    self.error(path, f"must be exactly {minimum}")
                else:
                    self.error(path, f"must be from {minimum} to {maximum}")
            else:
                return value
            return None
        return check

    def boolean(self, value, path):
        if isinstance(value, bool):
            return value
        self.error(path, "must be true or false")
        return None

    def identifier(self, value, path):
        if isinstance(value, str) and _ID.fullmatch(value):
            return value
        self.error(path, "must be an id string matching ^[a-z][a-z0-9_-]{0,63}$")
        return None

    def choice(self, options):
        def check(value, path):
            if isinstance(value, str) and value in options:
                return value
            self.error(path, "must be one of: " + ", ".join(options))
            return None
        return check

    def triple(self, **limits):
        item = self.number(**limits)

        def check(value, path):
            if not isinstance(value, list) or len(value) != 3:
                self.error(path, "must be an array of 3 numbers")
                return None
            return [item(v, f"{path}[{i}]") for i, v in enumerate(value)]
        return check

    def vec3(self, value, path):
        return self.triple()(value, path)

    def color(self, value, path):
        return self.triple(minimum=0, maximum=1)(value, path)

    # -- spec items -----------------------------------------------------------

    def material(self, value, path):
        keys = ("id", "base_color", "metallic", "roughness", "textures")
        if not self.mapping(value, path, keys):
            return None
        unit = self.number(minimum=0, maximum=1)
        result = {
            "id": self.get(value, "id", path, self.identifier),
            "base_color": self.get(value, "base_color", path, self.color,
                                   [0.8, 0.8, 0.8]),
            "metallic": self.get(value, "metallic", path, unit, 0.0),
            "roughness": self.get(value, "roughness", path, unit, 0.5),
        }
        if "textures" in value:  # stays absent otherwise: older hashes hold
            result["textures"] = self.textures(value["textures"],
                                               f"{path}.textures")
        return result

    def textures(self, value, path):
        if not self.mapping(value, path, TEXTURE_SLOTS):
            return None
        if not value:
            self.error(path, "must name at least one texture")
        return {slot: self.texture_path(value[slot], f"{path}.{slot}")
                for slot in TEXTURE_SLOTS if slot in value}

    def texture_path(self, value, path):
        if _is_asset_path(value, (".png", ".jpg", ".jpeg")):
            return value
        self.error(path, "must be a relative .png, .jpg or .jpeg path inside the "
                         "spec folder, using / and only letters, digits, space, "
                         "'.', '_' and '-'")
        return None

    def hdri_path(self, value, path):
        if _is_asset_path(value, (".hdr",)):
            return value
        self.error(path, "must be a relative .hdr path inside the spec folder, "
                         "using / and only letters, digits, space, '.', '_' "
                         "and '-'")
        return None

    def world(self, value, path):
        if not self.mapping(value, path, ("hdri", "strength", "rotation")):
            return None
        return {
            "hdri": self.get(value, "hdri", path, self.hdri_path),
            "strength": self.get(value, "strength", path,
                                 self.number(minimum=0, maximum=1000), 1.0),
            "rotation": self.get(value, "rotation", path, self.number(), 0.0),
        }

    def modifier(self, value, path):
        if not isinstance(value, dict):
            self.error(path, "must be an object")
            return None
        kind = self.get(value, "type", path, self.choice(MODIFIER_TYPES))
        if kind == "subdivision":
            self.mapping(value, path, ("type", "levels"))
            return {"type": kind, "levels": self.get(
                value, "levels", path, self.integer(0, 6))}
        if kind == "bevel":
            self.mapping(value, path, ("type", "width", "segments"))
            return {
                "type": kind,
                "width": self.get(value, "width", path,
                                  self.number(above=0, maximum=100)),
                "segments": self.get(value, "segments", path,
                                     self.integer(1, 16), 1),
            }
        # Type unknown: only keys that no modifier has can be judged.
        self.mapping(value, path, ("type", "levels", "width", "segments"))
        return None

    def object_(self, value, path):
        keys = ("id", "primitive", "size", "location", "rotation", "scale",
                "parent", "material", "smooth", "modifiers")
        if not self.mapping(value, path, keys):
            return None
        result = {
            "id": self.get(value, "id", path, self.identifier),
            "primitive": self.get(value, "primitive", path,
                                  self.choice(PRIMITIVES)),
            "size": self.get(value, "size", path,
                             self.number(above=0, maximum=1000), 2.0),
            "location": self.get(value, "location", path, self.vec3,
                                 [0.0, 0.0, 0.0]),
            "rotation": self.get(value, "rotation", path, self.vec3,
                                 [0.0, 0.0, 0.0]),
            "scale": self.get(value, "scale", path, self.triple(nonzero=True),
                              [1.0, 1.0, 1.0]),
            "smooth": self.get(value, "smooth", path, self.boolean, False),
        }
        for key in ("parent", "material"):
            if key in value:
                result[key] = self.identifier(value[key], f"{path}.{key}")
        empty = result["primitive"] == "empty"
        if empty:
            for key in ("material", "modifiers"):
                if key in value:
                    self.error(f"{path}.{key}", "not allowed on an empty")
        modifiers = self.get(value, "modifiers", path,
                             self.array(self.modifier, 16), [])
        if not empty:
            result["modifiers"] = modifiers
        return result

    def light(self, value, path):
        keys = ("id", "type", "energy", "color", "location", "rotation",
                "size", "spot_angle")
        if not self.mapping(value, path, keys):
            return None
        result = {
            "id": self.get(value, "id", path, self.identifier),
            "type": self.get(value, "type", path, self.choice(LIGHT_TYPES)),
            "energy": self.get(value, "energy", path,
                               self.number(minimum=0, maximum=1000000)),
            "color": self.get(value, "color", path, self.color,
                              [1.0, 1.0, 1.0]),
            "location": self.get(value, "location", path, self.vec3,
                                 [0.0, 0.0, 0.0]),
            "rotation": self.get(value, "rotation", path, self.vec3,
                                 [0.0, 0.0, 0.0]),
        }
        kind = result["type"]
        for key, owner, check, default in (
                ("size", "area", self.number(above=0, maximum=1000), 1.0),
                ("spot_angle", "spot", self.number(above=0, maximum=math.pi),
                 math.pi / 4)):
            if key in value:
                if kind is not None and kind != owner:
                    self.error(f"{path}.{key}",
                               f"only allowed on {owner} lights")
                result[key] = check(value[key], f"{path}.{key}")
            elif kind == owner:
                result[key] = default
        return result

    def camera(self, value, path):
        if not self.mapping(value, path, ("location", "rotation", "lens_mm")):
            return None
        return {
            "location": self.get(value, "location", path, self.vec3),
            "rotation": self.get(value, "rotation", path, self.vec3),
            "lens_mm": self.get(value, "lens_mm", path,
                                self.number(minimum=1, maximum=1000), 50.0),
        }

    def render(self, value, path):
        keys = ("engine", "width", "height", "samples", "denoise", "seed")
        if not self.mapping(value, path, keys):
            return None
        pixels = self.integer(16, 8192)
        result = {
            "engine": self.get(value, "engine", path, self.choice(ENGINES)),
            "width": self.get(value, "width", path, pixels),
            "height": self.get(value, "height", path, pixels),
            "samples": self.get(value, "samples", path, self.integer(1, 4096)),
            "seed": self.get(value, "seed", path,
                             self.integer(0, 2147483647), 0),
        }
        if "denoise" in value:
            if result["engine"] == "eevee":
                self.error(f"{path}.denoise", "only allowed with the cycles engine")
            result["denoise"] = self.boolean(value["denoise"], f"{path}.denoise")
        elif result["engine"] == "cycles":
            result["denoise"] = False
        return result

    # -- whole document -------------------------------------------------------

    def document(self, value):
        keys = ("schema_version", "name", "materials", "objects", "lights",
                "camera", "render", "world")
        if not self.mapping(value, "$", keys):
            return None
        result = {
            "schema_version": self.get(value, "schema_version", "$",
                                       self.integer(1, 1)),
            "name": self.get(value, "name", "$", self.identifier),
            "materials": self.get(value, "materials", "$",
                                  self.array(self.material, 256), []),
            "objects": self.get(value, "objects", "$",
                                self.array(self.object_, 1000, minimum=1)),
            "lights": self.get(value, "lights", "$",
                               self.array(self.light, 64), []),
            "camera": self.get(value, "camera", "$", self.camera),
            "render": self.get(value, "render", "$", self.render),
        }
        if "world" in value:  # stays absent otherwise: older hashes hold
            result["world"] = self.world(value["world"], "$.world")
        self.references(value)
        return result

    def references(self, document):
        """Unique ids, parent and material targets, and parent cycles."""
        def items(key):
            array = document.get(key)
            if not isinstance(array, list):
                return []
            return [(f"$.{key}[{i}]", item) for i, item in enumerate(array)
                    if isinstance(item, dict)]

        def unique(entries, seen):
            for path, item in entries:
                ident = item.get("id")
                if not isinstance(ident, str):
                    continue
                if ident in seen:
                    self.error(f"{path}.id",
                               f"id is already used at {seen[ident]}")
                else:
                    seen[ident] = path

        materials, objects = {}, {}
        unique(items("materials"), materials)
        unique(items("objects"), objects)
        unique(items("lights"), dict(objects))  # lights share the object names

        parents, paths = {}, {}
        for path, item in items("objects"):
            ident, parent = item.get("id"), item.get("parent")
            material = item.get("material")
            if _is_id(material) and material not in materials:
                self.error(f"{path}.material", "no material has this id")
            if not _is_id(parent):
                continue  # absent, or already reported as a bad id
            if parent == ident:
                self.error(f"{path}.parent", "an object cannot be its own parent")
            elif parent not in objects:
                self.error(f"{path}.parent", "no object has this id")
            elif isinstance(ident, str) and objects[ident] == path:
                parents[ident] = parent
                paths[ident] = f"{path}.parent"

        done = set()
        for start in parents:
            chain = {}  # id -> position, in walking order
            node = start
            while node in parents and node not in done and node not in chain:
                chain[node] = len(chain)
                node = parents[node]
            if node in chain:
                for member in list(chain)[chain[node]:]:
                    self.error(paths[member], "parent links form a cycle")
            done.update(chain)


def _is_id(value):
    return isinstance(value, str) and _ID.fullmatch(value) is not None


def _is_asset_path(value, extensions):
    return (isinstance(value, str) and len(value) <= MAX_TEXTURE_PATH
            and value.lower().endswith(extensions)
            and all(_SEGMENT.fullmatch(part) and not _DEVICE.fullmatch(part)
                    for part in value.split("/")))


def asset_paths(normalised):
    """Every file a normalised spec names, as written in the spec."""
    paths = [relative for material in normalised["materials"]
             for relative in material.get("textures", {}).values()]
    if "world" in normalised:
        paths.append(normalised["world"]["hdri"])
    return paths


def spec_hash(normalised):
    """SHA-256 hex of an already normalised spec."""
    text = json.dumps(normalised, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _failure(message, unreadable=False):
    return ValidationResult(False, [SpecError("$", message)],
                            unreadable=unreadable)


def _validate(text):
    if not isinstance(text, str):
        return _failure("spec text must be a string")
    too_big = f"spec is larger than {MAX_BYTES} bytes"
    if len(text) > MAX_BYTES:
        return _failure(too_big)
    try:
        size = len(text.encode("utf-8"))
    except UnicodeEncodeError:
        return _failure("spec is not valid UTF-8 text")
    if size > MAX_BYTES:
        return _failure(too_big)
    if text.startswith("﻿"):
        return _failure("byte order mark is not allowed; save as UTF-8 without BOM")
    if _too_deep(text):
        return _failure(f"nesting is deeper than {MAX_DEPTH} levels")
    try:
        document = json.loads(text, object_pairs_hook=_pairs,
                              parse_int=_parse_int)
    except json.JSONDecodeError as exc:
        return _failure(f"not valid JSON: {exc.msg} "
                        f"(line {exc.lineno}, column {exc.colno})")
    checker = _Checker()
    checker.scan(document)
    normalised = checker.document(document)
    if checker.errors:
        return ValidationResult(False, checker.errors)
    return ValidationResult(True, [], normalised, spec_hash(normalised))


def validate_text(text):
    """Validate a spec given as a string. Never raises on any content."""
    try:
        return _validate(text)
    except Exception as exc:  # a validator fault must still be a recorded failure
        return _failure(f"validator failed: {type(exc).__name__}")


def validate_file(path):
    """Validate a spec file. `.unreadable` is set if it could not be read."""
    try:
        name = os.fspath(path) if not isinstance(path, int) else None
        if name is None:
            return _failure("path must be a file path", unreadable=True)
        if not stat.S_ISREG(os.stat(name).st_mode):
            return _failure("cannot read file: not a regular file", unreadable=True)
        with open(name, "rb") as handle:
            data = handle.read(MAX_BYTES + 1)
    except (OSError, ValueError, TypeError) as exc:
        reason = getattr(exc, "strerror", None) or type(exc).__name__
        return _failure(f"cannot read file: {reason}", unreadable=True)
    except Exception as exc:
        return _failure(f"cannot read file: {type(exc).__name__}", unreadable=True)
    if len(data) > MAX_BYTES:
        return _failure(f"spec is larger than {MAX_BYTES} bytes")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        return _failure(f"spec is not valid UTF-8 (byte offset {exc.start})")
    return validate_text(text)
