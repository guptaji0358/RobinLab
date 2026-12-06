"""Check an exported GLB file: container, structure and fidelity to the spec.

Contract: scripts/docs/ENGINE3D.md, "GLB validation". No bpy. This covers what
the engine's own exporter produces; it is not a full glTF 2.0 conformance test,
and Draco or image data is not decoded.
"""

import json
import math
import struct

from .assets import image_header, is_complete

DRACO = "KHR_draco_mesh_compression"
LIGHTS = "KHR_lights_punctual"
WEB_BUDGET_BYTES = 5 * 1024 * 1024
DEFAULT_MATERIAL = "_default"
CAMERA_NODE = "Camera"

_MAGIC = b"glTF"
_JSON = 0x4E4F534A
_BIN = 0x004E4942
_COMPONENT_BYTES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
_TYPE_SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4,
              "MAT2": 4, "MAT3": 9, "MAT4": 16}
_MIME = {"image/png": "png", "image/jpeg": "jpeg"}
WEBP = "EXT_texture_webp"
_TOLERANCE = 1e-4


class _Invalid(Exception):
    """The file is too broken to go on checking."""


def _require(condition, message):
    if not condition:
        raise _Invalid(message)


def _is_webp(data):
    return (len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
            and struct.unpack_from("<I", data, 4)[0] + 8 <= len(data))


def split(data):
    """Return ``(document, binary_chunk)`` of a GLB, or raise ``ValueError``."""
    try:
        return _split(data)
    except _Invalid as exc:
        raise ValueError(str(exc)) from None


def _split(data):
    _require(len(data) >= 20 and data[:4] == _MAGIC, "not a GLB file")
    version, length = struct.unpack_from("<II", data, 4)
    _require(version == 2, f"GLB version is {version}, not 2")
    _require(length == len(data),
             f"header says {length} bytes, file has {len(data)}")
    chunks, position = [], 12
    while position < len(data):
        _require(position + 8 <= len(data), "chunk header is cut off")
        size, kind = struct.unpack_from("<II", data, position)
        position += 8
        _require(size % 4 == 0, "chunk length is not a multiple of 4")
        _require(position + size <= len(data), "chunk is cut off")
        chunks.append((kind, data[position:position + size]))
        position += size
    _require(chunks and chunks[0][0] == _JSON, "first chunk is not JSON")
    _require(len(chunks) <= 2 and all(k == _BIN for k, _ in chunks[1:]),
             "only one JSON and one binary chunk are expected")
    try:
        document = json.loads(chunks[0][1].decode("utf-8"))
    except (ValueError, RecursionError) as exc:
        raise _Invalid(f"JSON chunk cannot be read: {exc}") from None
    _require(isinstance(document, dict), "JSON chunk is not an object")
    return document, chunks[1][1] if len(chunks) == 2 else b""


def _items(document, key):
    value = document.get(key, [])
    _require(isinstance(value, list) and all(isinstance(v, dict) for v in value),
             f"{key} must be an array of objects")
    return value


def _at(items, index, what):
    _require(type(index) is int and 0 <= index < len(items),
             f"{what} points to a missing item: {index!r}")
    return items[index]


def _count(value, what, minimum=0):
    _require(type(value) is int and value >= minimum,
             f"{what} must be an integer of at least {minimum}")
    return value


