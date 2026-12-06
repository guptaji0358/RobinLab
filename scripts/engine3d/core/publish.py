"""Put an exported model and its fallback image into the website.

No bpy. Contract: scripts/docs/ENGINE3D.md, "Publishing to the website".
"""

import hashlib
import json
import math
import os
import tempfile
from pathlib import Path

from . import deliver

BUDGET_BYTES = 5 * 1024 * 1024
DEFAULT_DEST = Path(__file__).resolve().parents[2] / "root" / "assets" / "3d"
MANIFEST = "manifest.json"
_OWNED = ("model-*.glb", "poster-*.png", "poster-*.jpg")


class PublishError(Exception):
    """A model that must not or could not be published."""


def framing(camera, width, height):
    """What the viewer needs to show what the spec camera sees.

    ``target`` (Y-up, metres) is the point on the camera's view line nearest the
    scene origin and ``radius`` its distance; both are ``None`` if the origin is
    not in front of the camera. ``fov`` is the vertical field of view in degrees
    (Blender fits its 36 mm sensor to the longer side of the image).
    """
    x, y, z = camera["rotation"]
    forward = _forward(x, y, z)
    location = camera["location"]
    distance = -sum(a * b for a, b in zip(location, forward))
    target = radius = None
    if distance > 0.01:
        px, py, pz = (a + distance * b for a, b in zip(location, forward))
        target = [round(px, 4) + 0.0, round(pz, 4) + 0.0, round(-py, 4) + 0.0]
        radius = round(distance, 4)
    half = 18.0 / camera["lens_mm"] * min(1.0, height / width)
    return {"orbit": orbit(camera["rotation"]), "target": target,
            "radius": radius, "fov": round(2 * math.degrees(math.atan(half)), 2)}


def _forward(x, y, z):
    """The direction a camera with this XYZ Euler looks, in Z-up."""
    return (
        -math.cos(x) * math.sin(y) * math.cos(z) - math.sin(x) * math.sin(z),
        -math.cos(x) * math.sin(y) * math.sin(z) + math.sin(x) * math.cos(z),
        -math.cos(x) * math.cos(y))


def orbit(rotation):
    """``[theta, phi]`` in degrees for a viewer that looks like the spec camera.

    ``rotation`` is the camera's XYZ Euler in Z-up radians; it looks along its
    own -Z. The viewer is Y-up: theta turns from +Z towards +X, phi down from +Y.
    """
    back_x, back_y, back_z = (-part for part in _forward(*rotation))
    # Z-up (x, y, z) is Y-up (x, z, -y).
    theta = math.degrees(math.atan2(back_x, -back_y))
    phi = math.degrees(math.acos(max(-1.0, min(1.0, back_z))))
    return [round(theta, 2) + 0.0, round(phi, 2) + 0.0]


def load_manifest(dest):
    """The manifest in ``dest``; an empty one if there is none yet."""
    path = Path(dest) / MANIFEST
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"version": 1, "models": []}
    except (OSError, ValueError) as exc:
        raise PublishError(f"cannot read {path}: {exc}") from exc
    if (not isinstance(data, dict) or data.get("version") != 1
            or not isinstance(data.get("models"), list)
            or not all(isinstance(item, dict) and "slug" in item
                       for item in data["models"])):
        raise PublishError(f"{path} is not a version 1 manifest")
    return data


def publish(spec, spec_hash, model_path, poster_path, dest, title=None):
    """Publish a model made from a scene spec. See ``add``."""
    return add(spec["name"], None, model_path, poster_path, {
        "width": spec["render"]["width"], "height": spec["render"]["height"],
        **framing(spec["camera"], spec["render"]["width"],
                  spec["render"]["height"]),
        "spec_hash": spec_hash}, dest, title)


def add(slug, default_title, model_path, poster_path, details, dest,
        title=None):
    """Copy one model and poster into ``dest`` and list them in the manifest.

    File names carry a content hash, so a changed file never keeps an old URL.
    A model published again under the same slug keeps its place in the list and,
    without ``title``, its title. Returns the manifest entry. A refused model
    changes nothing.
    """
    size = os.path.getsize(model_path)
    if size > BUDGET_BYTES:
        raise PublishError(
            f"the model is {size} bytes; the web budget is {BUDGET_BYTES}")
    dest = Path(dest)
    manifest = load_manifest(dest)
    models = manifest["models"]
    place = next((index for index, item in enumerate(models)
                  if item["slug"] == slug), None)
    if title is None:
        title = (
            (models[place].get("title") if place is not None else None)
            or default_title
            or slug.replace("-", " ").replace("_", " ").capitalize())

    names = {}
    for key, source, stem, extension in (
            ("model", model_path, "model", ".glb"),
            ("poster", poster_path, "poster",
             Path(poster_path).suffix.lower())):
        digest = hashlib.sha256(Path(source).read_bytes()).hexdigest()
        names[key] = f"{slug}/{stem}-{digest[:12]}{extension}"
    deliver.copy_atomic(model_path, dest / names["model"])
    deliver.copy_atomic(poster_path, dest / names["poster"])

    entry = {"slug": slug, "title": title, **names, "bytes": size, **details}
    if place is None:
        models.append(entry)
    else:
        models[place] = entry
    _write(dest / MANIFEST, manifest)

    # Only now is nothing pointing at the previous files of this model.
    _delete_files(dest / slug, {dest / names["model"], dest / names["poster"]})
    return entry


def remove(slug, dest):
    """Take one model out of the manifest, then delete its files."""
    dest = Path(dest)
    manifest = load_manifest(dest)
    manifest["models"] = [
        item for item in manifest["models"] if item["slug"] != slug]
    _write(dest / MANIFEST, manifest)
    folder = dest / slug
    if folder.resolve().parent == dest.resolve():
        _delete_files(folder, set())
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()


def _delete_files(folder, keep):
    """Delete the files this module writes, and only those."""
    for pattern in _OWNED:
        for old in folder.glob(pattern):
            if old not in keep:
                old.unlink()


def _write(path, data):
    handle, temporary = tempfile.mkstemp(
        prefix=".partial-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as stream:
            json.dump(data, stream, indent=2, ensure_ascii=False)
            stream.write("\n")
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
