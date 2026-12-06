"""Tests for engine3d.core.spec and the validate command (ENGINE3D.md)."""

import copy
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, SCRIPTS)

from engine3d.core import spec as S  # noqa: E402

CLI = os.path.join(SCRIPTS, "engine3d", "cli.py")
EXAMPLES = os.path.join(SCRIPTS, "engine3d", "examples")
DROP = object()  # "remove this key"


def base():
    return {
        "schema_version": 1, "name": "scene",
        "materials": [{"id": "mat"}],
        "objects": [{"id": "a", "primitive": "cube"},
                    {"id": "e", "primitive": "empty"}],
        "lights": [{"id": "pt", "type": "point", "energy": 1},
                   {"id": "sp", "type": "spot", "energy": 1},
                   {"id": "ar", "type": "area", "energy": 1}],
        "camera": {"location": [0, 0, 0], "rotation": [0, 0, 0]},
        "render": {"engine": "cycles", "width": 64, "height": 64, "samples": 1},
    }


def changed(keys, value):
    """base() with the value at the key tuple replaced, added or dropped."""
    doc = base()
    node = doc
    for key in keys[:-1]:
        node = node[key]
    if value is DROP:
        del node[keys[-1]]
    else:
        node[keys[-1]] = value
    return doc


def path_of(keys):
    return "$" + "".join(f"[{k}]" if isinstance(k, int) else f".{k}" for k in keys)


def check(doc):
    return S.validate_text(json.dumps(doc))


def paths(result):
    return [e.path for e in result.errors]


O, M, L = ("objects", 0), ("materials", 0), ("lights", 0)
SPOT, AREA, C, R = ("lights", 1), ("lights", 2), ("camera",), ("render",)
MOD = O + ("modifiers",)

# (key tuple, accepted values, rejected values)
FIELDS = [
    (("schema_version",), [1], [0, 2, 1.0, "1", True, None]),
    (("name",), ["a", "a-_9", "a" * 64],
     ["", "A", "9a", "_a", "-a", "a b", "a\n", "a" * 65, "é", 1, None]),
    (("materials",), [[], [{"id": f"m{i}"} for i in range(256)]],
     [{}, None, "x"]),
    (("objects",), [[{"id": f"o{i}", "primitive": "cube"} for i in range(1000)]],
     [{}, None]),
    (("lights",), [[], [{"id": f"l{i}", "type": "sun", "energy": 0}
                        for i in range(64)]], [{}, None]),
    (M + ("base_color",), [[0, 0, 0], [1, 1, 1]],
     [[0, 0], [0, 0, 0, 0], [0, 0, True], "red", None]),
    (M + ("metallic",), [0, 1, 0.5], [True, "0", None]),
    (M + ("roughness",), [0, 1], [-0.001, 1.001, False]),
    (O + ("primitive",), list(S.PRIMITIVES), ["sphere", "Cube", 1, [], {}, None]),
    (O + ("size",), [1e-9, 1000], [0, -1, 1000.001, True, "2", None]),
    (O + ("location",), [[1e300, -1e300, 0]], [[0, 0], [0, 0, "0"], 0, None]),
    (O + ("rotation",), [[7, -7, 0.5]], [[0, 0, False], {}]),
    (O + ("scale",), [[-1, 2, 1e-9]], [[1, 1], None]),
    (O + ("smooth",), [True, False], [0, 1, "true", None]),
    (O + ("material",), ["mat"], ["nope", "a", "BAD", 1, None]),
    (O + ("parent",), ["e"], ["a", "nope", "pt", "mat", 1, None]),
    (MOD, [[], [{"type": "bevel", "width": 1}] * 16],
     [[{"type": "bevel", "width": 1}] * 17, {}, None]),
    (L + ("type",), ["point", "sun"], ["lamp", 1, [], None]),
    (L + ("energy",), [0, 1000000], [-1, 1000000.5, True, None]),
    (L + ("color",), [[0, 0.5, 1]], [[0, 0], [2, 0, 0]]),
    (L + ("location",), [[1, 2, 3]], [[1, 2]]),
    (L + ("rotation",), [[1, 2, 3]], [[1, 2]]),
    (L + ("size",), [], [1]),
    (L + ("spot_angle",), [], [1]),
    (AREA + ("size",), [0.001, 1000], [0, 1001, True]),
    (SPOT + ("spot_angle",), [0.001, math.pi], [0, math.pi + 1e-9, -1]),
    (C + ("location",), [[0, 0, 1]], [[0, 0], None]),
    (C + ("rotation",), [[0, 0, 1]], [[0, 0], None]),
    (C + ("lens_mm",), [1, 1000], [0.999, 1000.1, True, None]),
    (R + ("engine",), ["cycles"], ["workbench", "EEVEE", 1, None]),
    (R + ("width",), [16, 8192], [15, 8193, 64.0, True, "64"]),
    (R + ("height",), [16, 8192], [15, 8193, 64.5]),
    (R + ("samples",), [1, 4096], [0, 4097, 1.0]),
    (R + ("seed",), [0, 2147483647], [-1, 2147483648, 0.0, True]),
    (R + ("denoise",), [True, False], [0, "no", None]),
]