def _check_structure(document, binary, errors):
    asset = document.get("asset")
    _require(isinstance(asset, dict) and asset.get("version") == "2.0",
             "asset.version is not 2.0")
    buffers = _items(document, "buffers")
    _require(len(buffers) <= 1, "more than one buffer")
    for buffer in buffers:
        _require("uri" not in buffer, "buffer refers to an external file")
        _require(_count(buffer.get("byteLength"), "buffer.byteLength", 1)
                 <= len(binary), "buffer is longer than the binary chunk")
    views = _items(document, "bufferViews")
    for index, view in enumerate(views):
        buffer = _at(buffers, view.get("buffer"), f"bufferViews[{index}]")
        start = _count(view.get("byteOffset", 0), "byteOffset")
        size = _count(view.get("byteLength"), "byteLength", 1)
        _require(start + size <= buffer["byteLength"],
                 f"bufferViews[{index}] runs past its buffer")

    meshes = _items(document, "meshes")
    accessors = _items(document, "accessors")
    materials = _items(document, "materials")
    required = document.get("extensionsRequired", [])
    _require(isinstance(required, list), "extensionsRequired must be an array")
    compressed = set()  # accessors whose data lives in a Draco block
    for number, mesh in enumerate(meshes):
        primitives = mesh.get("primitives")
        _require(isinstance(primitives, list) and primitives,
                 f"meshes[{number}] has no primitives")
        for primitive in primitives:
            what = f"meshes[{number}]"
            _require(isinstance(primitive, dict)
                     and isinstance(primitive.get("attributes"), dict),
                     f"{what} has a primitive without attributes")
            used = list(primitive["attributes"].values())
            if "indices" in primitive:
                used.append(primitive["indices"])
            for index in used:
                _at(accessors, index, what)
            _require("POSITION" in primitive["attributes"],
                     f"{what} has no POSITION attribute")
            if "material" in primitive:
                _at(materials, primitive["material"], what)
            draco = (primitive.get("extensions") or {}).get(DRACO)
            if draco is not None:
                _require(DRACO in required, f"{DRACO} is used but not required")
                _at(views, draco.get("bufferView"), f"{what} Draco data")
                compressed.update(used)
    for index, accessor in enumerate(accessors):
        what = f"accessors[{index}]"
        component = _COMPONENT_BYTES.get(accessor.get("componentType"))
        size = _TYPE_SIZE.get(accessor.get("type"))
        _require(component and size, f"{what} has an unknown type")
        count = _count(accessor.get("count"), f"{what}.count", 1)
        if "bufferView" not in accessor:
            _require(index in compressed, f"{what} has no data")
            continue
        view = _at(views, accessor["bufferView"], what)
        element = component * size
        stride = view.get("byteStride", element)
        start = _count(accessor.get("byteOffset", 0), "byteOffset")
        _require(start + _count(stride, "byteStride", 1) * (count - 1) + element
                 <= view["byteLength"], f"{what} runs past its buffer view")

    images = _items(document, "images")
    for index, image in enumerate(images):
        what = f"images[{index}]"
        _require("uri" not in image, f"{what} refers to an external file")
        view = _at(views, image.get("bufferView"), what)
        start = view.get("byteOffset", 0)
        data = binary[start:start + view["byteLength"]]
        if image.get("mimeType") == "image/webp":
            if not _is_webp(data):
                errors.append(f"{what} is not a complete WebP")
            continue
        header = image_header(data)
        if header is None or header[0] != _MIME.get(image.get("mimeType")):
            errors.append(f"{what} is not the PNG or JPEG it claims to be")
        elif not is_complete(data, header[0]):
            errors.append(f"{what} is incomplete")
    textures = _items(document, "textures")
    for index, texture in enumerate(textures):
        webp = (texture.get("extensions") or {}).get(WEBP)
        _at(images, (webp or texture).get("source"), f"textures[{index}]")
        if "sampler" in texture:
            _at(_items(document, "samplers"), texture["sampler"],
                f"textures[{index}]")
    for material in materials:
        pbr = material.get("pbrMetallicRoughness", {})
        _require(isinstance(pbr, dict), "pbrMetallicRoughness must be an object")
        for info in (pbr.get("baseColorTexture"),
                     pbr.get("metallicRoughnessTexture"),
                     material.get("normalTexture")):
            if info is not None:
                _require(isinstance(info, dict), "texture info must be an object")
                _at(textures, info.get("index"), "material texture")

    nodes = _items(document, "nodes")
    cameras = _items(document, "cameras")
    parents = {}
    for index, node in enumerate(nodes):
        what = f"nodes[{index}]"
        if "mesh" in node:
            _at(meshes, node["mesh"], what)
        if "camera" in node:
            _at(cameras, node["camera"], what)
        children = node.get("children", [])
        _require(isinstance(children, list), f"{what}.children must be an array")
        for child in children:
            _at(nodes, child, what)
            _require(child not in parents, f"nodes[{child}] has two parents")
            parents[child] = index
    for index in parents:
        seen, node = set(), index
        while node in parents:
            _require(node not in seen, "node hierarchy has a cycle")
            seen.add(node)
            node = parents[node]
    scenes = _items(document, "scenes")
    _require(scenes, "there is no scene")
    for scene in scenes:
        roots = scene.get("nodes", [])
        _require(isinstance(roots, list), "scene.nodes must be an array")
        for root in roots:
            _at(nodes, root, "scene")
            _require(root not in parents, "a scene root node has a parent")


