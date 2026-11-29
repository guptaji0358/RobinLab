"""The render job in a real Blender (ENGINE3D.md, "Rendering")."""

import math
import unittest
import uuid

import test_build
from pixels import read_png, write_png
from test_assets import document

ENGINES = ("eevee", "cycles")


def facing(engine, textures=None, sun=(0, 0, 0), **material):
    """A plane filling the middle of the frame, seen straight from above."""
    spec = document(textures)
    spec["materials"][0].update(material)
    spec["objects"] = [{"id": "card", "primitive": "plane", "size": 2,
                        "material": "mat"}]
    spec["lights"] = [{"id": "sun", "type": "sun", "energy": 1,
                       "rotation": list(sun)}]
    spec["camera"] = {"location": [0, 0, 5], "rotation": [0, 0, 0],
                      "lens_mm": 50}
    spec["render"] = {"engine": engine, "width": 64, "height": 64, "samples": 8}
    return spec


class OutputCase(test_build.BlenderCase):
    """Jobs that write a file inside the worker's output root."""

    def target(self, extension):
        folder = self.client.output_root / "test-outputs" / self.folder.name
        return folder / f"{uuid.uuid4().hex[:8]}{extension}"

    def run_op(self, op, spec, target, **params):
        path = self.folder / "s.json"
        path.write_text(test_build.json.dumps(spec), encoding="utf-8")
        return self.client.submit(op, {"spec_path": str(path),
                                       "output_path": str(target), **params})