REQUIRED = [
    ("schema_version",), ("name",), ("objects",), ("camera",), ("render",),
    M + ("id",), O + ("id",), O + ("primitive",), L + ("id",), L + ("type",),
    L + ("energy",), C + ("location",), C + ("rotation",), R + ("engine",),
    R + ("width",), R + ("height",), R + ("samples",),
]


class FieldRules(unittest.TestCase):
    def test_base_is_valid(self):
        result = check(base())
        self.assertTrue(result.valid, result.errors)

    def test_accepted_values(self):
        for keys, good, _ in FIELDS:
            for value in good:
                with self.subTest(path=path_of(keys), value=repr(value)[:60]):
                    result = check(changed(keys, value))
                    self.assertTrue(result.valid, result.errors[:3])

    def test_rejected_values(self):
        for keys, _, bad in FIELDS:
            for value in bad:
                with self.subTest(path=path_of(keys), value=repr(value)[:60]):
                    result = check(changed(keys, value))
                    self.assertFalse(result.valid)
                    self.assertIsNone(result.spec)
                    self.assertIsNone(result.spec_hash)
                    self.assertTrue(any(p.startswith(path_of(keys))
                                        for p in paths(result)), result.errors)

    def test_required_keys(self):
        for keys in REQUIRED:
            with self.subTest(path=path_of(keys)):
                self.assertIn(path_of(keys), paths(check(changed(keys, DROP))))

    def test_unknown_keys_at_every_level(self):
        doc = base()
        doc["objects"][0]["modifiers"] = [{"type": "bevel", "width": 1}]
        for keys in [(), M, O, MOD + (0,), L, C, R]:
            with self.subTest(level=path_of(keys)):
                bad = copy.deepcopy(doc)
                node = bad
                for key in keys:
                    node = node[key]
                node["script"] = "import os"
                self.assertEqual(paths(check(bad)), [path_of(keys + ("script",))])

    def test_non_objects(self):
        for text in ("[]", "1", '"x"', "null", "true"):
            self.assertEqual(paths(S.validate_text(text)), ["$"])
        for keys in [M, O, L, C, R]:
            with self.subTest(path=path_of(keys)):
                self.assertIn(path_of(keys), paths(check(changed(keys, 5))))
        self.assertIn("$.objects[0].modifiers[0]", paths(check(changed(MOD, [5]))))

    def test_array_maximums(self):
        for key, count, item in [
                ("materials", 257, {}), ("objects", 1001, {"primitive": "cube"}),
                ("lights", 65, {"type": "sun", "energy": 0}), ("objects", 0, {})]:
            with self.subTest(key=key, count=count):
                items = [dict(item, id=f"{key[0]}{i}") for i in range(count)]
                self.assertEqual(paths(check(changed((key,), items))), [f"$.{key}"])


