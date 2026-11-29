"""Tests for engine3d.core.install_check."""

import contextlib
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SCRIPTS))

from engine3d.core import install_check as ic  # noqa: E402

WINDOWS = os.name == "nt"


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp(prefix="engine3d-ic-"))
        self.addCleanup(shutil.rmtree, ic._long(self.tmp))
        self.tree = self.path("Tree")
        self.out = self.path("out")
        os.mkdir(self.out)
        self.write("Tree/a.txt", b"alpha")
        self.write("Tree/sub/b.bin", b"\x00\x01\x02")

    def path(self, *parts):
        return os.path.join(self.tmp, *"/".join(parts).split("/"))

    def write(self, relative, data):
        path = ic._long(self.path(relative))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(data)

    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = ic.main([str(a) for a in args])
            except SystemExit as exc:
                code = exc.code
        return code, out.getvalue(), err.getvalue()

    def link_dir(self, target, link):
        """A junction on Windows, a directory symlink elsewhere."""
        if WINDOWS:
            import _winapi
            _winapi.CreateJunction(target, link)
            self.addCleanup(os.rmdir, link)  # remove the link before the tree
        else:
            os.symlink(target, link, target_is_directory=True)


class SnapshotTests(Base):
    def test_records_every_file(self):
        record = ic.snapshot(self.tree)
        self.assertEqual(sorted(record["files"]), ["a.txt", "sub/b.bin"])
        self.assertEqual(record["files"]["a.txt"]["size"], 5)
        self.assertNotIn("sha256", record["files"]["a.txt"])
        self.assertEqual((record["file_count"], record["total_bytes"]), (2, 8))

    def test_hash(self):
        record = ic.snapshot(self.tree, with_hash=True)
        self.assertEqual(record["files"]["a.txt"]["sha256"],
                         hashlib.sha256(b"alpha").hexdigest())

    def test_does_not_modify_tree(self):
        def state():
            found = {}
            for folder, _, names in os.walk(self.tree):
                found[folder] = os.stat(folder).st_mtime_ns
                for name in names:
                    info = os.stat(os.path.join(folder, name))
                    found[folder, name] = (info.st_size, info.st_mtime_ns)
            return found
        before = state()
        ic.snapshot_to_file(self.tree, self.path("out/r.json"), with_hash=True)
        self.assertEqual(state(), before)

    def test_missing_folder_and_file_as_folder(self):
        for folder in (self.path("nope"), self.path("Tree/a.txt")):
            code, _, err = self.run_cli("snapshot", folder, self.path("out/r.json"))
            self.assertEqual(code, 2, err)
            self.assertFalse(os.path.exists(self.path("out/r.json")))

    def test_unreadable_file_fails_and_writes_nothing(self):
        real_open = open

        def fake_open(file, mode="r", *args, **kwargs):
            if str(file).endswith(("a.txt", "b.bin")) and "r" in mode:
                raise PermissionError(13, "denied")
            return real_open(file, mode, *args, **kwargs)

        with mock.patch("builtins.open", fake_open):
            code, _, err = self.run_cli(
                "snapshot", self.tree, self.path("out/r.json"), "--hash")
        self.assertEqual(code, 2)
        self.assertIn("a.txt", err)
        self.assertIn("sub/b.bin", err)  # every failure is listed
        self.assertEqual(os.listdir(self.out), [])

    def test_unlistable_folder_fails(self):
        real_scandir = os.scandir

        def fake_scandir(path):
            if str(path).endswith("sub"):
                raise PermissionError(13, "denied")
            return real_scandir(path)

        with mock.patch("os.scandir", fake_scandir):
            with self.assertRaises(ic.InstallCheckError) as caught:
                ic.snapshot(self.tree)
        self.assertEqual(len(caught.exception.problems), 1)
        self.assertTrue(caught.exception.problems[0].startswith("sub:"))

    @unittest.skipUnless(WINDOWS, "needs Windows file locking")
    def test_really_locked_file_fails_with_hash(self):
        import msvcrt
        with open(self.path("Tree/a.txt"), "r+b") as handle:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 5)
            try:
                with self.assertRaises(ic.InstallCheckError):
                    ic.snapshot(self.tree, with_hash=True)
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 5)

    def test_file_changing_during_hash_fails(self):
        info = os.lstat(self.path("Tree/a.txt"))
        self.write("Tree/a.txt", b"longer than before")
        with self.assertRaises(OSError):
            ic._hash_file(self.path("Tree/a.txt"), info)

    def test_directory_link_recorded_not_followed(self):
        self.write("elsewhere/secret.txt", b"x")
        self.link_dir(self.path("elsewhere"), self.path("Tree/link"))
        record = ic.snapshot(self.tree, with_hash=True)
        self.assertEqual(sorted(record["files"]), ["a.txt", "sub/b.bin"])
        self.assertEqual(record["links"]["link"]["kind"],
                         "junction" if WINDOWS else "symlink")
        self.assertIn("elsewhere", record["links"]["link"]["target"])

    def test_link_cycle_terminates(self):
        self.link_dir(self.tree, self.path("Tree/sub/loop"))
        record = ic.snapshot(self.tree)
        self.assertEqual(record["file_count"], 2)
        self.assertEqual(list(record["links"]), ["sub/loop"])

    def test_file_symlink_recorded(self):
        try:
            os.symlink(self.path("Tree/a.txt"), self.path("Tree/s"))
        except OSError as exc:
            self.skipTest(f"cannot create symlinks here: {exc}")
        record = ic.snapshot(self.tree)
        self.assertEqual(record["links"]["s"]["kind"], "symlink")
        self.assertNotIn("s", record["files"])

    def test_folder_given_as_link_is_followed(self):
        self.link_dir(self.tree, self.path("alias"))
        record = ic.snapshot(self.path("alias"))
        self.assertEqual(record["file_count"], 2)
        self.assertTrue(ic.compare_records(ic.snapshot(self.tree), record)["identical"])

    def test_long_paths(self):
        relative = "/".join(["d" * 60] * 6) + "/deep.txt"
        self.write("Tree/" + relative, b"deep")
        self.assertGreater(len(self.path("Tree/" + relative)), 260)
        record_path = self.path("out/" + "/".join(["r" * 60] * 5) + "/r.json")
        ic.snapshot_to_file(self.tree, record_path, with_hash=True)
        self.assertEqual(ic.load_record(record_path)["files"][relative]["size"], 4)

    def test_non_ascii_names(self):
        self.write("Tree/é中.txt", b"u")
        ic.snapshot_to_file(self.tree, self.path("out/r.json"))
        self.assertIn("é中.txt", ic.load_record(self.path("out/r.json"))["files"])


