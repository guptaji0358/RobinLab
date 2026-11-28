# SPDX-License-Identifier: GPL-3.0-or-later
"""Render one still of the scene that is open, with the settings of its spec.

Runs inside Blender, after ``scene.build``. Contract: scripts/docs/ENGINE3D.md,
"Rendering". Every render follows a fresh build and persistent data stays off,
so nothing from an earlier job can reach the image.
"""

import bpy

from engine3d.blender.scene import BuildError

_ENGINES = {"eevee": "BLENDER_EEVEE", "cycles": "CYCLES"}


class RenderError(RuntimeError):
    pass


def configure(settings):
    """Apply the normalised ``render`` object of a spec to the open scene."""
    scene = bpy.context.scene
    engine = settings["engine"]
    render = scene.render
    render.engine = _ENGINES[engine]
    render.resolution_x = settings["width"]
    render.resolution_y = settings["height"]
    render.resolution_percentage = 100
    render.use_border = False
    render.use_persistent_data = False
    render.use_file_extension = False  # write exactly the path that was asked for
    image = render.image_settings
    image.file_format = "PNG"
    image.color_mode = "RGB"
    image.color_depth = "8"
    if engine == "cycles":
        cycles = scene.cycles
        cycles.device = "CPU"
        cycles.samples = settings["samples"]
        cycles.seed = settings["seed"]
        cycles.use_animated_seed = False
        cycles.use_denoising = settings["denoise"]
        if settings["denoise"]:
            cycles.denoiser = "OPENIMAGEDENOISE"
    else:
        scene.eevee.taa_render_samples = settings["samples"]


def describe():
    """Read the render settings back from Blender."""
    scene = bpy.context.scene
    result = {
        "engine": scene.render.engine,
        "resolution": [scene.render.resolution_x, scene.render.resolution_y],
        "view_transform": scene.view_settings.view_transform,
    }
    if scene.render.engine == "CYCLES":
        result.update(device=scene.cycles.device, samples=scene.cycles.samples,
                      seed=scene.cycles.seed,
                      denoise=scene.cycles.use_denoising,
                      adaptive_sampling=scene.cycles.use_adaptive_sampling)
    else:
        result["samples"] = scene.eevee.taa_render_samples
    return result


def still(path):
    """Render the open scene to the PNG file ``path``."""
    if bpy.context.scene.camera is None:
        raise BuildError("the scene has no camera")
    bpy.context.scene.render.filepath = path
    try:
        finished = bpy.ops.render.render(write_still=True)
    except RuntimeError as exc:
        raise RenderError(f"render failed: {exc}") from None
    if "FINISHED" not in finished:
        raise RenderError(f"render did not finish: {sorted(finished)}")
