"""The export job in a real Blender (ENGINE3D.md, "GLB export")."""

import math
import unittest

from pixels import read_png, write_png
from test_assets import document
from test_render import OutputCase

from engine3d.core import glb
from engine3d.core.spec import validate_file


class ExportTests(OutputCase):
    def export(self, spec, **params):
        target = self.target(".glb")
        result = self.run_op("export", spec, target, **params)
        self.assertEqual(result["status"], "ok", result)
        data = target.read_bytes()
        document_, binary = glb.split(data)
        normalised = validate_file(self.folder / "s.json").spec
        errors, _ = glb.check(data, normalised, params.get("draco", True))
        self.assertEqual(errors, [])
        return result, document_, binary

    def named(self, items):
        return {item["name"]: item for item in items}

    def image(self, model, binary, info):
        source = model["textures"][info["index"]]["source"]
        view = model["bufferViews"][model["images"][source]["bufferView"]]
        start = view.get("byteOffset", 0)
        return read_png(binary[start:start + view["byteLength"]])

    def test_hierarchy_axes_lights_and_default_material(self):
        spec = document()
        spec["objects"] = [
            {"id": "rig", "primitive": "empty", "location": [1, 2, 3]},
            {"id": "child", "primitive": "cube", "parent": "rig",
             "location": [0, 0, 1]},
        ]
        spec["lights"] = [
            {"id": kind, "type": kind, "energy": 1}
            for kind in ("point", "sun", "spot", "area")]
        result, model, _ = self.export(spec)
        nodes = self.named(model["nodes"])
        self.assertEqual(sorted(nodes), ["Camera", "child", "rig"])
        # Z-up in the spec, Y-up in glTF: (x, y, z) becomes (x, z, -y).
        self.assertClose(nodes["rig"]["translation"], [1, 3, -2])
        self.assertClose(nodes["child"]["translation"], [0, 1, 0])
        self.assertNotIn("extensions", model.get("nodes")[0])
        self.assertNotIn(glb.LIGHTS, model.get("extensionsUsed", []))
        self.assertEqual([m["name"] for m in model["materials"]], ["_default"])
        pbr = model["materials"][0]["pbrMetallicRoughness"]
        self.assertClose([pbr["metallicFactor"], pbr["roughnessFactor"]],
                         [0, 0.5])
        self.assertClose(pbr["baseColorFactor"], [0.8, 0.8, 0.8, 1])
        self.assertEqual(result["warnings"], [
            "lights are not exported: point, sun, spot, area",
            "unused materials are not exported: mat"])

    def test_camera_lens(self):
        spec = document()
        spec["camera"]["lens_mm"] = 80
        model = self.export(spec)[1]
        # 36 mm sensor on the longer side of a square frame.
        self.assertAlmostEqual(
            model["cameras"][0]["perspective"]["yfov"],
            2 * math.atan(18 / 80), delta=1e-4)

    def test_draco_default_and_off_with_modifiers(self):
        spec = document()
        spec["objects"][0]["modifiers"] = [
            {"type": "subdivision", "levels": 3}]
        packed = self.export(spec)
        plain = self.export(spec, draco=False)
        self.assertIn(glb.DRACO, packed[1]["extensionsRequired"])
        self.assertNotIn("extensionsRequired", plain[1])
        self.assertTrue(packed[0]["outputs"]["output"]["summary"]["draco"])
        self.assertLess(packed[0]["outputs"]["output"]["bytes"],
                        plain[0]["outputs"]["output"]["bytes"])
        index = plain[1]["meshes"][0]["primitives"][0]["indices"]
        # 6 faces x 4^3 = 384 quads, as 768 triangles.
        self.assertEqual(plain[1]["accessors"][index]["count"], 768 * 3)

    def test_constant_values(self):
        spec = document()
        spec["materials"][0].update(
            base_color=[0.1, 0.2, 0.3], metallic=0.25, roughness=0.75)
        pbr = self.export(spec)[1]["materials"][0]["pbrMetallicRoughness"]
        self.assertClose(pbr["baseColorFactor"], [0.1, 0.2, 0.3, 1])
        self.assertClose([pbr["metallicFactor"], pbr["roughnessFactor"]],
                         [0.25, 0.75])

    def grey(self, name, value, side=4):
        (self.folder / name).write_bytes(
            write_png([[(value,) * 3] * side] * side))

    def packed_values(self, textures, **numbers):
        """Effective (roughness, metallic) range of the exported material."""
        spec = document(textures)
        spec["materials"][0].update(numbers)
        _, model, binary = self.export(spec)
        pbr = model["materials"][0]["pbrMetallicRoughness"]
        rows = self.image(model, binary, pbr["metallicRoughnessTexture"])
        found = []
        for channel, key in ((1, "roughnessFactor"), (2, "metallicFactor")):
            factor = pbr.get(key, 1)
            values = [p[channel] * factor for row in rows for p in row]
            found.append((min(values), max(values)))
        return found

    def assertLevel(self, actual, expected):
        for value in actual:
            self.assertAlmostEqual(value, expected, delta=1.5)

    def test_metallic_and_roughness_are_packed(self):
        self.grey("m.png", 200)
        self.grey("r.png", 60, side=8)  # a different size on purpose
        rough, metal = self.packed_values(
            {"metallic": "m.png", "roughness": "r.png"})
        self.assertLevel(rough, 60)
        self.assertLevel(metal, 200)

    def test_one_map_keeps_the_other_number(self):
        self.grey("m.png", 200)
        rough, metal = self.packed_values({"metallic": "m.png"}, roughness=0.4)
        self.assertLevel(rough, 0.4 * 255)
        self.assertLevel(metal, 200)
        self.grey("r.png", 60)
        rough, metal = self.packed_values({"roughness": "r.png"}, metallic=0.7)
        self.assertLevel(rough, 60)
        self.assertLevel(metal, 0.7 * 255)

    def test_one_file_for_both_slots(self):
        self.grey("both.png", 90)
        rough, metal = self.packed_values(
            {"metallic": "both.png", "roughness": "both.png"})
        self.assertLevel(rough, 90)
        self.assertLevel(metal, 90)

    def test_color_and_normal_textures_keep_their_pixels(self):
        colour = [[(200, 30, 10)] * 4] * 4
        normal = [[(150, 110, 240)] * 4] * 4
        (self.folder / "c.png").write_bytes(write_png(colour))
        (self.folder / "n.png").write_bytes(write_png(normal))
        _, model, binary = self.export(document(
            {"base_color": "c.png", "normal": "n.png"}))
        material = model["materials"][0]
        self.assertEqual(self.image(
            model, binary,
            material["pbrMetallicRoughness"]["baseColorTexture"])[0][0][:3],
            (200, 30, 10))
        self.assertEqual(self.image(
            model, binary, material["normalTexture"])[0][0][:3],
            (150, 110, 240))

    def test_bad_draco_value(self):
        result = self.run_op("export", document(), self.target(".glb"),
                             draco="yes")
        self.assertEqual(result["error"]["type"], "bad_request", result)


if __name__ == "__main__":
    unittest.main()