class CrossRules(unittest.TestCase):
    def test_modifiers(self):
        good = [{"type": "subdivision", "levels": 0},
                {"type": "subdivision", "levels": 6},
                {"type": "bevel", "width": 100, "segments": 16},
                {"type": "bevel", "width": 0.001, "segments": 1}]
        self.assertTrue(check(changed(MOD, good)).valid)
        cases = [
            ({}, "type"), ({"type": "array"}, "type"), ({"type": 1}, "type"),
            ({"type": "subdivision"}, "levels"),
            ({"type": "subdivision", "levels": 7}, "levels"),
            ({"type": "subdivision", "levels": -1}, "levels"),
            ({"type": "subdivision", "levels": 1.0}, "levels"),
            ({"type": "subdivision", "levels": 1, "width": 1}, "width"),
            ({"type": "bevel"}, "width"),
            ({"type": "bevel", "width": 0}, "width"),
            ({"type": "bevel", "width": 100.1}, "width"),
            ({"type": "bevel", "width": 1, "segments": 0}, "segments"),
            ({"type": "bevel", "width": 1, "segments": 17}, "segments"),
            ({"type": "bevel", "width": 1, "levels": 1}, "levels"),
        ]
        for modifier, key in cases:
            with self.subTest(modifier=modifier):
                self.assertEqual(paths(check(changed(MOD, [modifier]))),
                                 [f"$.objects[0].modifiers[0].{key}"])

    def test_empty_restrictions(self):
        for key, value in [("material", "mat"), ("modifiers", [])]:
            with self.subTest(key=key):
                result = check(changed(("objects", 1, key), value))
                self.assertEqual(paths(result), [f"$.objects[1].{key}"])
        self.assertTrue(check(changed(("objects", 1, "smooth"), True)).valid)

    def test_light_and_render_restrictions(self):
        for keys, value in [(L + ("size",), 1), (SPOT + ("size",), 1),
                            (AREA + ("spot_angle",), 1)]:
            self.assertEqual(paths(check(changed(keys, value))), [path_of(keys)])
        for value in (False, True):
            doc = changed(R + ("engine",), "eevee")
            doc["render"]["denoise"] = value
            self.assertEqual(paths(check(doc)), ["$.render.denoise"])

    def test_unique_ids(self):
        cases = [
            (("materials",), [{"id": "mat"}, {"id": "mat"}], "$.materials[1].id"),
            (("objects", 1, "id"), "a", "$.objects[1].id"),
            (("lights", 1, "id"), "pt", "$.lights[1].id"),
            (("lights", 0, "id"), "a", "$.lights[0].id"),
        ]
        for keys, value, path in cases:
            with self.subTest(path=path):
                self.assertEqual(paths(check(changed(keys, value))), [path])
        # Material ids live in their own namespace.
        self.assertTrue(check(changed(("materials",),
                                      [{"id": "a"}, {"id": "pt"}])).valid)

    def test_parent_cycles(self):
        def chain(parents):
            objects = [{"id": f"o{i}", "primitive": "cube"}
                       for i in range(len(parents))]
            for item, parent in zip(objects, parents):
                if parent:
                    item["parent"] = parent
            return check(changed(("objects",), objects))

        self.assertTrue(chain([None, "o0", "o1"]).valid)
        self.assertTrue(chain(["o1", None]).valid)  # forward reference
        self.assertEqual(paths(chain(["o0"])), ["$.objects[0].parent"])
        self.assertEqual(sorted(paths(chain(["o1", "o0"]))),
                         ["$.objects[0].parent", "$.objects[1].parent"])
        # o0 only leads into the cycle o1 -> o2 -> o3 -> o1.
        self.assertEqual(sorted(paths(chain(["o1", "o2", "o3", "o1"]))),
                         [f"$.objects[{i}].parent" for i in (1, 2, 3)])
        long = chain([f"o{(i + 1) % 1000}" for i in range(1000)])
        self.assertEqual(len(long.errors), 101)  # 100 plus the notice

    def test_all_errors_reported(self):
        doc = base()
        doc["name"] = 5
        doc["objects"][0].update(size=-1, scale=[0, 1, 0], extra=1)
        del doc["camera"]["location"]
        doc["render"]["width"] = 1
        self.assertEqual(sorted(paths(check(doc))), sorted([
            "$.name", "$.objects[0].extra", "$.objects[0].size",
            "$.objects[0].scale[0]", "$.objects[0].scale[2]",
            "$.camera.location", "$.render.width"]))

    def test_zero_scale_forms(self):
        for zero in ("0", "-0.0", "0.0", "1e-999"):
            text = json.dumps(changed(O + ("scale",), [1, 1, 12345])).replace(
                "12345", zero)
            self.assertEqual(paths(S.validate_text(text)),
                             ["$.objects[0].scale[2]"], zero)