class RecordPathTests(Base):
    def assert_refused(self, record_path, reason="refusing to write"):
        before = sorted(os.walk(self.tree))
        code, _, err = self.run_cli("snapshot", self.tree, record_path)
        self.assertEqual(code, 2, f"{record_path} was accepted")
        self.assertIn(reason, err)
        self.assertEqual(sorted(os.walk(self.tree)), before)

    def test_inside(self):
        for relative in ("Tree/r.json", "Tree/sub/r.json", "Tree/new/dir/r.json",
                         "Tree/a.txt", "Tree", "out/../Tree/r.json"):
            with self.subTest(relative):
                self.assert_refused(self.path(relative))
        self.assertEqual(Path(self.tree, "a.txt").read_bytes(), b"alpha")

    @unittest.skipUnless(WINDOWS, "case-insensitive file system")
    def test_case_difference_and_prefix_forms(self):
        for record in (self.path("TREE/r.json"), self.path("tree/SUB/r.json"),
                       self.path("Tree/r.json").upper(),
                       "\\\\?\\" + self.path("Tree/r.json"),
                       self.path("Tree/r.json").replace("\\", "/"),
                       self.path("Tree./r.json")):
            with self.subTest(record):
                self.assert_refused(record)

    @unittest.skipUnless(WINDOWS, "NTFS alternate data streams")
    def test_alternate_data_stream_on_folder(self):
        self.assert_refused(self.tree + ":r.json", "may not contain ':'")

    @unittest.skipUnless(WINDOWS, "Windows device namespace")
    def test_device_paths(self):
        for record in ("\\\\.\\" + self.path("Tree/r.json"), "NUL",
                       "\\\\?\\Volume{0}\\r.json"):
            with self.subTest(record):
                self.assert_refused(record, "unsupported device path")

    @unittest.skipUnless(WINDOWS, "administrative share")
    def test_network_share_alias(self):
        drive, rest = os.path.splitdrive(self.path("Tree/r.json"))
        alias = f"\\\\localhost\\{drive[0]}${rest}"
        if not os.path.isdir(os.path.dirname(alias)):
            self.skipTest("administrative share not reachable")
        self.assert_refused(alias)

    def test_link_outside_pointing_inside(self):
        self.link_dir(self.path("Tree/sub"), self.path("out/door"))
        self.assert_refused(self.path("out/door/r.json"))

    def test_link_inside_pointing_outside(self):
        self.link_dir(self.out, self.path("Tree/exit"))
        self.assert_refused(self.path("Tree/exit/r.json"))
        self.assertEqual(os.listdir(self.out), [])

    def test_folder_given_as_link_still_protected(self):
        self.link_dir(self.tree, self.path("alias"))
        for folder, record in ((self.path("alias"), self.path("Tree/r.json")),
                               (self.tree, self.path("alias/r.json"))):
            code, _, _ = self.run_cli("snapshot", folder, record)
            self.assertEqual(code, 2)
        self.assertFalse(os.path.exists(self.path("Tree/r.json")))

    def test_sibling_with_common_prefix_allowed(self):
        code, _, err = self.run_cli("snapshot", self.tree, self.path("Tree2/r.json"))
        self.assertEqual(code, 0, err)

    def test_record_is_a_directory(self):
        code, _, _ = self.run_cli("snapshot", self.tree, self.out)
        self.assertEqual(code, 2)
        self.assertEqual([n for n in os.listdir(self.tmp) if n.endswith(".tmp")], [])