class RenderTests(OutputCase):
    def render(self, spec):
        target = self.target(".png")
        result = self.run_op("render", spec, target)
        self.assertEqual(result["status"], "ok", result)
        return result, read_png(target.read_bytes())

    def test_color_background_and_settings(self):
        for engine in ENGINES:
            with self.subTest(engine=engine):
                result, rows = self.render(
                    facing(engine, base_color=[0.8, 0.02, 0.02]))
                red, green, blue = rows[32][32]
                self.assertGreater(red, 100)
                self.assertGreater(red, 2 * max(green, blue))
                self.assertLessEqual(max(rows[1][1]), 2)  # output is dithered
                outputs = result["outputs"]
                self.assertEqual(
                    (outputs["output"]["width"], outputs["output"]["height"]),
                    (64, 64))
                settings = outputs["render"]
                self.assertEqual(settings["samples"], 8)
                self.assertEqual(settings["resolution"], [64, 64])
                self.assertEqual(settings["engine"], {
                    "eevee": "BLENDER_EEVEE", "cycles": "CYCLES"}[engine])
                self.assertEqual(result["warnings"], [])

    def test_cycles_settings_and_denoise(self):
        spec = facing("cycles")
        spec["render"].update(seed=7, denoise=True)
        settings = self.render(spec)[0]["outputs"]["render"]
        self.assertEqual(
            (settings["device"], settings["seed"], settings["denoise"]),
            ("CPU", 7, True))

    def test_no_lights_is_black_with_a_warning(self):
        spec = facing("eevee")
        spec["lights"] = []
        spec["render"]["seed"] = 3
        result, rows = self.render(spec)
        self.assertLessEqual(max(rows[32][32]), 2)
        self.assertEqual(result["warnings"], [
            "the scene has no lights", "EEVEE ignores the render seed"])

    def test_cycles_repeats_and_follows_the_seed(self):
        spec = facing("cycles")
        spec["objects"].append({"id": "ball", "primitive": "uv_sphere",
                                "size": 0.8, "location": [0.2, 0, 0.6]})
        spec["lights"] = [{"id": "soft", "type": "area", "energy": 40,
                           "size": 3, "location": [1, 1, 3]}]
        spec["render"]["samples"] = 2
        first = self.render(spec)[1]
        other = facing("eevee", base_color=[0, 1, 0])
        self.render(other)  # something else in between must leave no trace
        self.assertEqual(self.render(spec)[1], first)
        spec["render"]["seed"] = 99
        self.assertNotEqual(self.render(spec)[1], first)

    def test_texture_orientation(self):
        # Top row red then green; bottom row blue then white.
        top = [(255, 0, 0)] * 8 + [(0, 255, 0)] * 8
        bottom = [(0, 0, 255)] * 8 + [(255, 255, 255)] * 8
        (self.folder / "quad.png").write_bytes(
            write_png([top] * 8 + [bottom] * 8))
        for engine in ENGINES:
            with self.subTest(engine=engine):
                rows = self.render(
                    facing(engine, {"base_color": "quad.png"}))[1]
                red, green = rows[24][24], rows[24][40]
                blue, white = rows[40][24], rows[40][40]
                self.assertGreater(red[0], 2 * max(red[1:]))
                self.assertGreater(green[1], 2 * max(green[0], green[2]))
                self.assertGreater(blue[2], 2 * max(blue[:2]))
                self.assertGreater(min(white), 100)

    def test_normal_map_direction_is_opengl(self):
        # Tangent-space normals tilted towards +X, -X, +Y and -Y.
        for name, colour in (("px", (218, 128, 218)), ("nx", (38, 128, 218)),
                             ("py", (128, 218, 218)), ("ny", (128, 38, 218))):
            (self.folder / f"{name}.png").write_bytes(
                write_png([[colour] * 4] * 4))
        angle = math.radians(60)
        for engine in ENGINES:
            for toward, away, sun in (("px", "nx", (0, angle, 0)),
                                      ("py", "ny", (-angle, 0, 0))):
                with self.subTest(engine=engine, light_from=toward):
                    lit, dark = (
                        sum(self.render(facing(
                            engine, {"normal": f"{name}.png"}, sun=sun,
                            roughness=1.0))[1][32][32])
                        for name in (toward, away))
                    self.assertGreater(lit, dark + 100)

    def test_failed_job_keeps_the_old_file(self):
        target = self.target(".png")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"old")
        result = self.run_op(
            "render", facing("eevee", {"base_color": "none.png"}), target)
        self.assertEqual(result["error"]["type"], "invalid_asset", result)
        self.assertEqual(target.read_bytes(), b"old")
        result = self.run_op("render", facing("eevee"), target)
        self.assertEqual(result["status"], "ok", result)
        self.assertNotEqual(target.read_bytes(), b"old")
        self.assertEqual(list(target.parent.glob(".partial-*")), [])

    def test_bad_output_paths(self):
        texture = self.client.output_root / "test-outputs" / self.folder.name
        outside = self.client.output_root.parent / "outside.png"
        cases = {
            "relative": "a.png",
            "outside": str(outside),
            "extension": str(self.target(".jpg")),
            "stream": str(self.target(".png")) + ":x.png",
            "number": 5,
            "folder": str(texture),
        }
        spec_path = self.folder / "s.json"
        spec_path.write_text(test_build.json.dumps(facing("eevee")),
                             encoding="utf-8")
        for name, value in cases.items():
            for op in ("render", "export"):
                with self.subTest(case=name, op=op):
                    result = self.client.submit(
                        op, {"spec_path": str(spec_path), "output_path": value})
                    self.assertEqual(result["error"]["type"], "bad_request",
                                     result)
        result = self.client.submit("render", {"spec_path": str(spec_path)})
        self.assertEqual(result["error"]["type"], "bad_request", result)
        self.assertFalse(outside.exists())
        self.assertEqual(self.client.restart_count, 0)

    def test_output_cannot_replace_a_texture(self):
        original = write_png([[(1, 2, 3)] * 4] * 4)
        # The spec folder lies inside the worker's root here on purpose.
        folder = self.target("").parent
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "t.png").write_bytes(original)
        path = folder / "s.json"
        path.write_text(test_build.json.dumps(
            facing("eevee", {"base_color": "t.png"})), encoding="utf-8")
        result = self.client.submit("render", {
            "spec_path": str(path), "output_path": str(folder / "t.png")})
        self.assertEqual(result["error"]["type"], "bad_request", result)
        self.assertEqual((folder / "t.png").read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
