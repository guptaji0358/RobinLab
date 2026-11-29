"""Tests for engine3d.core.worker_client and engine3d/blender/worker.py.

Runtime output goes to <repo>/out/engine3d/tests (override: ENGINE3D_TEST_OUTPUT).
"""

import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPOSITORY / "scripts"))

from engine3d.core import worker_client as wc  # noqa: E402

OUTPUT = Path(os.environ.get("ENGINE3D_TEST_OUTPUT")
              or REPOSITORY / "out" / "engine3d" / "tests").resolve()

# Speaks the worker protocol; the op name selects the behaviour.
FAKE_WORKER = r'''
import json, os, subprocess, sys, time
root = sys.argv[sys.argv.index("--output-root") + 1]
for line in sys.stdin:
    r = json.loads(line)
    op = r["op"]
    if op == "shutdown":
        break
    path = r["result_path"]
    result = {"job_id": r["job_id"], "op": op, "status": "ok", "outputs": {"pid": os.getpid()},
              "timings_s": {"total": 0.0}, "peak_memory_mb": 0.0, "warnings": [], "error": None}
    if op == "sleep":
        time.sleep(60)
    elif op == "tree":
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        with open(os.path.join(root, "child.pid"), "w") as f:
            f.write(str(child.pid))
        time.sleep(60)
    elif op == "crash":
        print("fake crash marker", flush=True)
        os._exit(3)
    elif op == "exit0":
        os._exit(0)
    elif op == "noisy":
        for stream in (sys.stdout, sys.stderr):
            stream.write("x" * 4_000_000)
            stream.flush()
    elif op == "env":
        result["outputs"] = dict(os.environ)
    elif op == "wrong_id":
        result["job_id"] = "other"
    elif op == "bad_shape":
        result["status"] = "fine"
    text = '{"job_id": ' if op == "corrupt" else json.dumps(result)
    with open(path + ".tmp", "w") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    if op == "exit_after":
        os._exit(0)
'''


def process_alive(pid):
    if os.name != "nt":
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32")
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if not handle:
        return False
    try:
        return kernel32.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT
    finally:
        kernel32.CloseHandle(handle)


class FakeWorkerTests(unittest.TestCase):
    def setUp(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix="fake-", dir=OUTPUT))
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        script = self.root / "fake_worker.py"
        script.write_text(FAKE_WORKER, encoding="utf-8")
        self.client = wc.WorkerClient(
            self.root, command=[sys.executable, "-B", str(script)],
            default_timeout=20, startup_timeout=20, shutdown_timeout=5)
        self.addCleanup(self.client.stop)  # runs before the folder is removed

    def assertError(self, result, kind):
        self.assertEqual(result["status"], "error", result)
        self.assertEqual(result["error"]["type"], kind, result)
        self.assertIsNone(wc._result_problem(result, result["job_id"], result["op"]))

    def assertRecovers(self):
        result = self.client.submit("ok")
        self.assertEqual(result["status"], "ok", result)
        self.assertEqual(self.client.restart_count, 1)
        self.assertTrue(any("restarted" in w for w in result["warnings"]))

    def test_one_process_serves_jobs_and_stop_is_clean(self):
        with self.client as client:
            pids = {client.submit("ok")["outputs"]["pid"] for _ in range(5)}
            self.assertEqual(len(pids), 1)
            pid = client.pid
        self.assertFalse(process_alive(pid))
        self.assertEqual(client.stop(), 0)  # idempotent

    def test_timeout_kills_and_restarts(self):
        self.client.start()
        pid = self.client.pid
        started = time.perf_counter()
        self.assertError(self.client.submit("sleep", timeout=0.5), "timeout")
        self.assertLess(time.perf_counter() - started, 10)
        self.assertFalse(self.client.is_running)
        self.assertFalse(process_alive(pid))
        self.assertRecovers()

    def test_timeout_kills_grandchildren(self):
        self.client.start()
        self.assertError(self.client.submit("tree", timeout=3), "timeout")
        child = int((self.root / "child.pid").read_text())
        for _ in range(300):
            if not process_alive(child):
                break
            time.sleep(0.01)
        self.assertFalse(process_alive(child))

    def test_crash(self):
        self.client.start()
        result = self.client.submit("crash")
        self.assertError(result, "crash")
        self.assertIn("code 3", result["error"]["message"])
        self.assertIn("fake crash marker", result["error"]["message"])
        self.assertRecovers()

    def test_exit_without_result(self):
        self.client.start()
        self.assertError(self.client.submit("exit0"), "missing_result")
        self.assertRecovers()

    def test_bad_results(self):
        self.client.start()
        for op in ("corrupt", "wrong_id", "bad_shape"):
            with self.subTest(op=op):
                self.assertError(self.client.submit(op), "corrupt_result")
                self.assertFalse(self.client.is_running)

    def test_result_then_exit_and_idle_death(self):
        self.client.start()
        self.assertEqual(self.client.submit("exit_after")["status"], "ok")
        self.client._tree.process.wait(timeout=10)
        self.assertRecovers()

    def test_large_output_does_not_block(self):
        self.client.start()
        self.assertEqual(self.client.submit("noisy")["status"], "ok")
        self.assertGreater(self.client.log_path.stat().st_size, 7_000_000)

    def test_bad_requests_are_not_sent(self):
        self.client.start()
        pid = self.client.pid
        outside = OUTPUT / "outside.json"
        existing = self.root / "fake_worker.py"
        for path in (outside, existing, "relative.json", self.root / ".." / "x.json"):
            self.assertError(self.client.submit("ok", result_path=path), "bad_request")
        self.assertError(self.client.submit(""), "bad_request")
        self.assertError(self.client.submit("shutdown"), "bad_request")
        self.assertFalse(outside.exists())
        self.assertEqual(self.client.submit("ok")["outputs"]["pid"], pid)

    def test_environment_is_redirected(self):
        os.environ["PYTHONPATH"] = "should-not-be-inherited"
        self.addCleanup(os.environ.pop, "PYTHONPATH", None)
        self.client.start()
        env = {k.upper(): v for k, v in self.client.submit("env")["outputs"].items()}
        self.assertNotIn("PYTHONPATH", env)
        for name in ("BLENDER_USER_RESOURCES", "USERPROFILE", "LOCALAPPDATA", "APPDATA",
                     "TEMP", "TMP", "PYTHONPYCACHEPREFIX"):
            self.assertTrue(wc._is_inside(env[name], self.client.output_root), name)

    def test_submit_requires_start(self):
        with self.assertRaises(RuntimeError):
            self.client.submit("ok")
        self.client.start()
        self.client.stop()
        with self.assertRaises(RuntimeError):
            self.client.submit("ok")

    def test_start_failures(self):
        for command in ([sys.executable, "-c", "raise SystemExit(7)"],
                        [str(self.root / "no-such-program")]):
            client = wc.WorkerClient(self.root, command=command, startup_timeout=20)
            with self.assertRaises(wc.WorkerStartError) as caught:
                client.start()
            self.assertError(caught.exception.result, "start_failed")
        missing = wc.WorkerClient(self.root, blender=self.root / "blender.exe")
        with self.assertRaisesRegex(wc.WorkerStartError, "not found"):
            missing.start()

    def test_environment_variable_selects_blender(self):
        previous = os.environ.get("ENGINE3D_BLENDER")
        os.environ["ENGINE3D_BLENDER"] = str(self.root / "custom.exe")
        try:
            self.assertEqual(wc.WorkerClient(self.root).blender, self.root / "custom.exe")
        finally:
            if previous is None:
                del os.environ["ENGINE3D_BLENDER"]
            else:
                os.environ["ENGINE3D_BLENDER"] = previous


