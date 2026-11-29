"""The ``render`` and ``export`` commands."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path

import test_build
from test_assets import OUTPUT, document, png_bytes
from test_build_materials import EXAMPLES, BuildCommandTests


class OutputCommandTests(unittest.TestCase):
    run_cli = BuildCommandTests.run_cli

    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(prefix="cli-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def spec(self, value):
        path = self.folder / "s.json"
        path.write_text(json.dumps(value), encoding="utf-8")
        return path

    @unittest.skipUnless(test_build.wc.resolve_blender().is_file(), "no Blender")
    def test_render_and_export_to_a_chosen_place(self):
        path = self.spec(document())
        for command, extension, magic in (("render", "png", b"\x89PNG"),
                                          ("export", "glb", b"glTF")):
            with self.subTest(command=command):
                target = self.folder / "out folder" / f"a.{extension}"
                done = self.run_cli(
                    command, path, "--output", target, "--no-cache", "--json")
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
                job = json.loads(done.stdout)
                self.assertEqual(job["outputs"]["output"]["path"], str(target))
                self.assertEqual(target.read_bytes()[:4], magic)
        done = self.run_cli("export", path, "--no-draco", "--no-cache")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("-plain.glb", done.stdout)

    @unittest.skipUnless(test_build.wc.resolve_blender().is_file(), "no Blender")
    def test_timeout_is_a_recorded_failure(self):
        target = self.folder / "a.png"
        done = self.run_cli(
            "render", EXAMPLES / "showcase.scene.json", "--output", target,
            "--timeout", "0.2", "--no-cache", "--json")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertEqual(json.loads(done.stdout)["error"]["type"], "timeout")
        self.assertFalse(target.exists())

    def test_refused_before_blender_starts(self):
        (self.folder / "t.png").write_bytes(png_bytes())
        path = self.spec(document({"base_color": "t.png"}))
        for arguments in (
                ("render", path, "--output", self.folder / "t.png"),
                ("render", path, "--output", self.folder / "a.jpg"),
                ("export", path, "--output", path),
                ("render", self.folder / "none.json"),
                ("render", path, "--no-draco"),
                ("export", path, "--timeout", "0")):
            with self.subTest(arguments=arguments[0:1] + arguments[2:]):
                done = self.run_cli(*arguments)
                self.assertEqual(done.returncode, 2, done.stdout + done.stderr)
        self.assertEqual((self.folder / "t.png").read_bytes(), png_bytes())
        invalid = document()
        invalid["objects"] = []
        done = self.run_cli("export", self.spec(invalid), "--json")
        self.assertEqual(done.returncode, 1, done.stderr)
        self.assertEqual(
            json.loads(done.stdout)["error"]["type"], "invalid_spec")


if __name__ == "__main__":
    unittest.main()