class HostileInput(unittest.TestCase):
    def assert_invalid(self, text, path="$", word=""):
        result = S.validate_text(text)
        self.assertFalse(result.valid)
        self.assertIsNone(result.spec_hash)
        self.assertIn(path, paths(result), result.errors[:3])
        self.assertIn(word, " ".join(e.message for e in result.errors[:20]))
        return result

    def with_raw(self, keys, raw):
        return json.dumps(changed(keys, "@@")).replace('"@@"', raw)

    def test_non_finite(self):
        for raw in ("NaN", "Infinity", "-Infinity", "1e999", "-1e999",
                    "1" + "0" * 400, "9" * 5000):
            for keys in (O + ("size",), R + ("width",), O + ("id",), C):
                with self.subTest(raw=raw[:12], path=path_of(keys)):
                    self.assert_invalid(self.with_raw(keys, raw),
                                        path_of(keys), "finite")
        self.assert_invalid('{"zz": [1, {"q": NaN}]}', "$.zz[1].q", "finite")
        self.assert_invalid("NaN", "$", "finite")

    def test_huge_but_finite(self):
        self.assert_invalid(self.with_raw(R + ("seed",), "9" * 300),
                            "$.render.seed")

    def test_duplicate_keys(self):
        text = json.dumps(base())
        self.assert_invalid(text[:-1] + ', "name": "scene"}', "$.name", "duplicate")
        self.assert_invalid('{"x": {"k": 1, "k": 2}}', "$.x.k", "duplicate")
        # Escaped spelling of the same key, and a fault inside the dropped value.
        self.assert_invalid(text[:-1] + ', "n\\u0061me": "scene"}', "$.name")
        self.assert_invalid('{"a": {"b": NaN}, "a": 1}', "$.a.b", "finite")

    def test_syntax(self):
        for text in ("", " ", "{", "{}x", "{'a': 1}", '{"a": 1,}', "// c\n{}",
                     '{"a": "\x01"}', '"' + '\\"' * 200000, "\x00"):
            with self.subTest(text=text[:12]):
                self.assert_invalid(text, "$", "JSON")

    def test_nesting(self):
        for text in ("[" * 500000, '{"a":' * 100000, "[" * 65 + "]" * 65):
            self.assert_invalid(text, "$", "nesting")
        self.assert_invalid("[" * 64 + "]" * 64, "$", "object")
        doc = changed(("name",), "[" * 1000)  # brackets in strings do not count
        self.assertEqual(paths(check(doc)), ["$.name"])

    def test_size_limit(self):
        text = json.dumps(base())
        exact = text + " " * (S.MAX_BYTES - len(text))
        self.assertTrue(S.validate_text(exact).valid)
        self.assert_invalid(exact + " ", "$", "larger")
        self.assert_invalid('"' + "é" * 600000 + '"', "$", "larger")

    def test_encoding_and_types(self):
        self.assert_invalid("﻿" + json.dumps(base()), "$", "byte order mark")
        self.assert_invalid('"\ud800"', "$", "UTF-8")
        for value in (None, 5, b"{}", [], {}):
            self.assert_invalid(value, "$", "string")

    def test_odd_keys_give_printable_paths(self):
        keys = ["", "a b", "\ud800", "é", "x" * 10000]
        result = check(dict(base(), **{k: 1 for k in keys}))
        self.assertEqual(len(result.errors), len(keys))
        for path in paths(result):
            self.assertTrue(path.isascii() and path.isprintable() and len(path) < 500)

    def test_wrong_types_everywhere_never_crash(self):
        junk = [None, True, -1, 0, 1.5, 10 ** 100, "", "a", [], [[]], [None] * 3,
                {}, {"id": []}, [{"id": {}, "parent": [], "material": {}}]]

        def keys_of(node, prefix=()):
            items = node.items() if isinstance(node, dict) else enumerate(node)
            for key, value in items:
                yield prefix + (key,)
                if isinstance(value, (dict, list)):
                    yield from keys_of(value, prefix + (key,))

        for keys in list(keys_of(base())):
            for value in junk:
                result = check(changed(keys, value))
                self.assertFalse(any(e.message.startswith("validator failed")
                                     for e in result.errors), (keys, value))


