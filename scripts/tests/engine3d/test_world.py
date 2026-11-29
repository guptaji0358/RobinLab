"""The ``world`` (HDRI) key: spec, file checks and a real Blender."""

import json
import math
import shutil
import tempfile
import unittest
from pathlib import Path

from pixels import read_png
from test_assets import OUTPUT, A, S, document
from test_render import ENGINES, OutputCase, facing


def hdr_bytes(width=16, height=8, pixel=(128, 128, 128, 129), encoded=True,
              signature=b"#?RADIANCE"):
    """A one-colour Radiance image; ``pixel`` is (r, g, b, exponent)."""
    header = (signature + b"\nFORMAT=32-bit_rle_rgbe\n\n"
              + f"-Y {height} +X {width}\n".encode("ascii"))
    if not encoded:
        return header + bytes(pixel) * width * height
    row = bytes((2, 2, width >> 8, width & 255))
    for value in pixel:
        left = width
        while left:
            run = min(left, 127)
            row += bytes((128 + run, value))
            left -= run
    return header + row * height


def with_world(spec=None, **world):
    spec = spec or document()
    spec["world"] = {"hdri": "sky.hdr", **world}
    return spec


def validate(spec):
    return S.validate_text(json.dumps(spec))


class WorldSpecTests(unittest.TestCase):
    def test_defaults_and_hash(self):
        result = validate(with_world())
        self.assertTrue(result.valid, result.errors)
        self.assertEqual(result.spec["world"], {
            "hdri": "sky.hdr", "strength": 1.0, "rotation": 0.0})
        plain = validate(document())
        self.assertNotIn("world", plain.spec)
        self.assertNotEqual(result.spec_hash, plain.spec_hash)
        self.assertEqual(S.asset_paths(result.spec), ["sky.hdr"])
        self.assertEqual(S.asset_paths(plain.spec), [])

    def test_bad_values(self):
        cases = (
            ({}, "$.world.hdri"),
            ({"hdri": "../sky.hdr"}, "$.world.hdri"),
            ({"hdri": "sky.exr"}, "$.world.hdri"),
            ({"hdri": "C:/sky.hdr"}, "$.world.hdri"),
            ({"hdri": "sky.hdr", "strength": -1}, "$.world.strength"),
            ({"hdri": "sky.hdr", "strength": 1001}, "$.world.strength"),
            ({"hdri": "sky.hdr", "rotation": True}, "$.world.rotation"),
            ({"hdri": "sky.hdr", "color": [1, 1, 1]}, "$.world.color"),
            (None, "$.world"),
        )
        for world, path in cases:
            with self.subTest(world=world):
                spec = document()
                spec["world"] = world
                result = validate(spec)
                self.assertFalse(result.valid)
                self.assertIn(path, [error.path for error in result.errors])

    def test_hdr_is_not_a_texture(self):
        result = validate(document({"base_color": "sky.hdr"}))
        self.assertFalse(result.valid)


class HdrFileTests(unittest.TestCase):
    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(prefix="hdr-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def check(self, data):
        (self.folder / "sky.hdr").write_bytes(data)
        spec = validate(with_world()).spec
        return A.check_textures(spec, self.folder)

    def test_encoded_flat_and_narrow(self):
        for data, size in ((hdr_bytes(), (16, 8)),
                           (hdr_bytes(encoded=False), (16, 8)),
                           (hdr_bytes(300, 2), (300, 2)),
                           (hdr_bytes(4, 2, encoded=False), (4, 2)),
                           (hdr_bytes(signature=b"#?RGBE"), (16, 8))):
            records, errors = self.check(data)
            self.assertEqual(errors, [])
            record = records["sky.hdr"]
            self.assertEqual(
                (record["format"], record["width"], record["height"]),
                ("hdr", *size))

    def test_damaged_files(self):
        good, flat = hdr_bytes(), hdr_bytes(encoded=False)
        cases = {
            "cut run": good[:-1],
            "cut row": good[:-20],
            "cut flat": flat[:-1],
            "signature": b"#?WRONG" + good[10:],
            "format": good.replace(b"rgbe", b"xyze"),
            "orientation": good.replace(b"-Y 8", b"+Y 8"),
            "no pixels": good[:good.index(b"+X 16\n") + 6],
            "zero count": good.replace(b"\x02\x02\x00\x10\x90",
                                       b"\x02\x02\x00\x10\x00", 1),
            "overlong run": good.replace(b"\x90", b"\x91", 1),
            "too wide": hdr_bytes(A.MAX_SIDE + 1, 1),
            "a png": b"\x89PNG\r\n\x1a\n",
        }
        for name, data in cases.items():
            with self.subTest(name):
                records, errors = self.check(data)
                self.assertEqual(records, {})
                self.assertEqual([e.path for e in errors], ["$.world.hdri"])

    def test_missing_file(self):
        spec = validate(with_world()).spec
        _, errors = A.check_textures(spec, self.folder)
        self.assertEqual([e.path for e in errors], ["$.world.hdri"])


class WorldBlenderTests(OutputCase):
    def setUp(self):
        # Radiance 1.0 in red only: (r, g, b) = (128, 0, 0) * 2 ** (129 - 136).
        (self.folder / "sky.hdr").write_bytes(
            hdr_bytes(pixel=(128, 0, 0, 129)))

    def test_build_describes_the_world(self):
        scene = self.build(with_world(strength=2.5, rotation=math.pi / 2))
        world = scene["world"]
        self.assertEqual(world["size"], [16, 8])
        self.assertEqual(world["strength"], 2.5)
        self.assertAlmostEqual(world["rotation"], math.pi / 2, places=5)
        self.assertTrue(world["file"].endswith("sky.hdr"), world)
        self.assertIn("Linear", world["color_space"])
        self.assertNotIn("world", self.build(document()))

    def test_it_lights_the_scene_and_the_background(self):
        for engine in ENGINES:
            with self.subTest(engine=engine):
                spec = with_world(facing(engine, base_color=[1, 1, 1],
                                         roughness=1.0))
                spec["lights"] = []
                target = self.target(".png")
                result = self.run_op("render", spec, target)
                self.assertEqual(result["status"], "ok", result)
                self.assertEqual(result["warnings"], [])
                rows = read_png(target.read_bytes())
                for red, green, blue in (rows[1][1], rows[32][32]):
                    self.assertGreater(red, 100)
                    self.assertGreater(red, 2 * max(green, blue))

    def test_export_leaves_it_out_with_a_warning(self):
        result = self.run_op("export", with_world(), self.target(".glb"))
        self.assertEqual(result["status"], "ok", result)
        self.assertIn("the world (HDRI) is not exported", result["warnings"])
        self.assertIn("sky.hdr", result["outputs"]["textures"])

    def test_world_does_not_leak_into_the_next_job(self):
        self.build(with_world())
        spec = facing("eevee")
        spec["lights"] = []
        target = self.target(".png")
        self.assertEqual(self.run_op("render", spec, target)["status"], "ok")
        self.assertLessEqual(max(read_png(target.read_bytes())[1][1]), 2)


if __name__ == "__main__":
    unittest.main()
