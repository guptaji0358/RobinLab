# SPDX-License-Identifier: GPL-3.0-or-later
"""Render a still and export a web GLB from an opened ``.blend`` file.

Started by ``engine3d/core/sync.py`` as::

    blender --background --factory-startup --disable-autoexec <file.blend>
            ... --python blend.py -- --out <folder>

Writes ``poster.jpg``, ``model.glb`` and ``result.json`` into the folder. The
``.blend`` file is never saved, and its scripts are not run.
"""

import json
import math
import os
import sys

import bpy
from mathutils import Vector

MAX_SIDE = 1920
CYCLES_SAMPLES = 128
EEVEE_SAMPLES = 64
IDLE_NAMES = ("idle", "swim_cruise", "swim_normal", "hover")


def meshes(scene):
    return [o for o in scene.objects if o.type == "MESH" and not o.hide_render]


def render(scene, path):
    r = scene.render
    scale = r.resolution_percentage / 100.0
    scale *= min(1.0, MAX_SIDE / (max(r.resolution_x, r.resolution_y) * scale))
    r.resolution_x = max(16, round(r.resolution_x * scale))
    r.resolution_y = max(16, round(r.resolution_y * scale))
    r.resolution_percentage = 100
    if r.engine == "CYCLES":
        scene.cycles.samples = min(scene.cycles.samples, CYCLES_SAMPLES)
        scene.cycles.device = "CPU"
    elif hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = min(
            scene.eevee.taa_render_samples, EEVEE_SAMPLES)
    r.image_settings.media_type = "IMAGE"
    r.image_settings.file_format = "JPEG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.quality = 90
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    return r.resolution_x, r.resolution_y


def framing(scene):
    """The viewer camera that shows what the file's camera sees (Y-up)."""
    camera = scene.camera.evaluated_get(bpy.context.evaluated_depsgraph_get())
    matrix = camera.matrix_world
    location = matrix.translation.copy()
    forward = (matrix.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()
    back = -forward
    theta = math.degrees(math.atan2(back.x, -back.y))
    phi = math.degrees(math.acos(max(-1.0, min(1.0, back.z))))
    result = {"orbit": [round(theta, 2) + 0.0, round(phi, 2) + 0.0],
              "target": None, "radius": None, "fov": 30.0}
    kind = camera.data.type
    if kind not in ("PERSP", "ORTHO"):
        return result
    corners = camera.data.view_frame(scene=scene)
    height = max(c.y for c in corners) - min(c.y for c in corners)
    if kind == "PERSP":
        result["fov"] = round(
            2 * math.degrees(math.atan(height / 2 / -corners[0].z)), 2)
    else:  # the web viewer has no orthographic camera: a long lens comes close
        result["fov"] = 10.0
    points = [o.matrix_world @ Vector(c)
              for o in meshes(scene) for c in o.bound_box]
    if points:
        centre = Vector([(min(p[i] for p in points) + max(p[i] for p in points)) / 2
                         for i in range(3)])
        distance = (centre - location).dot(forward)
        if distance > 0:
            aim = location + forward * distance
            if kind == "ORTHO":
                distance = height / 2 / math.tan(math.radians(result["fov"] / 2))
            result["target"] = [round(aim.x, 5), round(aim.z, 5),
                                round(-aim.y, 5) + 0.0]
            result["radius"] = round(distance, 5)
    return result


def corner_colour(path):
    """The colour of the rendered image's first pixel, as ``#rrggbb``."""
    image = bpy.data.images.load(path)
    colour = "#" + "".join(f"{round(v * 255):02x}" for v in image.pixels[:3])
    bpy.data.images.remove(image)
    return colour


def drop_unused_actions():
    """Keep old takes out of the export: where an object lists its clips as NLA
    tracks, actions that no track (and no object) uses are removed in memory."""
    used, listed = set(), False
    for block in (*bpy.data.objects, *bpy.data.shape_keys):
        data = block.animation_data
        if not data:
            continue
        if data.action:
            used.add(data.action.name)
        for track in data.nla_tracks:
            for strip in track.strips:
                if strip.action:
                    listed = True
                    used.add(strip.action.name)
    removed = []
    if listed:
        for action in list(bpy.data.actions):
            if action.name not in used:
                removed.append(action.name)
                bpy.data.actions.remove(action)
    return removed


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_renderable=True,
        export_draco_mesh_compression_enable=True,
        export_image_format="WEBP", export_image_quality=85,
        export_animation_mode="ACTIONS",
        export_cameras=False, export_lights=False)


def main():
    folder = sys.argv[sys.argv.index("--") + 1:][1]
    scene = bpy.context.scene
    result = {"status": "error", "warnings": []}
    try:
        if scene.camera is None:
            raise RuntimeError("the file has no scene camera; add one and save")
        if not meshes(scene):
            raise RuntimeError("the scene has no mesh that renders")
        view = scene.view_settings.view_transform
        result.update(framing(scene))
        result["tone"] = "agx" if view == "AgX" else "neutral"
        result["width"], result["height"] = render(
            scene, os.path.join(folder, "poster.jpg"))
        result["background"] = corner_colour(os.path.join(folder, "poster.jpg"))
        removed = drop_unused_actions()
        if removed:
            result["warnings"].append(
                "clips not in any NLA track were left out: " + ", ".join(removed))
        export(os.path.join(folder, "model.glb"))
        names = sorted(a.name for a in bpy.data.actions)
        result["clip"] = next(
            (n for wanted in IDLE_NAMES for n in names
             if n.lower().endswith(wanted)), names[0] if names else None)
        result["status"] = "ok"
    except Exception as exc:  # recorded for the host, never skipped
        result["error"] = f"{type(exc).__name__}: {exc}"
    with open(os.path.join(folder, "result.json"), "w", encoding="utf-8") as out:
        json.dump(result, out)


main()