class NormaliseAndHash(unittest.TestCase):
    def test_defaults(self):
        spec = check(base()).spec
        self.assertEqual(spec["materials"][0], {
            "id": "mat", "base_color": [0.8, 0.8, 0.8], "metallic": 0.0,
            "roughness": 0.5})
        cube = {"id": "a", "primitive": "cube", "size": 2.0,
                "location": [0.0] * 3, "rotation": [0.0] * 3, "scale": [1.0] * 3,
                "smooth": False, "modifiers": []}
        self.assertEqual(spec["objects"][0], cube)
        del cube["modifiers"]
        self.assertEqual(spec["objects"][1], dict(cube, id="e", primitive="empty"))
        point, spot, area = spec["lights"]
        self.assertEqual(point["color"], [1.0] * 3)
        self.assertNotIn("size", point)
        self.assertNotIn("spot_angle", point)
        self.assertEqual((spot["spot_angle"], "size" in spot), (math.pi / 4, False))
        self.assertEqual((area["size"], "spot_angle" in area), (1.0, False))
        self.assertEqual(spec["camera"]["lens_mm"], 50.0)
        self.assertEqual((spec["render"]["seed"], spec["render"]["denoise"]),
                         (0, False))
        eevee = check(changed(R + ("engine",), "eevee")).spec
        self.assertNotIn("denoise", eevee["render"])
        bevel = check(changed(MOD, [{"type": "bevel", "width": 1}])).spec
        self.assertEqual(bevel["objects"][0]["modifiers"][0]["segments"], 1)
        doc = base()
        del doc["materials"], doc["lights"]
        spec = check(doc).spec
        self.assertEqual((spec["materials"], spec["lights"]), ([], []))

    def test_number_types(self):
        spec = check(base()).spec
        self.assertIs(type(spec["schema_version"]), int)
        self.assertIs(type(spec["render"]["width"]), int)
        self.assertIs(type(spec["lights"][0]["energy"]), float)
        self.assertIs(type(spec["camera"]["location"][0]), float)

    def test_known_hash(self):
        """Independent spelling of the contract's serialisation."""
        text = (
            '{"camera":{"lens_mm":50.0,"location":[0.0,0.0,0.0],'
            '"rotation":[0.0,0.0,0.0]},"lights":[],"materials":[],"name":"s",'
            '"objects":[{"id":"e","location":[0.0,0.0,0.0],"primitive":"empty",'
            '"rotation":[0.0,0.0,0.0],"scale":[1.0,1.0,1.0],"size":2.0,'
            '"smooth":false}],"render":{"engine":"eevee","height":16,"samples":1,'
            '"seed":0,"width":16},"schema_version":1}')
        doc = {"schema_version": 1, "name": "s",
               "objects": [{"id": "e", "primitive": "empty"}],
               "camera": {"location": [0, 0, 0], "rotation": [-0.0, 0, 0]},
               "render": {"engine": "eevee", "width": 16, "height": 16,
                          "samples": 1}}
        result = check(doc)
        self.assertEqual(result.spec_hash,
                         hashlib.sha256(text.encode()).hexdigest())

    def test_hash_stability(self):
        reference = check(base()).spec_hash
        self.assertRegex(reference, r"^[0-9a-f]{64}$")
        explicit = check(base()).spec  # every default written out
        self.assertEqual(check(explicit).spec_hash, reference)

        def reordered(node):
            if isinstance(node, dict):
                return {k: reordered(node[k]) for k in reversed(list(node))}
            return [reordered(v) for v in node] if isinstance(node, list) else node

        pretty = json.dumps(reordered(base()), indent=4)
        self.assertEqual(S.validate_text(pretty).spec_hash, reference)
        for zero in ([-0.0, 0, 0], [0.0, 0.0, 0.0]):
            self.assertEqual(
                check(changed(C + ("location",), zero)).spec_hash, reference)
        different = [
            changed(("name",), "other"), changed(C + ("lens_mm",), 51),
            changed(("lights",), base()["lights"][::-1]),
            changed(O + ("parent",), "e"), changed(O + ("material",), "mat")]
        hashes = {check(doc).spec_hash for doc in different}
        self.assertEqual(len(hashes - {reference, None}), len(different))


