"""The build job in a real Blender (ENGINE3D.md, "Scene building")."""

import json
import math
import shutil
import tempfile
import unittest
from pathlib import Path

from test_assets import OUTPUT, document, png_bytes, wc_import

wc = wc_import()


@unittest.skipUnless(wc.resolve_blender().is_file(),
                     f"Blender not found at {wc.resolve_blender()}")
class BlenderCase(unittest.TestCase):
    """One Blender process per class; each build starts clean. No tests here."""

    @classmethod
    def setUpClass(cls):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        cls.folder = Path(tempfile.mkdtemp(prefix="build-", dir=OUTPUT))
        cls.addClassCleanup(shutil.rmtree, cls.folder, ignore_errors=True)
        cls.client = wc.WorkerClient(OUTPUT / "blender", default_timeout=120)
        cls.addClassCleanup(cls.client.stop)
        cls.client.start()

    def submit(self, spec, name="s.json"):
        path = self.folder / name
        path.write_text(json.dumps(spec), encoding="utf-8")
        return self.client.submit("build", {"spec_path": str(path)})

    def build(self, spec):
        result = self.submit(spec)
        self.assertEqual(result["status"], "ok", result)
        return result["outputs"]["scene"]

    def scene(self, objects, **extra):
        spec = document()
        spec.update(objects=objects, **extra)
        return self.build(spec)

    def assertClose(self, actual, expected, delta=1e-4):
        self.assertEqual(len(actual), len(expected), actual)
        for a, b in zip(actual, expected):
            self.assertAlmostEqual(a, b, delta=delta, msg=f"{actual} != {expected}")

class BuildTests(BlenderCase):
    def test_primitives(self):
        expected = {  # vertices, faces, local size for size 4
            "cube": (8, 6, [4, 4, 4]),
            "plane": (4, 1, [4, 4, 0]),
            "uv_sphere": (482, 512, [4, 4, 4]),
            "ico_sphere": (42, 80, [3.804231, 4, 4]),
            "cylinder": (64, 34, [4, 4, 4]),
            "cone": (33, 33, [4, 4, 4]),
            "torus": (576, 576, [4, 4, 0.8]),
            "monkey": (507, 500, [5.46875, 3.40625, 3.9375]),
        }
        built = self.scene([{"id": name, "primitive": name, "size": 4}
                            for name in expected])
        found = {item["id"]: item for item in built["objects"]}
        for name, (vertices, faces, size) in expected.items():
            with self.subTest(primitive=name):
                item = found[name]
                self.assertEqual((item["type"], item["vertices"], item["faces"]),
                                 ("mesh", vertices, faces))
                self.assertClose(item["local_size"], size)
                self.assertTrue(all(span > 0.4 for span in item["uv_span"]), item)
                self.assertEqual(item["smooth_faces"], 0)
        self.assertEqual(built["totals"]["vertices"],
                         sum(v for v, _, _ in expected.values()))

    def test_modifiers_and_smooth(self):
        built = self.scene([
            {"id": "sub", "primitive": "cube", "smooth": True,
             "modifiers": [{"type": "subdivision", "levels": 2}]},
            {"id": "bev", "primitive": "cube",
             "modifiers": [{"type": "bevel", "width": 0.1, "segments": 1}]},
            {"id": "both", "primitive": "cube",
             "modifiers": [{"type": "bevel", "width": 0.1},
                           {"type": "subdivision", "levels": 1}]},
        ])
        found = {item["id"]: item for item in built["objects"]}
        self.assertEqual((found["sub"]["faces"], found["sub"]["smooth_faces"]),
                         (96, 96))
        self.assertEqual((found["bev"]["vertices"], found["bev"]["faces"]), (24, 26))
        self.assertGreater(found["both"]["faces"], found["bev"]["faces"])
        self.assertEqual(found["both"]["modifiers"], [
            {"type": "bevel", "width": 0.1, "segments": 1},
            {"type": "subdivision", "levels": 1}])

    def test_hierarchy_and_transforms(self):
        built = self.scene([
            # The child is listed first on purpose.
            {"id": "child", "primitive": "cube", "parent": "rig",
             "location": [1, 0, 0]},
            {"id": "rig", "primitive": "empty", "location": [0, 0, 2],
             "rotation": [0, 0, math.pi / 2], "scale": [2, 2, 2]},
        ])
        child, rig = built["objects"]
        self.assertEqual((child["parent"], rig["parent"], rig["type"]),
                         ("rig", None, "empty"))
        self.assertClose(child["location"], [1, 0, 0])
        self.assertClose(child["world_location"], [0, 2, 2])

    def test_lights_and_camera(self):
        built = self.scene(
            [{"id": "camera", "primitive": "cube"}],  # must not clash with it
            lights=[
                {"id": "a-point", "type": "point", "energy": 10,
                 "color": [1, 0.5, 0.25], "location": [1, 2, 3]},
                {"id": "b-sun", "type": "sun", "energy": 2, "rotation": [0.5, 0, 0]},
                {"id": "c-spot", "type": "spot", "energy": 30, "spot_angle": 0.9},
                {"id": "d-area", "type": "area", "energy": 40, "size": 2.5},
            ])
        point, sun, spot, area = built["lights"]
        self.assertEqual([x["type"] for x in built["lights"]],
                         ["point", "sun", "spot", "area"])
        self.assertEqual([x["energy"] for x in built["lights"]], [10, 2, 30, 40])
        self.assertClose(point["color"], [1, 0.5, 0.25])
        self.assertClose(point["location"], [1, 2, 3])
        self.assertClose(sun["rotation"], [0.5, 0, 0])
        self.assertClose([spot["spot_angle"], area["size"]], [0.9, 2.5])
        camera = built["camera"]
        self.assertEqual((camera["id"], camera["lens_mm"]), ("Camera", 50))
        self.assertClose(camera["location"], [0, -5, 2])
        self.assertClose(camera["rotation"], [1.2, 0, 0])
        self.assertEqual(built["resolution"], [64, 64])
        self.assertEqual(built["objects"][0]["id"], "camera")

    def test_long_ids(self):
        name = "a" * 64
        self.assertEqual(self.scene(
            [{"id": name, "primitive": "cube"}])["objects"][0]["id"], name)


if __name__ == "__main__":
    unittest.main()
