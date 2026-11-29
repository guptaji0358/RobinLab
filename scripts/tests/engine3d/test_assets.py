"""Texture keys in the spec and engine3d.core.assets (ENGINE3D.md). No Blender."""

import json
import os
import shutil
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest import mock

REPOSITORY = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPOSITORY / "scripts"))

from engine3d.core import assets as A  # noqa: E402
from engine3d.core import spec as S  # noqa: E402

OUTPUT = Path(os.environ.get("ENGINE3D_TEST_OUTPUT")
              or REPOSITORY / "out" / "engine3d" / "tests").resolve()


def wc_import():
    from engine3d.core import worker_client
    return worker_client


def png_bytes(width=4, height=2, colour=(200, 80, 40)):
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))

    rows = (b"\0" + bytes(colour) * width) * height
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def jpeg_header(width, height):
    app = b"\xff\xe0" + struct.pack(">H", 4) + b"ab"
    frame = (b"\xff\xc2" + struct.pack(">HBHHB", 11, 8, height, width, 1)
             + b"\x01\x11\x00")
    return b"\xff\xd8" + app + b"\xff" + frame


def document(textures=None):
    material = {"id": "mat"}
    if textures is not None:
        material["textures"] = textures
    return {
        "schema_version": 1, "name": "scene", "materials": [material],
        "objects": [{"id": "box", "primitive": "cube", "material": "mat"}],
        "camera": {"location": [0, -5, 2], "rotation": [1.2, 0, 0]},
        "render": {"engine": "eevee", "width": 64, "height": 64, "samples": 1},
    }


def validate(textures):
    return S.validate_text(json.dumps(document(textures)))


class TextureSpecTests(unittest.TestCase):
    def test_all_slots_in_fixed_order(self):
        given = {slot: f"maps/{slot}.png" for slot in reversed(S.TEXTURE_SLOTS)}
        result = validate(given)
        self.assertTrue(result.valid, result.errors)
        textures = result.spec["materials"][0]["textures"]
        self.assertEqual(list(textures), list(S.TEXTURE_SLOTS))

    def test_absent_key_stays_absent(self):
        result = validate(None)
        self.assertTrue(result.valid, result.errors)
        self.assertNotIn("textures", result.spec["materials"][0])

    def test_texture_changes_the_hash(self):
        hashes = {validate(t).spec_hash for t in (
            None, {"base_color": "a.png"}, {"base_color": "b.png"},
            {"normal": "a.png"})}
        self.assertEqual(len(hashes), 4)

    def test_good_paths(self):
        for path in ("a.png", "A.PNG", "x.jpeg", "x.jpg", "a/b c/d-e_f.1.png",
                     "console.png", "a" * 251 + ".png"):
            with self.subTest(path=path):
                self.assertTrue(validate({"base_color": path}).valid)

    def test_bad_paths(self):
        for path in ("", "a.exr", "png", "../a.png", "a/../b.png", "./a.png",
                     "/a.png", "C:/a.png", "C:a.png", "a\\b.png", "//host/a.png",
                     "a//b.png", "a/.hidden.png", "dir./a.png", "dir /a.png",
                     " a.png", "a.png:x.png", "a\0.png", "a.png\n", "CON.png",
                     "x/nul.tex.png", "com1.png", "//a.png", "é.png",
                     "a" * 252 + ".png", 5, None, ["a.png"]):
            with self.subTest(path=path):
                result = validate({"roughness": path})
                self.assertFalse(result.valid)
                self.assertEqual(result.errors[0].path,
                                 "$.materials[0].textures.roughness")

    def test_bad_containers(self):
        for value, path in (([], "$.materials[0].textures"),
                            ({}, "$.materials[0].textures"),
                            ({"emission": "a.png"},
                             "$.materials[0].textures.emission")):
            with self.subTest(value=value):
                result = validate(value)
                self.assertFalse(result.valid)
                self.assertIn(path, [e.path for e in result.errors])