@unittest.skipUnless(wc.resolve_blender().is_file(),
                     f"Blender not found at {wc.resolve_blender()}")
class BlenderWorkerTests(unittest.TestCase):
    """Real Blender, one process at a time. The root is kept (bytecode cache, logs)."""

    def setUp(self):
        self.client = wc.WorkerClient(OUTPUT / "blender", default_timeout=60)
        self.addCleanup(self.client.stop)
        self.client.start()
        self.results = wc.worker_folders(self.client.output_root)["results"]

    def send_raw(self, text):
        self.client._write_line(text)

    def log(self):
        return self.client.log_path.read_text(encoding="utf-8", errors="replace")

    def assertPingOk(self, pid):
        result = self.client.submit("ping")
        self.assertEqual(result["status"], "ok", result)
        self.assertEqual(self.client.pid, pid)
        self.assertEqual(self.client.restart_count, 0)
        return result

    def test_ping(self):
        result = self.assertPingOk(self.client.pid)
        self.assertEqual(set(result["outputs"]),
                         {"blender_version", "build_hash", "python_version"})
        self.assertTrue(result["outputs"]["blender_version"].startswith("5.3.0"))
        self.assertTrue(result["outputs"]["build_hash"].startswith("02f0899d78e3"))
        self.assertGreater(result["peak_memory_mb"], 0)
        self.assertGreaterEqual(result["timings_s"]["total"], 0)
        self.assertTrue(any(wc.worker_folders(self.client.output_root)["pycache"].rglob("*.pyc")))

    def test_several_jobs_in_one_process(self):
        pid = self.client.pid
        for number in range(10):
            result = self.client.submit("ping", job_id=f"many-{number}")
            self.assertEqual((result["status"], result["job_id"]), ("ok", f"many-{number}"))
        self.assertEqual(self.client.pid, pid)
        self.assertEqual(list(self.results.glob("*.tmp")), [])

    def test_unknown_op(self):
        pid = self.client.pid
        result = self.client.submit("publish")
        self.assertEqual(result["status"], "error", result)
        self.assertEqual(result["error"]["type"], "unknown_op")
        self.assertPingOk(pid)

    def test_bad_request_with_usable_path_is_recorded(self):
        pid = self.client.pid
        path = self.results / f"raw-{self.client._session}.json"
        self.send_raw(json.dumps({"job_id": 5, "op": "ping", "result_path": str(path)}))
        self.assertPingOk(pid)  # jobs are serial, so the raw one is finished
        result = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual((result["status"], result["error"]["type"]), ("error", "bad_request"))

    def test_bad_json_line(self):
        pid = self.client.pid
        for line in ("{not json", "[1, 2]", "", "{}", '"text"'):
            self.send_raw(line)
        self.assertPingOk(pid)
        self.assertIn("not valid UTF-8 JSON", self.log())

    def test_path_outside_output_root(self):
        pid = self.client.pid
        outside = OUTPUT / f"outside-{self.client._session}.json"
        sneaky = os.path.join(str(self.client.output_root), "..", outside.name)
        for path in (str(outside), sneaky, "relative.json", str(self.client.output_root)):
            self.send_raw(json.dumps({"job_id": "x", "op": "ping", "result_path": path}))
        self.assertPingOk(pid)
        self.assertFalse(outside.exists())
        self.assertEqual(self.log().count("rejected request"), 4)

    def test_shutdown(self):
        process = self.client._tree.process
        self.assertEqual(self.client.stop(), 0)
        self.assertEqual(process.poll(), 0)
        self.assertIn("shutdown requested", self.log())

    def test_end_of_input(self):
        process = self.client._tree.process
        process.stdin.close()
        self.assertEqual(process.wait(timeout=30), 0)
        self.assertIn("end of input", self.log())


if __name__ == "__main__":
    unittest.main()
