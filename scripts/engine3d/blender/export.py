# SPDX-License-Identifier: GPL-3.0-or-later
"""Export the scene that is open to a binary glTF file.

Runs inside Blender, after ``scene.build``. Contract: scripts/docs/ENGINE3D.md,
"GLB export". The result is checked by ``engine3d.core.glb``, not here.
"""

import bpy

# Spec ids start with a letter, so this cannot collide with a material id.
DEFAULT_MATERIAL = "_default"


class ExportError(RuntimeError):
    pass


def _fill_missing_materials():
    """A glTF mesh without a material is white metal; Blender's is grey plastic."""
    bare = [item for item in bpy.context.scene.collection.all_objects
            if item.type == "MESH" and not item.data.materials]
    if not bare:
        return
    material = bpy.data.materials.new(DEFAULT_MATERIAL)
    if material.node_tree is None:
        material.use_nodes = True
    shader = next(n for n in material.node_tree.nodes
                  if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (0.8, 0.8, 0.8, 1.0)
    shader.inputs["Metallic"].default_value = 0.0
    shader.inputs["Roughness"].default_value = 0.5
    for item in bare:
        item.data.materials.append(material)


def glb(path, draco):
    """Write objects, materials and the camera to ``path``; no lights."""
    _fill_missing_materials()
    try:
        finished = bpy.ops.export_scene.gltf(
            filepath=path,
            check_existing=False,
            export_format="GLB",
            export_apply=True,  # modifiers
            export_yup=True,
            export_cameras=True,
            export_lights=False,
            export_animations=False,
            export_extras=False,
            export_image_format="AUTO",
            use_selection=False,
            export_draco_mesh_compression_enable=draco,
        )
    except RuntimeError as exc:
        raise ExportError(f"glTF export failed: {exc}") from None
    if "FINISHED" not in finished:
        raise ExportError(f"glTF export did not finish: {sorted(finished)}")
