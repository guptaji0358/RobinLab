"""The output cache, several specs in one command and the benchmark summary."""

import hashlib
import json
import shutil
import tempfile
import unittest
import uuid
from pathlib import Path

import test_build
from pixels import write_png
from test_assets import OUTPUT, document
from test_build_materials import BuildCommandTests
from test_render import ENGINES, facing

from engine3d.core import bench, cache


class Folder(unittest.TestCase):
    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.folder = Path(tempfile.mkdtemp(prefix="cache-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)


class KeyTests(Folder):
    def test_every_input_changes_the_key(self):
        base = ["render", "a" * 64, {"t.png": "b" * 64}, {}, {"engine": "c"}]
        keys = {cache.key(*base)}
        for index, other in enumerate((
                "export", "d" * 64, {"t.png": "e" * 64}, {"draco": False},
                {"engine": "f"})):
            changed = list(base)
            changed[index] = other
            keys.add(cache.key(*changed))
        self.assertEqual(len(keys), 6)
        self.assertEqual(cache.key(*base), cache.key(*base))

    def test_fingerprint_follows_source_and_blender(self):
        engine = self.folder / "engine"
        (engine / "core").mkdir(parents=True)
        (engine / "blender").mkdir()
        (engine / "core" / "a.py").write_text("1", encoding="utf-8")
        blender = self.folder / "blender.exe"
        blender.write_bytes(b"one")
        first = cache.fingerprint(blender, engine)
        self.assertEqual(cache.fingerprint(blender, engine), first)
        (engine / "blender" / "b.py").write_text("2", encoding="utf-8")
        second = cache.fingerprint(blender, engine)
        self.assertNotEqual(second["engine"], first["engine"])
        blender.write_bytes(b"newer")
        self.assertNotEqual(
            cache.fingerprint(blender, engine)["blender"], second["blender"])
        with self.assertRaises(OSError):
            cache.fingerprint(self.folder / "none.exe", engine)


class StoreTests(Folder):
    def job(self, data=b"pixels"):
        made = self.folder / "made.png"
        made.write_bytes(data)
        return {"job_id": "j", "op": "render", "status": "ok", "error": None,
                "timings_s": {"total": 3.0}, "peak_memory_mb": 5.0,
                "warnings": ["worker restarted (previous exit code 1)", "kept"],
                "outputs": {"seconds": {"render": 2.0}, "output": {
                    "path": str(made),
                    "sha256": hashlib.sha256(data).hexdigest()}}}

    def test_store_and_fetch(self):
        store = cache.Cache(self.folder)
        target = self.folder / "deep" / "out.png"
        self.assertEqual(store.fetch("ab" * 32, ".png", target), (None, None))
        job = self.job()
        store.store("ab" * 32, ".png", job)
        self.assertEqual(job["outputs"]["seconds"], {"render": 2.0})
        found, reason = store.fetch("ab" * 32, ".png", target)
        self.assertIsNone(reason)
        self.assertEqual(target.read_bytes(), b"pixels")
        self.assertEqual(found["warnings"], ["kept"])
        self.assertEqual(found["outputs"]["output"]["path"], str(target))
        self.assertEqual(found["outputs"]["seconds"], {})
        self.assertEqual(found["outputs"]["made_in_s"], {"render": 2.0})

    def test_damaged_entries_are_ignored_with_a_reason(self):
        store = cache.Cache(self.folder)
        entry = "cd" * 32
        record = store.folder / entry[:2] / f"{entry}.json"
        output = record.with_suffix(".png")
        target = self.folder / "out.png"
        for name, damage in (
                ("changed output", lambda: output.write_bytes(b"other")),
                ("no output", output.unlink),
                ("not JSON", lambda: record.write_text("{", encoding="utf-8")),
                ("wrong shape",
                 lambda: record.write_text("[]", encoding="utf-8"))):
            with self.subTest(name):
                store.store(entry, ".png", self.job())
                damage()
                found, reason = store.fetch(entry, ".png", target)
                self.assertIsNone(found)
                self.assertIn("damaged", reason)
                self.assertFalse(target.exists())

    def test_an_output_that_changed_is_not_stored(self):
        store = cache.Cache(self.folder)
        job = self.job()
        Path(job["outputs"]["output"]["path"]).write_bytes(b"later")
        with self.assertRaises(OSError):
            store.store("ef" * 32, ".png", job)
        self.assertEqual(
            store.fetch("ef" * 32, ".png", self.folder / "o.png"), (None, None))


class SummaryTests(unittest.TestCase):
    def sample(self, number, wall, code=0, warmup=False):
        return {"scene": "a", "operation": "render", "round": number,
                "wall_s": wall, "exit_code": code, "warmup": warmup,
                "load": {"cpu_busy_percent": None}, "content": {"a": "x"},
                "jobs": [{"peak_memory_mb": 10, "seconds": {"render": wall}}]}

    def test_warmup_and_failures_stay_out_of_the_median(self):
        samples = [self.sample(0, 100, warmup=True), self.sample(1, 2),
                   self.sample(2, 4), self.sample(3, 9),
                   self.sample(4, 50, code=1)]
        entry = bench.summarise(samples)["a render"]
        self.assertEqual((entry["runs"], entry["failed"], entry["median_s"]),
                         (3, 1, 4))
        self.assertEqual((entry["min_s"], entry["max_s"]), (2, 9))
        self.assertEqual(entry["different_outputs"], 1)

    def test_a_case_without_a_good_run_is_still_listed(self):
        summary = bench.summarise([self.sample(1, 1, code=1)])
        self.assertEqual(summary["a render"], {"runs": 0, "failed": 1})
        self.assertIn("a render", bench.table({"summary": summary}))


class BenchmarkSceneTests(Folder):
    def test_committed_files_match_the_script_and_are_valid(self):
        import sys
        from engine3d.core.assets import check_textures
        from engine3d.core.spec import validate_file

        sys.path.insert(0, str(bench.BENCHMARKS))
        self.addCleanup(sys.path.remove, str(bench.BENCHMARKS))
        import make_scenes

        for relative, data in make_scenes.files().items():
            with self.subTest(relative):
                committed = (bench.BENCHMARKS / relative).read_bytes()
                if relative.endswith(".json"):  # Git may change line endings
                    self.assertEqual(json.loads(committed), json.loads(data))
                elif relative.endswith(".png"):  # zlib versions may differ
                    self.assertEqual(committed[:33], data[:33])
                else:
                    self.assertEqual(committed, data)
        specs = bench.default_specs()
        self.assertEqual(len(specs), 5)
        for path in specs:
            with self.subTest(path.name):
                result = validate_file(path)
                self.assertTrue(result.valid, result.errors)
                self.assertEqual(
                    check_textures(result.spec, path.parent)[1], [])


@unittest.skipUnless(test_build.wc.resolve_blender().is_file(), "no Blender")
class CommandTests(Folder):
    run_cli = BuildCommandTests.run_cli

    def spec(self, file, value):
        value["name"] = f"t-{uuid.uuid4().hex[:12]}"  # never cached before
        path = self.folder / file
        path.write_text(json.dumps(value), encoding="utf-8")
        return path

    def jobs(self, *arguments, code=0):
        done = self.run_cli(*arguments, "--json")
        self.assertEqual(done.returncode, code, done.stdout + done.stderr)
        return [json.loads(line) for line in done.stdout.splitlines()]

    def test_miss_hit_and_change(self):
        texture = self.folder / "t.png"
        texture.write_bytes(write_png([[(200, 0, 0)] * 4] * 4))
        path = self.spec("s.json", facing("eevee", {"base_color": "t.png"}))
        target = self.folder / "a.png"
        first, = self.jobs("render", path, "--output", target)
        self.assertEqual(first["cache"], "miss", first)
        rendered = target.read_bytes()
        target.unlink()
        second, = self.jobs("render", path, "--output", target)
        self.assertEqual(second["cache"], "hit", second)
        self.assertEqual(target.read_bytes(), rendered)
        self.assertEqual(second["peak_memory_mb"], 0.0)
        texture.write_bytes(write_png([[(0, 200, 0)] * 4] * 4))
        third, = self.jobs("render", path, "--output", target)
        self.assertEqual(third["cache"], "miss", third)
        self.assertNotEqual(bench.content_hash(target), None)
        self.assertNotEqual(target.read_bytes(), rendered)
        off, = self.jobs("render", path, "--no-cache")
        self.assertEqual(off["cache"], "off", off)

    def test_draco_is_part_of_the_key(self):
        path = self.spec("s.json", document())
        results = [self.jobs("export", path, *extra)[0]["cache"]
                   for extra in ((), ("--no-draco",), (), ("--no-draco",))]
        self.assertEqual(results, ["miss", "miss", "hit", "hit"])

    def test_failure_is_not_cached(self):
        path = self.spec("s.json", facing("eevee"))
        for _ in range(2):
            job, = self.jobs("render", path, "--timeout", "0.01", code=1)
            self.assertEqual((job["cache"], job["error"]["type"]),
                             ("miss", "timeout"))

    def test_several_specs_continue_after_a_failure(self):
        good = self.spec("a.json", facing("eevee"))
        broken = self.folder / "b.json"
        broken.write_text("{", encoding="utf-8")
        other = self.spec("c.json", facing("cycles"))
        jobs = self.jobs("render", good, broken, other, "--no-cache", code=1)
        self.assertEqual([job["status"] for job in jobs],
                         ["ok", "error", "ok"])
        self.assertEqual([job["spec"] for job in jobs],
                         [str(good), str(broken), str(other)])
        done = self.run_cli("render", good, other, "--output",
                            self.folder / "x.png")
        self.assertEqual(done.returncode, 2, done.stdout + done.stderr)
        self.assertFalse((self.folder / "x.png").exists())

    def test_sphere_exports_repeat_in_new_processes(self):
        value = document()
        value["objects"] = [
            {"id": "plain", "primitive": "uv_sphere", "material": "mat"},
            {"id": "fine", "primitive": "uv_sphere", "location": [3, 0, 0],
             "smooth": True,
             "modifiers": [{"type": "subdivision", "levels": 2}]}]
        path = self.spec("s.json", value)
        for extra in ((), ("--no-draco",)):
            with self.subTest(extra=extra):
                outputs = {
                    self.jobs("export", path, "--no-cache", *extra)[0]
                    ["outputs"]["output"]["sha256"] for _ in range(4)}
                self.assertEqual(len(outputs), 1)

    def test_shared_worker_gives_the_same_output_as_a_fresh_one(self):
        specs = []
        for engine in ENGINES:
            value = facing(engine, base_color=[0.7, 0.3, 0.1])
            value["objects"].append({"id": "ball", "primitive": "uv_sphere",
                                     "size": 0.8, "location": [0.2, 0, 0.6]})
            specs.append(self.spec(f"{engine}.json", value))
        for command in ("render", "export"):
            alone = [bench.content_hash(
                self.jobs(command, path, "--no-cache")[0]
                ["outputs"]["output"]["path"]) for path in specs]
            for order in (specs, specs[::-1]):
                with self.subTest(command=command, first=order[0].name):
                    jobs = self.jobs(command, *order, "--no-cache")
                    shared = {job["spec"]: bench.content_hash(
                        job["outputs"]["output"]["path"]) for job in jobs}
                    self.assertEqual(
                        [shared[str(path)] for path in specs], alone)


if __name__ == "__main__":
    unittest.main()
