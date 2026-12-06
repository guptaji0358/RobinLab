"""The ``publish`` command and the web manifest."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import test_build
from test_assets import OUTPUT, document
from test_build_materials import BuildCommandTests

from engine3d.core import publish as web
from engine3d.core import sync


class PublishTests(unittest.TestCase):
    run_cli = BuildCommandTests.run_cli

    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(prefix="publish-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.dest = self.folder / "web"

    def file(self, name, content):
        path = self.folder / name
        path.write_bytes(content)
        return path

    def put(self, name, model=b"glTF-1", title=None):
        spec = {"name": name, "render": {"width": 64, "height": 32},
                "camera": {"location": [0.0, -5.0, 0.0], "lens_mm": 36.0,
                           "rotation": [1.5707963267948966, 0.0, 0.0]}}
        return web.publish(spec, "a" * 64, self.file("m.glb", model),
                           self.file("p.png", b"png"), self.dest, title)

    def manifest(self):
        return json.loads((self.dest / "manifest.json").read_text("utf-8"))

    def test_orbit_matches_the_camera_direction(self):
        quarter = 1.5707963267948966
        for rotation, expected in (
                ([quarter, 0, 0], [0.0, 90.0]),          # from the front
                ([quarter, 0, quarter], [90.0, 90.0]),   # from the right
                ([quarter, 0, 2 * quarter], [180.0, 90.0]),
                ([quarter / 2, 0, 0], [0.0, 45.0])):     # from front and above
            with self.subTest(rotation=rotation):
                theta, phi = web.orbit(rotation)
                self.assertAlmostEqual(abs(theta), expected[0], places=1)
                self.assertAlmostEqual(phi, expected[1], places=1)
        self.assertAlmostEqual(web.orbit([0, 0, 0])[1], 0.0, places=1)

    def test_framing_follows_the_spec_camera(self):
        camera = {"location": [0.0, -5.0, 2.0], "lens_mm": 18.0,
                  "rotation": [1.5707963267948966, 0.0, 0.0]}
        wide = web.framing(camera, 200, 100)
        # Aim point: level with the camera, above the origin (Y is up).
        for value, expected in zip(wide["target"], (0.0, 2.0, 0.0)):
            self.assertAlmostEqual(value, expected, places=3)
        self.assertAlmostEqual(wide["radius"], 5.0, places=3)
        self.assertAlmostEqual(wide["fov"], 53.13, places=2)   # 2 atan(0.5)
        self.assertAlmostEqual(web.framing(camera, 100, 200)["fov"], 90.0)
        camera["location"] = [0.0, 5.0, 0.0]                   # looks away
        away = web.framing(camera, 100, 100)
        self.assertIsNone(away["target"])
        self.assertIsNone(away["radius"])

    def test_entry_files_and_titles(self):
        entry = self.put("my-chair")
        self.assertEqual(entry["title"], "My chair")
        self.assertEqual((self.dest / entry["model"]).read_bytes(), b"glTF-1")
        self.assertTrue((self.dest / entry["poster"]).is_file())
        self.assertEqual(self.manifest()["models"], [entry])

    def test_publishing_again_replaces_in_place(self):
        first = self.put("one", title="The One")
        self.put("two")
        again = self.put("one", model=b"glTF-2")
        self.assertEqual([m["slug"] for m in self.manifest()["models"]],
                         ["one", "two"])
        self.assertEqual(again["title"], "The One")
        self.assertNotEqual(again["model"], first["model"])
        self.assertFalse((self.dest / first["model"]).exists())
        self.assertTrue((self.dest / again["model"]).is_file())

    def test_over_budget_changes_nothing(self):
        with self.assertRaises(web.PublishError):
            self.put("big", model=bytes(web.BUDGET_BYTES + 1))
        self.assertFalse(self.dest.exists())

    def test_a_damaged_manifest_is_not_overwritten(self):
        self.dest.mkdir()
        (self.dest / "manifest.json").write_text("{", encoding="utf-8")
        with self.assertRaises(web.PublishError):
            self.put("one")
        self.assertEqual((self.dest / "manifest.json").read_text("utf-8"), "{")

    def test_title_needs_one_spec(self):
        done = self.run_cli("publish", "a.json", "b.json", "--title", "x",
                            "--dest", self.dest)
        self.assertEqual(done.returncode, 2, done.stdout + done.stderr)
        self.assertFalse(self.dest.exists())

    def run_sync(self, remote, **options):
        """``sync`` with the bucket and Blender replaced; returns the report."""
        lines = []

        def make(blend, folder, timeout, output_root):
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "model.glb").write_bytes(b"glTF-" + blend.name.encode())
            (folder / "poster.jpg").write_bytes(b"jpg")
            return {"width": 4, "height": 3, "orbit": [0.0, 90.0],
                    "target": None, "radius": None, "fov": 30.0,
                    "tone": "neutral", "background": "#000000", "clip": None,
                    "warnings": []}

        def download(item, target):
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b"blend")

        with mock.patch.object(sync, "list_remote", lambda: remote), \
                mock.patch.object(sync, "download", download), \
                mock.patch.object(sync, "make", make):
            failures = sync.sync(self.dest, report=lines.append,
                                 output_root=self.folder / "work", **options)
        return failures, lines

    def test_sync_follows_the_bucket(self):
        fish = {"path": "3D-Model/Big Fish/Big Fish.blend", "size": 5,
                "hash": "one"}
        self.assertEqual(self.run_sync([fish])[0], 0)
        (entry,) = self.manifest()["models"]
        self.assertEqual((entry["slug"], entry["title"]),
                         ("big-fish", "Big Fish"))
        self.assertTrue(entry["poster"].endswith(".jpg"))
        self.assertEqual(self.run_sync([fish])[1], ["unchanged: big-fish"])
        changed = self.run_sync([{**fish, "hash": "two"}])[1]
        self.assertTrue(any(line.startswith("published") for line in changed))
        self.run_sync([])                              # kept without --prune
        self.assertEqual(len(self.manifest()["models"]), 1)
        self.run_sync([], prune=True)
        self.assertEqual(self.manifest()["models"], [])
        self.assertFalse((self.dest / "big-fish").exists())

    def test_sync_leaves_spec_models_and_clashes_alone(self):
        self.put("big-fish")
        before = self.manifest()
        item = {"path": "3D-Model/a/Big Fish.blend", "size": 5, "hash": "one"}
        failures, _lines = self.run_sync(
            [item, {**item, "path": "3D-Model/b/big_fish.blend"}], prune=True)
        self.assertEqual(failures, 2)
        self.assertEqual(self.manifest(), before)

    def test_slugs(self):
        for path, slug in (("x/Betta splendens.blend", "betta-splendens"),
                           ("x/3 Cubes!.blend", "model-3-cubes"),
                           ("x/\u092e\u091b\u0932\u0940.blend", "model")):
            self.assertEqual(sync.slug_of(path), slug)

    @unittest.skipUnless(test_build.wc.resolve_blender().is_file(), "no Blender")
    def test_command_publishes_a_real_model_and_image(self):
        path = self.file("s.json", json.dumps(document()).encode())
        done = self.run_cli("publish", path, "--dest", self.dest)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        (entry,) = self.manifest()["models"]
        self.assertEqual((self.dest / entry["model"]).read_bytes()[:4], b"glTF")
        self.assertEqual((self.dest / entry["poster"]).read_bytes()[:4],
                         b"\x89PNG")


if __name__ == "__main__":
    unittest.main()
