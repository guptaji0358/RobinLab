"""Materials, textures, failures and the build command, in a real Blender."""

import base64
import json
import os
import subprocess
import sys
import unittest

import test_build
from test_assets import REPOSITORY, document, png_bytes

CLI = REPOSITORY / "scripts" / "engine3d" / "cli.py"
EXAMPLES = REPOSITORY / "scripts" / "engine3d" / "examples"
# A real 6x4 baseline JPEG.
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4p"
    "LSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09P"
    "T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAEAAYDASIA"
    "AhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQA"
    "AAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3"
    "ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWm"
    "p6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEA"
    "AwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSEx"
    "BhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElK"
    "U1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3"
    "uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCrRRRX"
    "kH0h/9k=")


class BuildMaterialTests(test_build.BlenderCase):
    def write(self, name, data):
        (self.folder / name).write_bytes(data)

    def test_values(self):
        spec = document()
        spec["materials"] = [{"id": "mat", "base_color": [0.1, 0.2, 0.3],
                              "metallic": 0.75, "roughness": 0.2},
                             {"id": "unused"}]
        built = self.build(spec)
        mat, unused = built["materials"]
        self.assertEqual(mat["shader"], "BSDF_PRINCIPLED")
        self.assertClose(mat["base_color"], [0.1, 0.2, 0.3])
        self.assertClose([mat["metallic"], mat["roughness"]], [0.75, 0.2])
        self.assertEqual(mat["textures"], {})
        self.assertClose(unused["base_color"], [0.8, 0.8, 0.8])
        self.assertEqual(built["objects"][0]["materials"], ["mat"])

    def test_every_slot_and_color_spaces(self):
        self.write("a.png", png_bytes(4, 2))
        self.write("b.jpg", JPEG)
        spec = document({"base_color": "a.png", "metallic": "b.jpg",
                         "roughness": "a.png", "normal": "a.png"})
        result = self.submit(spec)
        self.assertEqual(result["status"], "ok", result)
        outputs = result["outputs"]
        textures = outputs["scene"]["materials"][0]["textures"]
        self.assertEqual({slot: t["color_space"] for slot, t in textures.items()},
                         {"base_color": "sRGB", "metallic": "Non-Color",
                          "roughness": "Non-Color", "normal": "Non-Color"})
        self.assertEqual(textures["base_color"]["size"], [4, 2])
        self.assertEqual(textures["metallic"]["size"], [6, 4])
        # a.png as colour, a.png as data, b.jpg as data.
        self.assertEqual(outputs["scene"]["image_count"], 3)
        self.assertEqual(sorted(outputs["textures"]), ["a.png", "b.jpg"])
        self.assertNotIn("path", outputs["textures"]["a.png"])

    def test_builds_do_not_leak_and_repeat_exactly(self):
        self.write("a.png", png_bytes())
        spec = document({"base_color": "a.png"})
        first = self.build(spec)
        self.scene([{"id": "other", "primitive": "monkey"}],
                   lights=[{"id": "extra", "type": "sun", "energy": 1}])
        self.assertEqual(self.build(spec), first)
        plain = self.build(document())
        self.assertEqual((plain["image_count"], plain["lights"]), (0, []))

    def test_changed_texture_changes_its_hash(self):
        hashes = []
        for colour in ((1, 2, 3), (4, 5, 6)):
            self.write("c.png", png_bytes(colour=colour))
            result = self.submit(document({"base_color": "c.png"}))
            hashes.append(result["outputs"]["textures"]["c.png"]["sha256"])
        self.assertNotEqual(*hashes)

    def test_failures_are_recorded_and_worker_survives(self):
        good = png_bytes(64, 64)
        data_start = good.index(b"IDAT") + 4
        # Complete chunk structure, broken pixel data: only Blender can tell.
        data_end = good.index(b"IEND") - 8  # before the CRC and the IEND length
        self.write("garbage.png", good[:data_start]
                   + b"\xff" * (data_end - data_start) + good[data_end:])
        self.write("fake.png", b"not an image")
        self.write("cut.jpg", JPEG[:-12])
        pid = self.client.pid
        for name, kind in (("garbage.png", "BuildError"),
                           ("fake.png", "invalid_asset"),
                           ("cut.jpg", "invalid_asset"),
                           ("missing.png", "invalid_asset")):
            with self.subTest(name=name):
                result = self.submit(document({"base_color": name}))
                self.assertEqual(result["status"], "error", result)
                self.assertEqual(result["error"]["type"], kind, result)
                self.assertEqual(result["outputs"], {})
        invalid = document()
        invalid["objects"] = []
        result = self.submit(invalid)
        self.assertEqual(result["error"]["type"], "invalid_spec", result)
        self.assertIn("$.objects", result["error"]["message"])
        self.build(document())
        self.assertEqual((self.client.pid, self.client.restart_count), (pid, 0))

    def test_bad_parameters(self):
        for op, params, kind in (
                ("build", None, "bad_request"),
                ("build", {"spec_path": "relative.json"}, "bad_request"),
                ("build", {"spec_path": 5}, "bad_request"),
                ("build", {"spec_path": str(self.folder / "none.json")},
                 "invalid_spec"),
                ("build", {"spec_path": "x", "extra": 1}, "bad_request"),
                ("ping", {"spec_path": "x"}, "bad_request"),
                ("build", {"op": "ping"}, "bad_request"),
                ("build", {"result_path": "x"}, "bad_request"),
                ("build", {"spec_path": float("nan")}, "bad_request"),
                ("build", ["spec_path"], "bad_request")):
            with self.subTest(op=op, params=params):
                result = self.client.submit(op, params)
                self.assertEqual(result["status"], "error", result)
                self.assertEqual(result["error"]["type"], kind, result)
        self.assertEqual(self.client.restart_count, 0)


class BuildCommandTests(unittest.TestCase):
    def run_cli(self, *arguments):
        return subprocess.run(
            [sys.executable, str(CLI), *map(str, arguments)], capture_output=True,
            text=True, timeout=300, env=dict(os.environ))

    @unittest.skipUnless(test_build.wc.resolve_blender().is_file(), "no Blender")
    def test_examples_build(self):
        for path in sorted(EXAMPLES.glob("*.scene.json")):
            with self.subTest(example=path.name):
                done = self.run_cli("build", path, "--json")
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
                self.assertEqual(json.loads(done.stdout)["status"], "ok")

    def test_failures_do_not_start_blender(self):
        missing = EXAMPLES / "none.json"
        done = self.run_cli("build", missing)
        self.assertEqual(done.returncode, 2, done.stderr)
        done = self.run_cli("build", missing, "--json")
        self.assertEqual(json.loads(done.stdout)["error"]["type"], "unreadable")
        done = self.run_cli("build", EXAMPLES / "minimal.scene.json",
                            "--timeout", "0")
        self.assertEqual(done.returncode, 2, done.stderr)


if __name__ == "__main__":
    unittest.main()