class HeaderTests(unittest.TestCase):
    def test_png_and_jpeg(self):
        self.assertEqual(A.image_header(png_bytes(7, 3)), ("png", 7, 3))
        self.assertEqual(A.image_header(jpeg_header(640, 480)), ("jpeg", 640, 480))

    def test_not_images(self):
        good_png, good_jpeg = png_bytes(), jpeg_header(2, 2)
        for data in (b"", b"GIF89a", good_png[:20], b"\xff\xd8", good_jpeg[:12],
                     b"\xff\xd8\xff\xd9", b"\xff\xd8\xff\xda\x00\x02",
                     b"\xff\xd8\xff\xe0\x00\x00", b"\xff\xd8garbage"):
            with self.subTest(data=data[:12]):
                self.assertIsNone(A.image_header(data))

    def test_cut_off_files_are_incomplete(self):
        png = png_bytes()
        self.assertTrue(A.is_complete(png, "png"))
        self.assertTrue(A.is_complete(png + b"trailing", "png"))
        for length in range(len(png)):
            self.assertFalse(A.is_complete(png[:length], "png"), length)
        # An end marker inside a header segment (a thumbnail) does not count.
        header = b"\xff\xd8\xff\xe1\x00\x04\xff\xd9"
        scan = b"\xff\xda\x00\x02\x11\x22"
        self.assertFalse(A.is_complete(header, "jpeg"))
        self.assertFalse(A.is_complete(header + scan, "jpeg"))
        self.assertTrue(A.is_complete(header + scan + b"\xff\xd9", "jpeg"))

    def test_every_truncation_is_safe(self):
        for data in (png_bytes(), jpeg_header(2, 2)):
            for length in range(len(data)):
                A.image_header(data[:length])  # must not raise


class CheckTextureTests(unittest.TestCase):
    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix="assets-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.base = self.root / "scene"
        self.base.mkdir()

    def write(self, name, data):
        path = self.base / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def check(self, textures):
        return A.check_textures(validate(textures).spec, self.base)

    def assertProblem(self, textures, text):
        _, errors = self.check(textures)
        self.assertTrue(any(text in e.message for e in errors), errors)

    def test_record(self):
        data = png_bytes(5, 6)
        self.write("maps/a.png", data)
        records, errors = self.check({"base_color": "maps/a.png",
                                      "normal": "maps/a.png"})
        self.assertEqual(errors, [])
        record = records["maps/a.png"]
        self.assertEqual((record["format"], record["width"], record["height"],
                          record["bytes"]), ("png", 5, 6, len(data)))
        self.assertEqual(len(record["sha256"]), 64)

    def test_no_textures(self):
        self.assertEqual(self.check(None), ({}, []))

    def test_missing_reports_every_use(self):
        _, errors = self.check({"base_color": "no.png", "normal": "no.png"})
        self.assertEqual([e.path for e in errors], [
            "$.materials[0].textures.base_color", "$.materials[0].textures.normal"])
        self.assertIn("not found", errors[0].message)

    def test_bad_files(self):
        self.write("text.png", b"hello")
        self.write("jpeg.png", jpeg_header(2, 2))
        self.write("png.jpg", png_bytes())
        self.write("zero.jpg", jpeg_header(0, 2))
        self.write("wide.jpg", jpeg_header(A.MAX_SIDE + 1, 2))
        (self.base / "folder.png").mkdir()
        for name, text in (("text.png", "not a readable"), ("jpeg.png", "JPEG"),
                           ("png.jpg", "PNG"), ("zero.jpg", "each side"),
                           ("wide.jpg", "each side"),
                           ("folder.png", "not a regular file")):
            with self.subTest(name=name):
                self.assertProblem({"base_color": name}, text)

    def test_limits(self):
        self.write("a.png", png_bytes())
        self.write("b.png", png_bytes(colour=(1, 2, 3)))
        both = {"base_color": "a.png", "normal": "b.png"}
        size = (self.base / "a.png").stat().st_size
        with mock.patch.object(A, "MAX_TEXTURE_BYTES", size - 1):
            self.assertProblem(both, "larger than")
        with mock.patch.object(A, "MAX_TOTAL_BYTES", size + 1):
            self.assertProblem(both, "bytes")
        with mock.patch.object(A, "MAX_TOTAL_PIXELS", 15):
            self.assertProblem(both, "pixels")
        with mock.patch.object(A, "MAX_TOTAL_PIXELS", 8):
            # One file used twice is counted once.
            self.assertEqual(
                self.check({"base_color": "a.png", "normal": "a.png"})[1], [])

    @unittest.skipUnless(os.name == "nt", "directory junctions are Windows only")
    def test_junction_cannot_leave_the_folder(self):
        import _winapi

        outside = self.root / "outside"
        outside.mkdir()
        (outside / "a.png").write_bytes(png_bytes())
        link = self.base / "link"
        _winapi.CreateJunction(str(outside), str(link))
        self.addCleanup(os.rmdir, link)  # runs before the tree is removed
        self.assertProblem({"base_color": "link/a.png"}, "outside the spec folder")


if __name__ == "__main__":
    unittest.main()
