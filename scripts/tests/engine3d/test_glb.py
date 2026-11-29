"""engine3d.core.glb and engine3d.core.deliver. No Blender."""

import copy
import json
import random
import shutil
import struct
import tempfile
import unittest
from pathlib import Path

from test_assets import OUTPUT, png_bytes

from engine3d.core import deliver
from engine3d.core import glb as G


def model():
    """One textured triangle called ``box`` and a camera."""
    image = png_bytes()
    positions = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 1, 0)
    binary = positions + image + b"\0" * (-len(image) % 4)
    attribute = {"componentType": 5126, "count": 3, "bufferView": 0}
    document = {
        "asset": {"version": "2.0"},
        "scenes": [{"nodes": [0, 1]}],
        "nodes": [{"name": "box", "mesh": 0}, {"name": "Camera", "camera": 0}],
        "cameras": [{"type": "perspective"}],
        "meshes": [{"primitives": [{"material": 0, "attributes": {
            "POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}}]}],
        "materials": [{"name": "mat", "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "metallicFactor": 0, "roughnessFactor": 0.5}}],
        "textures": [{"source": 0}],
        "images": [{"bufferView": 1, "mimeType": "image/png"}],
        "accessors": [{**attribute, "type": "VEC3"},
                      {**attribute, "type": "VEC3"},
                      {**attribute, "type": "VEC2"}],
        "bufferViews": [
            {"buffer": 0, "byteLength": 36},
            {"buffer": 0, "byteOffset": 36, "byteLength": len(image)}],
        "buffers": [{"byteLength": len(binary)}],
    }
    return document, binary


SPEC = {
    "materials": [{"id": "mat", "base_color": [0.8, 0.8, 0.8], "metallic": 0.0,
                   "roughness": 0.5, "textures": {"base_color": "a.png"}}],
    "objects": [{"id": "box", "primitive": "cube", "material": "mat"}],
}


def pack(document, binary, text=None):
    text = json.dumps(document).encode() if text is None else text
    text += b" " * (-len(text) % 4)
    chunks = struct.pack("<II", len(text), 0x4E4F534A) + text
    if binary:
        chunks += struct.pack("<II", len(binary), 0x004E4942) + binary
    return b"glTF" + struct.pack("<II", 2, 12 + len(chunks)) + chunks


class CheckTests(unittest.TestCase):
    def errors(self, change=None, spec=SPEC, draco=False):
        document, binary = model()
        if change:
            change(document)
        return G.check(pack(document, binary), spec, draco)[0]

    def test_good_file(self):
        document, binary = model()
        errors, summary = G.check(pack(document, binary), SPEC, False)
        self.assertEqual(errors, [])
        self.assertEqual((summary["meshes"], summary["images"],
                          summary["draco"]), (1, 1, False))

    def test_structure_faults(self):
        pbr = lambda d: d["materials"][0]["pbrMetallicRoughness"]  # noqa: E731
        primitive = lambda d: d["meshes"][0]["primitives"][0]  # noqa: E731
        cases = {
            "version": lambda d: d["asset"].update(version="1.0"),
            "no scene": lambda d: d.pop("scenes"),
            "external buffer": lambda d: d["buffers"][0].update(uri="a.bin"),
            "external image": lambda d: d["images"][0].update(uri="a.png"),
            "long buffer": lambda d: d["buffers"][0].update(byteLength=10 ** 6),
            "long view": lambda d: d["bufferViews"][0].update(byteLength=10 ** 6),
            "long accessor": lambda d: d["accessors"][0].update(count=4),
            "no data": lambda d: d["accessors"][0].pop("bufferView"),
            "bad accessor": lambda d: primitive(d)["attributes"].update(
                POSITION=9),
            "negative index": lambda d: primitive(d).update(material=-1),
            "bad texture": lambda d: pbr(d)["baseColorTexture"].update(index=4),
            "bad source": lambda d: d["textures"][0].update(source=2),
            "wrong mime": lambda d: d["images"][0].update(mimeType="image/jpeg"),
            "cut image": lambda d: d["bufferViews"][1].update(byteLength=40),
            "cycle": lambda d: (d["nodes"][0].update(children=[1]),
                                d["nodes"][1].update(children=[0])),
            "two parents": lambda d: (d["nodes"].append({"children": [1]}),
                                      d["nodes"][0].update(children=[1])),
            "draco not required": lambda d: primitive(d).update(
                extensions={G.DRACO: {"bufferView": 0}}),
            "wrong type": lambda d: d.update(nodes=5),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                self.assertTrue(self.errors(change, spec=None, draco=None))

    def test_fidelity_faults(self):
        pbr = lambda d: d["materials"][0]["pbrMetallicRoughness"]  # noqa: E731
        cases = {
            "lights": lambda d: d.update(extensionsUsed=[G.LIGHTS]),
            "camera": lambda d: d["nodes"][1].pop("camera"),
            "name": lambda d: d["nodes"][0].update(name="other"),
            "mesh": lambda d: d["nodes"][0].pop("mesh"),
            "material": lambda d: d["materials"][0].update(name="x"),
            "factor": lambda d: pbr(d).update(roughnessFactor=0.9),
            "default metallic": lambda d: pbr(d).pop("metallicFactor"),
            "tint": lambda d: pbr(d).update(baseColorFactor=[0.5, 1, 1, 1]),
            "lost texture": lambda d: pbr(d).pop("baseColorTexture"),
            "extra texture": lambda d: d["materials"][0].update(
                normalTexture={"index": 0}),
            "uv": lambda d: d["meshes"][0]["primitives"][0]["attributes"].pop(
                "TEXCOORD_0"),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                self.assertTrue(self.errors(change))

    def test_parent_must_match(self):
        spec = copy.deepcopy(SPEC)
        spec["objects"] = [
            {"id": "rig", "primitive": "empty"},
            {"id": "box", "primitive": "cube", "material": "mat",
             "parent": "rig"}]

        def rig(document):
            document["nodes"].append({"name": "rig", "children": [0]})
            document["scenes"][0]["nodes"] = [1, 2]

        self.assertEqual(self.errors(rig, spec=spec), [])
        self.assertTrue(self.errors(
            lambda d: d["nodes"].append({"name": "rig"}), spec=spec))

    def test_draco_expectation(self):
        self.assertTrue(self.errors(draco=True))

    def test_container_faults(self):
        good = pack(*model())
        for name, data in {
                "empty": b"", "magic": b"GLTF" + good[4:],
                "version": good[:4] + struct.pack("<I", 1) + good[8:],
                "short": good[:-4], "long": good + b"\0\0\0\0",
                "json": pack({}, b"", text=b"{nope"),
                "array": pack({}, b"", text=b"[]"),
                "deep": pack({}, b"", text=b"[" * 100000)}.items():
            with self.subTest(case=name):
                self.assertTrue(G.check(data)[0])
                if name != "deep":
                    self.assertTrue(G.check(data, SPEC, True)[0])
        with self.assertRaises(ValueError):
            G.split(b"nonsense")

    def test_damaged_bytes_never_raise(self):
        good = pack(*model())
        chance = random.Random(1)
        for _ in range(3000):
            data = bytearray(good)
            for _ in range(chance.randint(1, 6)):
                data[chance.randrange(len(data))] = chance.randrange(256)
            G.check(bytes(data), SPEC, False)


class DeliverTests(unittest.TestCase):
    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(prefix="deliver-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def test_default_path(self):
        path = deliver.default_path(
            self.folder, {"name": "demo"}, "a" * 64, ".glb", "-plain")
        self.assertEqual(
            path, self.folder / "exports" / f"demo-{'a' * 12}-plain.glb")

    def test_output_problems(self):
        source = self.folder / "in.png"
        source.write_bytes(b"x")
        blender = self.folder / "blender"
        blender.mkdir()

        def problem(path):
            return deliver.output_problem(path, ".png", [source], blender)

        self.assertIsNone(problem(self.folder / "new" / "a.PNG"))
        for path in (self.folder / "a.jpg", source, blender / "a.png",
                     blender / "deep" / "a.png"):
            with self.subTest(path=path):
                self.assertIsNotNone(problem(path))
        (self.folder / "dir.png").mkdir()
        self.assertIsNotNone(problem(self.folder / "dir.png"))

    def test_copy(self):
        source = self.folder / "a"
        source.write_bytes(b"new")
        target = self.folder / "sub" / "b"
        deliver.copy_atomic(source, target)
        deliver.copy_atomic(source, target)
        self.assertEqual(target.read_bytes(), b"new")
        with self.assertRaises(OSError):
            deliver.copy_atomic(self.folder / "none", target)
        self.assertEqual(target.read_bytes(), b"new")
        self.assertEqual([p.name for p in target.parent.iterdir()], ["b"])


if __name__ == "__main__":
    unittest.main()