def _close(actual, expected):
    values = actual if isinstance(actual, list) else [actual]
    return (len(values) == len(expected)
            and all(type(a) in (int, float)
                    and math.isclose(a, b, abs_tol=_TOLERANCE)
                    for a, b in zip(values, expected)))


def _check_material(found, wanted, errors):
    name = wanted["id"]
    textured = wanted.get("textures", {})
    pbr = found.get("pbrMetallicRoughness", {})
    factor = pbr.get("baseColorFactor", [1, 1, 1, 1])
    color = ([1, 1, 1] if "base_color" in textured else wanted["base_color"])
    if not _close(factor, [*color, 1]):
        errors.append(f"material {name!r}: base colour factor is {factor}")
    if ("base_color" in textured) != ("baseColorTexture" in pbr):
        errors.append(f"material {name!r}: base colour texture does not match")
    for slot, key in (("metallic", "metallicFactor"),
                      ("roughness", "roughnessFactor")):
        value = pbr.get(key, 1)
        expected = 1 if slot in textured else wanted[slot]
        if not _close(value, [expected]):
            errors.append(f"material {name!r}: {key} is {value}, "
                          f"expected {expected}")
    packed = "metallic" in textured or "roughness" in textured
    if packed != ("metallicRoughnessTexture" in pbr):
        errors.append(f"material {name!r}: metallic-roughness texture does not "
                      "match")
    if ("normal" in textured) != ("normalTexture" in found):
        errors.append(f"material {name!r}: normal texture does not match")


def _check_fidelity(document, spec, errors):
    nodes = document.get("nodes", [])
    by_name = {node.get("name"): index for index, node in enumerate(nodes)}
    if LIGHTS in document.get("extensionsUsed", []):
        errors.append("the file contains lights")
    camera = by_name.get(CAMERA_NODE)
    if camera is None or "camera" not in nodes[camera]:
        errors.append("the camera is missing")
    wanted = {item["id"]: item for item in spec["materials"]}
    checked = set()
    for item in spec["objects"]:
        name = item["id"]
        index = by_name.get(name)
        if index is None:
            errors.append(f"object {name!r} is missing")
            continue
        parent = item.get("parent")
        if parent is not None and (
                parent not in by_name
                or index not in nodes[by_name[parent]].get("children", [])):
            errors.append(f"object {name!r} is not a child of {parent!r}")
        if item["primitive"] == "empty":
            continue
        if "mesh" not in nodes[index]:
            errors.append(f"object {name!r} has no mesh")
            continue
        expected = item.get("material", DEFAULT_MATERIAL)
        textured = bool(wanted.get(expected, {}).get("textures"))
        for primitive in document["meshes"][nodes[index]["mesh"]]["primitives"]:
            attributes = primitive["attributes"]
            if "NORMAL" not in attributes:
                errors.append(f"object {name!r} has no normals")
            if textured and "TEXCOORD_0" not in attributes:
                errors.append(f"object {name!r} has no texture coordinates")
            number = primitive.get("material")
            found = None if number is None else document["materials"][number]
            if found is None or found.get("name") != expected:
                errors.append(f"object {name!r} does not use {expected!r}")
            elif expected in wanted and expected not in checked:
                checked.add(expected)
                _check_material(found, wanted[expected], errors)


def check(data, spec=None, draco=None):
    """Check GLB bytes and return ``(errors, summary)``. Never raises on content.

    ``spec`` (normalised) adds the fidelity checks. ``draco`` True or False
    requires meshes to be compressed or not.
    """
    errors, summary = [], {}
    try:
        document, binary = _split(data)
        _check_structure(document, binary, errors)
        meshes = document.get("meshes", [])
        flags = [DRACO in (p.get("extensions") or {})
                 for mesh in meshes for p in mesh["primitives"]]
        if draco is True and not all(flags):
            errors.append("Draco compression was asked for but is not applied")
        if draco is False and any(flags):
            errors.append("the file is Draco compressed")
        if spec is not None:
            _check_fidelity(document, spec, errors)
        summary = {
            "bytes": len(data),
            "draco": bool(flags) and all(flags),
            "extensions_required": document.get("extensionsRequired", []),
            **{key: len(document.get(key, [])) for key in (
                "nodes", "meshes", "materials", "images", "cameras")},
        }
    except _Invalid as exc:
        errors.append(str(exc))
    except Exception as exc:  # a wrong type deep inside must still be recorded
        errors.append(f"file is malformed: {type(exc).__name__}")
    return errors, summary