class CompareTests(Base):
    def take(self, name, *extra, folder=None):
        record = self.path("out", name)
        code, _, err = self.run_cli("snapshot", folder or self.tree, record, *extra)
        self.assertEqual(code, 0, err)
        return record

    def compare(self, before, after):
        code, out, err = self.run_cli("compare", before, after, "--json")
        return code, json.loads(out) if out else None, err

    def test_identical(self):
        for extra in ((), ("--hash",)):
            code, result, _ = self.compare(
                self.take("1.json", *extra), self.take("2.json", *extra))
            self.assertEqual(code, 0)
            self.assertTrue(result["identical"])
            self.assertEqual("sha256" in result["compared"], bool(extra))

    def test_added_removed_changed(self):
        before = self.take("1.json", "--hash")
        os.remove(self.path("Tree/a.txt"))
        self.write("Tree/new.txt", b"n")
        self.write("Tree/sub/b.bin", b"longer content")
        after = self.take("2.json", "--hash")
        code, result, _ = self.compare(before, after)
        self.assertEqual(code, 1)
        self.assertEqual([e["path"] for e in result["added"]], ["new.txt"])
        self.assertEqual([e["path"] for e in result["removed"]], ["a.txt"])
        self.assertEqual(result["changed"][0]["path"], "sub/b.bin")
        self.assertIn("sha256", result["changed"][0]["fields"])
        code, out, _ = self.run_cli("compare", before, after)
        self.assertEqual(code, 1)
        for text in ("added: new.txt", "removed: a.txt", "changed: sub/b.bin", "DIFFERENT"):
            self.assertIn(text, out)

    def test_same_size_and_time_needs_hash(self):
        plain, hashed = self.take("p1.json"), self.take("h1.json", "--hash")
        info = os.stat(self.path("Tree/a.txt"))
        self.write("Tree/a.txt", b"ALPHA")
        os.utime(self.path("Tree/a.txt"), ns=(info.st_atime_ns, info.st_mtime_ns))
        self.assertEqual(self.compare(plain, self.take("p2.json"))[0], 0)
        code, result, _ = self.compare(hashed, self.take("h2.json", "--hash"))
        self.assertEqual(code, 1)
        self.assertEqual(result["changed"][0]["fields"], ["sha256"])

    def test_time_only_change(self):
        before = self.take("1.json")
        os.utime(self.path("Tree/a.txt"), ns=(10**18, 10**18))
        code, result, _ = self.compare(before, self.take("2.json"))
        self.assertEqual(code, 1)
        self.assertEqual(result["changed"][0]["fields"], ["mtime_ns"])

    def test_new_link_is_a_difference(self):
        before = self.take("1.json")
        self.link_dir(self.out, self.path("Tree/link"))
        code, result, _ = self.compare(before, self.take("2.json"))
        self.assertEqual(code, 1)
        self.assertEqual(result["added"], [{"path": "link", "type": "link"}])

    def test_retargeted_link_is_a_change(self):
        record = ic.snapshot(self.tree)
        old = dict(record, link_count=1,
                   links={"l": {"kind": "junction", "target": "x"}})
        new = dict(record, link_count=1,
                   links={"l": {"kind": "junction", "target": "y"}})
        self.assertEqual(ic.compare_records(old, new)["changed"],
                         [{"path": "l", "type": "link", "fields": ["target"]}])

    def test_mixed_hashing_refused(self):
        code, result, err = self.compare(
            self.take("1.json"), self.take("2.json", "--hash"))
        self.assertEqual((code, result), (2, None))
        self.assertIn("--hash", err)

    def test_different_folders_refused(self):
        shutil.copytree(self.tree, self.path("Copy"))
        code, _, err = self.compare(
            self.take("1.json"), self.take("2.json", folder=self.path("Copy")))
        self.assertEqual(code, 2)
        self.assertIn("different folders", err)

    @unittest.skipUnless(WINDOWS, "case-insensitive file system")
    def test_folder_case_does_not_matter(self):
        code, _, err = self.compare(
            self.take("1.json"), self.take("2.json", folder=self.tree.upper()))
        self.assertEqual(code, 0, err)

    def test_bad_records_exit_2(self):
        good = self.take("good.json", "--hash")
        data = json.loads(Path(good).read_text())
        no_hash = json.loads(json.dumps(data))
        del no_hash["files"]["a.txt"]["sha256"]
        cases = {
            "garbage": "{", "empty": "", "list": "[]", "foreign": "{}",
            "truncated": json.dumps(dict(data, files={})),
            "nohash": json.dumps(no_hash),
            "version": json.dumps(dict(data, version=2)),
            "duplicate": '{"version": 1, "version": 1}',
            "deep": "[" * 100000,
        }
        for name, text in cases.items():
            with self.subTest(name):
                self.write("out/bad.json", text.encode())
                for pair in ((good, self.path("out/bad.json")),
                             (self.path("out/bad.json"), good)):
                    code, out, err = self.run_cli("compare", *pair)
                    self.assertEqual((code, out), (2, ""), err)
        self.assertEqual(self.run_cli("compare", good, self.path("out/none"))[0], 2)

    def test_usage_errors_exit_2(self):
        for args in ((), ("snapshot",), ("compare", "x"), ("frob",),
                     ("snapshot", "", "x"), ("snapshot", self.tree, "")):
            with self.subTest(args):
                self.assertEqual(self.run_cli(*args)[0], 2)

    def test_unexpected_failure_exits_2_not_1(self):
        with mock.patch.object(ic, "load_record", side_effect=RuntimeError("boom")):
            self.assertEqual(self.run_cli("compare", "a", "b")[0], 2)


class ScriptTests(Base):
    def test_runs_as_script(self):
        script = SCRIPTS / "engine3d" / "core" / "install_check.py"

        def run(*args):
            return subprocess.run(
                [sys.executable, "-B", str(script), *args],
                capture_output=True, timeout=60).returncode

        one, two = self.path("out/1.json"), self.path("out/2.json")
        self.assertEqual(run("snapshot", self.tree, one, "--hash"), 0)
        self.assertEqual(run("snapshot", self.tree, two, "--hash"), 0)
        self.assertEqual(run("compare", one, two), 0)
        self.write("Tree/added", b"")
        self.assertEqual(run("snapshot", self.tree, two, "--hash"), 0)
        self.assertEqual(run("compare", one, two, "--json"), 1)
        self.assertEqual(run("snapshot", self.tree, self.path("Tree/r.json")), 2)


if __name__ == "__main__":
    unittest.main()