class FilesAndCli(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = folder.name

    def write(self, data, name="s.json"):
        path = os.path.join(self.folder, name)
        with open(path, "wb") as handle:
            handle.write(data)
        return path

    def run_cli(self, *args):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
        return subprocess.run([sys.executable, CLI, *args], cwd=self.folder,
                              capture_output=True, text=True, env=env, timeout=60)

    def test_validate_file(self):
        good = json.dumps(base()).encode()
        self.assertTrue(S.validate_file(self.write(good)).valid)
        for data, word in [(b"\xef\xbb\xbf" + good, "byte order mark"),
                           (good.decode().encode("utf-16"), "UTF-8"),
                           (b'{"name": "\xff"}', "UTF-8"),
                           (b" " * (S.MAX_BYTES + 1), "larger"), (b"", "JSON")]:
            result = S.validate_file(self.write(data))
            self.assertEqual((result.valid, result.unreadable), (False, False))
            self.assertIn(word, result.errors[0].message)
        for path in (os.path.join(self.folder, "no.json"), self.folder,
                     "a\x00b", "", None, 0, os.devnull):
            with self.subTest(path=path):
                result = S.validate_file(path)
                self.assertEqual((result.valid, result.unreadable), (False, True))

    def test_examples(self):
        for name in ("minimal.scene.json", "showcase.scene.json"):
            result = S.validate_file(os.path.join(EXAMPLES, name))
            self.assertTrue(result.valid, (name, result.errors))

    def test_showcase_uses_every_feature(self):
        with open(os.path.join(EXAMPLES, "showcase.scene.json"),
                  encoding="utf-8") as handle:
            doc = json.load(handle)
        parts = {"objects": doc["objects"], "lights": doc["lights"],
                 "materials": doc["materials"], "camera": [doc["camera"]],
                 "render": [doc["render"]],
                 "modifiers": [m for o in doc["objects"]
                               for m in o.get("modifiers", [])]}
        used = {name: set().union(*items) for name, items in parts.items()}
        self.assertEqual(used, {
            "objects": {"id", "primitive", "size", "location", "rotation",
                        "scale", "parent", "material", "smooth", "modifiers"},
            "lights": {"id", "type", "energy", "color", "location", "rotation",
                       "size", "spot_angle"},
            "materials": {"id", "base_color", "metallic", "roughness"},
            "camera": {"location", "rotation", "lens_mm"},
            "render": {"engine", "width", "height", "samples", "denoise", "seed"},
            "modifiers": {"type", "levels", "width", "segments"}})
        self.assertEqual({o["primitive"] for o in doc["objects"]}, set(S.PRIMITIVES))
        self.assertEqual({x["type"] for x in doc["lights"]}, set(S.LIGHT_TYPES))

    def test_cli_valid(self):
        path = self.write(json.dumps(base()).encode())
        run = self.run_cli("validate", path, "--json")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout), {
            "valid": True, "errors": [],
            "spec_hash": S.validate_file(path).spec_hash})
        self.assertEqual(self.run_cli("validate", "s.json").returncode, 0)

    def test_cli_invalid(self):
        path = self.write('{"é\\ud800": NaN}'.encode(), "न x.json")
        run = self.run_cli("validate", path, "--json")
        self.assertEqual(run.returncode, 1, run.stderr)
        out = json.loads(run.stdout)
        self.assertEqual((out["valid"], out["spec_hash"]), (False, None))
        self.assertEqual(set(out["errors"][0]), {"path", "message"})
        run = self.run_cli("validate", path)
        self.assertEqual((run.returncode, run.stderr), (1, ""))
        self.assertIn("$.name: required key is missing", run.stdout)

    def test_cli_exit_2(self):
        run = self.run_cli("validate", "missing.json", "--json")
        self.assertEqual(run.returncode, 2)
        self.assertFalse(json.loads(run.stdout)["valid"])
        self.write(b"{}")
        for args in [(), ("validate",), ("unknown-command", "s.json"),
                     ("validate", "s.json", "--js"), ("validate", "missing.json"),
                     ("validate", "s.json", "s.json"), ("validate", ".")]:
            with self.subTest(args=args):
                run = self.run_cli(*args)
                self.assertEqual(run.returncode, 2)
                self.assertNotIn("Traceback", run.stderr)


class ErrorCapTest(unittest.TestCase):
    def test_errors_are_capped_with_a_notice(self):
        for count, expected in ((100, 100), (101, 101), (5000, 101)):
            keys = ",".join(f'"k{i}":0' for i in range(count))
            base = '{"schema_version":1,"name":"a","objects":[{"id":"o","primitive":"cube"}],'                    '"camera":{"location":[0,0,0],"rotation":[0,0,0]},'                    '"render":{"engine":"eevee","width":16,"height":16,"samples":1},'
            result = S.validate_text(base + keys + "}")
            self.assertFalse(result.valid)
            self.assertEqual(len(result.errors), expected)
            self.assertEqual("too many errors" in result.errors[-1].message, count > 100)


if __name__ == "__main__":
    unittest.main()
