# SPDX-License-Identifier: GPL-3.0-or-later
"""Build a Blender scene from a validated spec, and describe what was built.

Runs inside Blender. Contract: scripts/docs/ENGINE3D.md, "Scene building". The
input is the normalised spec from ``engine3d.core.spec`` plus the texture records
from ``engine3d.core.assets``; nothing here trusts unvalidated data. Meshes are
made with ``bmesh``, so no operator depends on a window or on the selection.
"""

import math

import bmesh
import bpy

_SEGMENTS = 32
_RINGS = 16
_ICO_SUBDIVISIONS = 2
_TORUS_MAJOR_SEGMENTS = 48
_TORUS_MINOR_SEGMENTS = 12
_TORUS_TUBE_RATIO = 0.25  # tube radius / ring radius
_MONKEY_NATIVE_SIZE = 2.0
CAMERA_NAME = "Camera"  # spec ids are lower case, so this cannot collide


class BuildError(RuntimeError):
    pass


def reset():
    """Start from an empty file, so nothing leaks from an earlier job."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


# -- geometry ---------------------------------------------------------------

def _torus(bm, size):
    major = size / 2 / (1 + _TORUS_TUBE_RATIO)
    minor = major * _TORUS_TUBE_RATIO
    rows, columns = _TORUS_MAJOR_SEGMENTS, _TORUS_MINOR_SEGMENTS
    vertices = []
    for i in range(rows):
        around = 2 * math.pi * i / rows
        for j in range(columns):
            tube = 2 * math.pi * j / columns
            radius = major + minor * math.cos(tube)
            vertices.append(bm.verts.new((radius * math.cos(around),
                                          radius * math.sin(around),
                                          minor * math.sin(tube))))
    layer = bm.loops.layers.uv.active
    for i in range(rows):
        for j in range(columns):
            corners = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
            face = bm.faces.new(
                [vertices[(a % rows) * columns + b % columns] for a, b in corners])
            # UVs use the unwrapped indices, so the seam does not fold back.
            for loop, (a, b) in zip(face.loops, corners):
                loop[layer].uv = (a / rows, b / columns)


def _in_fixed_order(source):
    """A copy of ``source`` whose faces and edges follow its vertex order.

    Blender 5.3.0 returns the faces and edges of ``create_uvsphere`` in a
    different order, and some edges the other way round, in each process. That
    changes the bytes of a GLB. Its vertex order does not change.
    """
    source.verts.index_update()
    uv = source.loops.layers.uv.active
    faces = sorted(
        (([loop.vert.index for loop in face.loops],
          [loop[uv].uv.copy() for loop in face.loops])
         for face in source.faces), key=lambda item: item[0])
    result = bmesh.new()
    layer = result.loops.layers.uv.new("UVMap")
    vertices = [result.verts.new(vertex.co) for vertex in source.verts]
    for corners, coordinates in faces:
        # Each new face creates its missing edges, so their order is fixed too.
        face = result.faces.new([vertices[index] for index in corners])
        for loop, value in zip(face.loops, coordinates):
            loop[layer].uv = value
    source.free()
    return result


def _mesh(name, primitive, size):
    bm = bmesh.new()
    try:
        bm.loops.layers.uv.new("UVMap")
        half = size / 2
        if primitive == "cube":
            bmesh.ops.create_cube(bm, size=size, calc_uvs=True)
        elif primitive == "plane":
            bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=half,
                                  calc_uvs=True)
        elif primitive == "uv_sphere":
            bmesh.ops.create_uvsphere(bm, u_segments=_SEGMENTS, v_segments=_RINGS,
                                      radius=half, calc_uvs=True)
            bm = _in_fixed_order(bm)
        elif primitive == "ico_sphere":
            bmesh.ops.create_icosphere(bm, subdivisions=_ICO_SUBDIVISIONS,
                                       radius=half, calc_uvs=True)
        elif primitive in ("cylinder", "cone"):
            bmesh.ops.create_cone(
                bm, cap_ends=True, cap_tris=False, segments=_SEGMENTS,
                radius1=half, radius2=half if primitive == "cylinder" else 0.0,
                depth=size, calc_uvs=True)
        elif primitive == "torus":
            _torus(bm, size)
        elif primitive == "monkey":
            bmesh.ops.create_monkey(bm, calc_uvs=True)
            factor = size / _MONKEY_NATIVE_SIZE
            bmesh.ops.scale(bm, vec=(factor, factor, factor), verts=bm.verts[:])
        else:
            raise BuildError(f"unknown primitive: {primitive}")
        bm.normal_update()
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
    finally:
        bm.free()
    return mesh


def _modifier(target, index, spec):
    if spec["type"] == "subdivision":
        modifier = target.modifiers.new(f"{index}-subdivision", "SUBSURF")
        modifier.levels = spec["levels"]
        modifier.render_levels = spec["levels"]
    elif spec["type"] == "bevel":
        modifier = target.modifiers.new(f"{index}-bevel", "BEVEL")
        modifier.width = spec["width"]
        modifier.segments = spec["segments"]
    else:
        raise BuildError(f"unknown modifier: {spec['type']}")


# -- materials --------------------------------------------------------------

def _image(record, relative, is_color, cache):
    """Load one image per (file, colour space) and make sure it decodes.

    ``is_color`` None leaves the colour space Blender chooses (linear for HDR).
    """
    key = (record["path"], is_color)
    if key not in cache:
        try:
            image = bpy.data.images.load(record["path"], check_existing=False)
        except RuntimeError as exc:
            raise BuildError(f"cannot load texture {relative!r}: {exc}") from None
        if is_color is not None:
            image.colorspace_settings.name = "sRGB" if is_color else "Non-Color"
        width, height = image.size  # reading the size makes Blender decode
        if (width, height) != (record["width"], record["height"]) or not image.has_data:
            raise BuildError(f"texture {relative!r} could not be decoded")
        cache[key] = image
    return cache[key]


def _material(spec, textures, cache):
    material = bpy.data.materials.new(spec["id"])
    if material.node_tree is None:
        material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    shader = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    color = (*spec["base_color"], 1.0)
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Metallic"].default_value = spec["metallic"]
    shader.inputs["Roughness"].default_value = spec["roughness"]
    material.diffuse_color = color
    material.metallic = spec["metallic"]
    material.roughness = spec["roughness"]
    inputs = {"base_color": "Base Color", "metallic": "Metallic",
              "roughness": "Roughness", "normal": "Normal"}
    for slot, relative in spec.get("textures", {}).items():
        node = tree.nodes.new("ShaderNodeTexImage")
        node.label = slot
        node.image = _image(textures[relative], relative, slot == "base_color", cache)
        source = node.outputs["Color"]
        if slot == "normal":
            normal = tree.nodes.new("ShaderNodeNormalMap")
            normal.uv_map = "UVMap"
            tree.links.new(source, normal.inputs["Color"])
            source = normal.outputs["Normal"]
        tree.links.new(source, shader.inputs[inputs[slot]])
    return material


# -- world ------------------------------------------------------------------

def _world(scene, spec, textures, cache):
    """Light the scene, and fill its background, with an HDRI."""
    world = bpy.data.worlds.new(scene.name)
    if world.node_tree is None:
        world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    coordinates = tree.nodes.new("ShaderNodeTexCoord")
    mapping = tree.nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value = (0.0, 0.0, spec["rotation"])
    image = tree.nodes.new("ShaderNodeTexEnvironment")
    # None keeps the linear colour space that Blender gives an HDR file.
    image.image = _image(textures[spec["hdri"]], spec["hdri"], None, cache)
    background = tree.nodes.new("ShaderNodeBackground")
    background.inputs["Strength"].default_value = spec["strength"]
    output = tree.nodes.new("ShaderNodeOutputWorld")
    tree.links.new(coordinates.outputs["Generated"], mapping.inputs["Vector"])
    tree.links.new(mapping.outputs["Vector"], image.inputs["Vector"])
    tree.links.new(image.outputs["Color"], background.inputs["Color"])
    tree.links.new(background.outputs["Background"], output.inputs["Surface"])
    scene.world = world


# -- scene ------------------------------------------------------------------

def _place(target, spec):
    target.rotation_mode = "XYZ"
    target.location = spec["location"]
    target.rotation_euler = spec["rotation"]
    if "scale" in spec:
        target.scale = spec["scale"]


def _link(scene, name, data):
    target = bpy.data.objects.new(name, data)
    scene.collection.objects.link(target)
    if target.name != name:
        raise BuildError(f"Blender renamed {name!r} to {target.name!r}")
    return target


def build(spec, textures):
    """Replace the open file with the scene described by ``spec``."""
    reset()
    scene = bpy.context.scene
    scene.name = spec["name"]
    images = {}
    materials = {item["id"]: _material(item, textures, images)
                 for item in spec["materials"]}

    objects = {}
    for item in spec["objects"]:
        if item["primitive"] == "empty":
            target = _link(scene, item["id"], None)
            target.empty_display_size = item["size"] / 2
        else:
            mesh = _mesh(item["id"], item["primitive"], item["size"])
            if "material" in item:
                mesh.materials.append(materials[item["material"]])
            if item["smooth"]:
                mesh.shade_smooth()
            else:
                mesh.shade_flat()
            target = _link(scene, item["id"], mesh)
            for index, modifier in enumerate(item["modifiers"]):
                _modifier(target, index, modifier)
        _place(target, item)
        objects[item["id"]] = target
    # A second pass: a parent may be listed after its child. The parent inverse
    # stays identity, so a child's transform is relative to its parent.
    for item in spec["objects"]:
        if "parent" in item:
            objects[item["id"]].parent = objects[item["parent"]]

    for item in spec["lights"]:
        light = bpy.data.lights.new(item["id"], item["type"].upper())
        light.energy = item["energy"]
        light.color = item["color"]
        if item["type"] == "area":
            light.size = item["size"]
        elif item["type"] == "spot":
            light.spot_size = item["spot_angle"]
        _place(_link(scene, item["id"], light), item)

    camera = bpy.data.cameras.new(CAMERA_NAME)
    camera.lens = spec["camera"]["lens_mm"]
    target = _link(scene, CAMERA_NAME, camera)
    _place(target, spec["camera"])
    scene.camera = target
    if "world" in spec:
        _world(scene, spec["world"], textures, images)

    # Frame shape only; the other render settings belong to rendering (M3).
    scene.render.resolution_x = spec["render"]["width"]
    scene.render.resolution_y = spec["render"]["height"]
    scene.render.resolution_percentage = 100
    bpy.context.view_layer.update()


# -- description ------------------------------------------------------------

def _numbers(values):
    return [round(float(value), 6) for value in values]


def _linked_texture(socket):
    """The image node feeding ``socket`` (through a normal map), if any."""
    if not socket.is_linked:
        return None
    node = socket.links[0].from_node
    if node.type == "NORMAL_MAP":
        return _linked_texture(node.inputs["Color"])
    if node.type != "TEX_IMAGE" or node.image is None:
        return None
    image = node.image
    return {"file": image.filepath, "size": list(image.size),
            "color_space": image.colorspace_settings.name}


def _describe_material(material):
    output = next(n for n in material.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
    shader = output.inputs["Surface"].links[0].from_node
    textures = {}
    for slot, name in (("base_color", "Base Color"), ("metallic", "Metallic"),
                       ("roughness", "Roughness"), ("normal", "Normal")):
        found = _linked_texture(shader.inputs[name])
        if found:
            textures[slot] = found
    return {
        "id": material.name,
        "shader": shader.type,
        "base_color": _numbers(shader.inputs["Base Color"].default_value[:3]),
        "metallic": round(shader.inputs["Metallic"].default_value, 6),
        "roughness": round(shader.inputs["Roughness"].default_value, 6),
        "textures": textures,
    }


def _transform(target):
    return {
        "location": _numbers(target.location),
        "rotation": _numbers(target.rotation_euler),
        "world_location": _numbers(target.matrix_world.translation),
    }


def _describe_object(target, graph):
    result = {
        "id": target.name,
        "type": target.type.lower(),
        "parent": target.parent.name if target.parent else None,
        "scale": _numbers(target.scale),
        **_transform(target),
    }
    if target.type != "MESH":
        return result
    # Counts and size after modifiers, as a render would see the object.
    evaluated = target.evaluated_get(graph)
    mesh = evaluated.to_mesh()
    try:
        axes = list(zip(*(vertex.co for vertex in mesh.vertices))) or [(0.0,)] * 3
        layer = mesh.uv_layers.active
        uvs = [tuple(item.uv) for item in layer.data] if layer else []
        result.update(
            vertices=len(mesh.vertices),
            faces=len(mesh.polygons),
            smooth_faces=sum(1 for face in mesh.polygons if face.use_smooth),
            local_size=_numbers(max(axis) - min(axis) for axis in axes),
            uv_span=_numbers(max(axis) - min(axis) for axis in zip(*uvs)) if uvs else None,
        )
    finally:
        evaluated.to_mesh_clear()
    result["materials"] = [m.name for m in target.data.materials]
    result["modifiers"] = [
        {"type": "subdivision", "levels": m.render_levels} if m.type == "SUBSURF"
        else {"type": "bevel", "width": round(m.width, 6), "segments": m.segments}
        for m in target.modifiers
    ]
    return result


def _describe_world(world):
    nodes = {node.type: node for node in world.node_tree.nodes}
    image = nodes["TEX_ENVIRONMENT"].image
    return {
        "file": image.filepath,
        "size": list(image.size),
        "color_space": image.colorspace_settings.name,
        "strength": round(
            nodes["BACKGROUND"].inputs["Strength"].default_value, 6),
        "rotation": round(nodes["MAPPING"].inputs["Rotation"].default_value[2], 6),
    }


def describe():
    """Read the built scene back from Blender (not from the spec)."""
    scene = bpy.context.scene
    graph = bpy.context.evaluated_depsgraph_get()
    objects, lights = [], []
    for target in sorted(scene.collection.all_objects, key=lambda item: item.name):
        if target.type in ("MESH", "EMPTY"):
            objects.append(_describe_object(target, graph))
        elif target.type == "LIGHT":
            light = target.data
            entry = {"id": target.name, "type": light.type.lower(),
                     "energy": round(light.energy, 6),
                     "color": _numbers(light.color), **_transform(target)}
            if light.type == "AREA":
                entry["size"] = round(light.size, 6)
            elif light.type == "SPOT":
                entry["spot_angle"] = round(light.spot_size, 6)
            lights.append(entry)
    camera = scene.camera
    result = {
        "name": scene.name,
        "objects": objects,
        "materials": [_describe_material(m) for m in
                      sorted(bpy.data.materials, key=lambda item: item.name)],
        "lights": lights,
        "camera": {"id": camera.name, "lens_mm": round(camera.data.lens, 6),
                   **_transform(camera)},
        "resolution": [scene.render.resolution_x, scene.render.resolution_y],
        "image_count": len(bpy.data.images),
        "totals": {
            "objects": len(objects),
            "lights": len(lights),
            "vertices": sum(item.get("vertices", 0) for item in objects),
            "faces": sum(item.get("faces", 0) for item in objects),
        },
    }
    if scene.world is not None:
        result["world"] = _describe_world(scene.world)
    return result
