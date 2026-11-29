"""Host side of the headless Blender worker. Never imports bpy.

Usage::

    with WorkerClient() as worker:
        result = worker.submit("ping", timeout=30)
        result = worker.submit("build", {"spec_path": str(path)})

``submit`` always returns a result object (see scripts/docs/ENGINE3D.md). Errors
made by this client have ``error.type`` equal to one of ``bad_request`` (not
sent), ``start_failed``, ``timeout``, ``crash`` (non-zero exit), ``missing_result``
(exit code 0 without a result) or ``corrupt_result``.

Restart behaviour: after ``timeout``, ``crash``, ``missing_result`` or
``corrupt_result`` the process tree is killed. The next ``submit`` starts a fresh
process (``restart_count`` goes up and that result carries a warning). A failed
job is never sent again automatically. A process that died while idle is replaced
the same way. ``bad_request`` leaves the worker running. After ``stop`` the
client must be started again.

Everything is written under the output root (default ``<repo>/out/engine3d``):
``blender-user`` (BLENDER_USER_RESOURCES), ``profile`` (stand-in Windows user
profile, so LocalAppData and the shader cache land there), ``tmp``, ``pycache``,
``worker/logs`` and ``worker/results``.

One client is not thread-safe.
"""

import json
import os
import subprocess
import time
import uuid
from pathlib import Path

from .process_tree import ProcessTree

DEFAULT_BLENDER = r"D:\Apps\Blender\Blender Foundation\Blender 5.3\blender.exe"
BLENDER_ENVIRONMENT_VARIABLE = "ENGINE3D_BLENDER"
REPOSITORY_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_OUTPUT_ROOT = REPOSITORY_ROOT / "out" / "engine3d"
WORKER_SCRIPT = Path(__file__).resolve().parents[1] / "blender" / "worker.py"

_POLL_S = 0.01
_LOG_TAIL_BYTES = 2000
_MAX_TEXT = 200


class WorkerStartError(RuntimeError):
    """The worker could not be started. ``result`` holds the failed result."""

    def __init__(self, message, result):
        super().__init__(message)
        self.result = result


def resolve_blender(blender=None):
    """Explicit path, else ENGINE3D_BLENDER, else the standard install."""
    return Path(blender or os.environ.get(BLENDER_ENVIRONMENT_VARIABLE) or DEFAULT_BLENDER)


def worker_folders(output_root):
    root = Path(output_root)
    return {
        "blender_user": root / "blender-user",
        "profile": root / "profile",
        "local_app_data": root / "profile" / "AppData" / "Local",
        "roaming_app_data": root / "profile" / "AppData" / "Roaming",
        "tmp": root / "tmp",
        "pycache": root / "pycache",
        "logs": root / "worker" / "logs",
        "results": root / "worker" / "results",
    }


def build_environment(output_root, base=None):
    """Child environment: inherited PYTHON*/BLENDER_* removed, writes redirected."""
    folders = worker_folders(output_root)
    environment = {
        key: value
        for key, value in (os.environ if base is None else base).items()
        if not key.upper().startswith(("PYTHON", "BLENDER_"))
    }
    redirected = {
        "BLENDER_USER_RESOURCES": folders["blender_user"],
        # Windows resolves LocalAppData and RoamingAppData from USERPROFILE.
        # Setting LOCALAPPDATA alone does not move Blender's cache folder.
        "USERPROFILE": folders["profile"],
        "LOCALAPPDATA": folders["local_app_data"],
        "APPDATA": folders["roaming_app_data"],
        "TEMP": folders["tmp"],
        "TMP": folders["tmp"],
        "TMPDIR": folders["tmp"],
        "PYTHONPYCACHEPREFIX": folders["pycache"],
    }
    names = {name.upper() for name in redirected}
    environment = {k: v for k, v in environment.items() if k.upper() not in names}
    environment.update({name: str(path) for name, path in redirected.items()})
    environment["PYTHONNOUSERSITE"] = "1"
    environment["PYTHONSAFEPATH"] = "1"
    return environment


def blender_command(blender, output_root):
    return [
        str(blender),
        "--background",
        "--factory-startup",
        "--disable-autoexec",
        # Without this Blender ignores PYTHONPYCACHEPREFIX and may write
        # __pycache__ folders into its own installation.
        "--python-use-system-env",
        "--python-exit-code", "1",
        "--python", str(WORKER_SCRIPT),
        "--",
        "--output-root", str(output_root),
    ]


def _is_inside(path, folder):
    path_text = os.path.normcase(os.path.realpath(path))
    folder_text = os.path.normcase(os.path.realpath(folder))
    try:
        return os.path.commonpath([path_text, folder_text]) == folder_text
    except ValueError:  # different drives
        return False


def _error_result(job_id, op, error_type, message, total=0.0, warnings=None):
    return {
        "job_id": job_id,
        "op": op,
        "status": "error",
        "outputs": {},
        "timings_s": {"total": total},
        "peak_memory_mb": 0.0,
        "warnings": list(warnings or []),
        "error": {"type": error_type, "message": message},
    }


def _params_problem(params):
    """Why ``params`` cannot be sent, or ``None``."""
    if params is None:
        return None
    if not isinstance(params, dict) or not all(isinstance(k, str) for k in params):
        return "params must be an object with string keys"
    reserved = sorted({"job_id", "op", "result_path"} & set(params))
    if reserved:
        return f"params must not set {reserved}"
    try:
        json.dumps(params, allow_nan=False)
    except (TypeError, ValueError, RecursionError) as exc:
        return f"params are not valid JSON: {exc}"
    return None


def _result_problem(result, job_id, op):
    """Why ``result`` does not follow the contract, or ``None``."""
    if not isinstance(result, dict):
        return "result is not a JSON object"
    expected = {
        "job_id": str, "op": str, "status": str, "outputs": dict,
        "timings_s": dict, "peak_memory_mb": (int, float), "warnings": list,
    }
    for key, kind in expected.items():
        if not isinstance(result.get(key), kind) or isinstance(result.get(key), bool):
            return f"key {key!r} is missing or has the wrong type"
    if "error" not in result:
        return "key 'error' is missing"
    if result["job_id"] != job_id or result["op"] != op:
        return "job_id or op does not match the request"
    error = result["error"]
    if result["status"] == "ok":
        return None if error is None else "status is ok but error is set"
    if result["status"] != "error":
        return "status is neither ok nor error"
    if not (
        isinstance(error, dict)
        and isinstance(error.get("type"), str)
        and isinstance(error.get("message"), str)
    ):
        return "status is error but error is malformed"
    return None


class WorkerClient:
    def __init__(
        self,
        output_root=None,
        blender=None,
        *,
        default_timeout=60.0,
        startup_timeout=180.0,
        shutdown_timeout=15.0,
        command=None,
    ):
        """``command`` replaces the Blender command line (used by tests); the
        client appends ``--output-root <root>`` to it."""
        self.output_root = Path(os.path.realpath(output_root or DEFAULT_OUTPUT_ROOT))
        self.blender = resolve_blender(blender)
        self.default_timeout = default_timeout
        self.startup_timeout = startup_timeout
        self.shutdown_timeout = shutdown_timeout
        self.restart_count = 0
        self.startup_seconds = None
        self.startup_result = None
        self.log_path = None
        self._custom_command = list(command) if command is not None else None
        self._session = uuid.uuid4().hex[:12]
        self._sequence = 0
        self._launches = 0
        self._tree = None
        self._started = False
        self._last_exit = None

    # -- life cycle ---------------------------------------------------------

    @property
    def is_running(self):
        return self._tree is not None and self._tree.process.poll() is None

    @property
    def pid(self):
        return self._tree.process.pid if self._tree is not None else None

    def __enter__(self):
        self.start()
        return self

    def __exit__(self, *_exception):
        self.stop()

    def start(self):
        """Launch the worker and wait until it answers a ping."""
        if self._started:
            raise RuntimeError("worker client is already started")
        result = self._start_process()
        if result is not None:
            raise WorkerStartError(result["error"]["message"], result)
        self._started = True

    def stop(self):
        """Ask the worker to shut down; kill it if it does not. Idempotent.

        Returns the exit code of the last process, or ``None``.
        """
        self._started = False
        if self._tree is None:
            return self._last_exit
        process = self._tree.process
        try:
            if process.poll() is None:
                try:
                    self._write_line(json.dumps({"op": "shutdown"}))
                    process.stdin.close()
                except (OSError, ValueError):
                    pass  # it is exiting already; kill() below covers the rest
                try:
                    process.wait(timeout=self.shutdown_timeout)
                except Exception:  # TimeoutExpired: killed below
                    pass
        finally:
            self._discard_process()
        return self._last_exit

    def _discard_process(self):
        """End the process tree (also leftovers of an exited child)."""
        if self._tree is None:
            return
        tree, self._tree = self._tree, None
        self._last_exit = tree.kill()
        try:
            tree.process.stdin.close()
        except (OSError, ValueError):
            pass

    def _start_process(self):
        """Return ``None`` on success, otherwise an error result."""
        job_id = f"start-{self._session}-{self._launches + 1}"

        def failed(message):
            return _error_result(job_id, "ping", "start_failed", message)

        if self._custom_command is None:
            if not self.blender.is_file():
                return failed(f"Blender was not found: {self.blender}")
            if _is_inside(self.output_root, self.blender.parent):
                return failed("the output root must not be inside the Blender folder")
            command = blender_command(self.blender, self.output_root)
        else:
            command = self._custom_command + ["--output-root", str(self.output_root)]
        started = time.perf_counter()
        try:
            folders = worker_folders(self.output_root)
            for folder in folders.values():
                folder.mkdir(parents=True, exist_ok=True)
            self._launches += 1
            self.log_path = folders["logs"] / f"{self._session}-{self._launches}.log"
            # Output goes to a file, so a pipe can never fill up and block.
            with open(self.log_path, "wb") as log:
                self._tree = ProcessTree(
                    command,
                    stdin=subprocess.PIPE,
                    stdout=log,
                    stderr=log,
                    env=build_environment(self.output_root),
                    cwd=str(folders["tmp"]),
                    bufsize=0,
                )
        except OSError as exc:
            return failed(f"could not start the worker: {exc}")
        result = self._exchange(job_id, "ping", self._new_result_path(), self.startup_timeout)
        if result["status"] != "ok":
            self._discard_process()
            detail = result["error"]
            return failed(f"worker did not become ready ({detail['type']}): {detail['message']}")
        self.startup_seconds = time.perf_counter() - started
        self.startup_result = result
        return None

    # -- jobs ---------------------------------------------------------------

    def _new_result_path(self):
        self._sequence += 1
        return worker_folders(self.output_root)["results"] / (
            f"{self._session}-{self._sequence:06d}.json"
        )

    def submit(self, op, params=None, *, job_id=None, timeout=None,
               result_path=None):
        """Run one job and return its result object.

        ``params`` holds the keys of that operation (such as ``spec_path``).
        ``timeout`` (seconds) covers this job, not a restart that precedes it;
        a restart is limited by ``startup_timeout``. ``result_path`` must be a
        new absolute path inside the output root.
        """
        if not self._started:
            raise RuntimeError("worker client is not started")
        timeout = self.default_timeout if timeout is None else timeout
        if job_id is None:
            job_id = f"job-{self._session}-{self._sequence + 1}"
        for name, value in (("job_id", job_id), ("op", op)):
            if not isinstance(value, str) or not 0 < len(value) <= _MAX_TEXT:
                return _error_result(
                    str(job_id)[:_MAX_TEXT], str(op)[:_MAX_TEXT], "bad_request",
                    f"{name} must be a string of 1 to {_MAX_TEXT} characters",
                )
        if op == "shutdown":
            return _error_result(job_id, op, "bad_request", "use stop() to shut down")
        problem = _params_problem(params)
        if problem is not None:
            return _error_result(job_id, op, "bad_request", problem)
        if result_path is None:
            path = self._new_result_path()
        else:
            path = Path(result_path)
            if not (
                path.is_absolute()
                and _is_inside(path, self.output_root)
                and not path.exists()
            ):
                return _error_result(
                    job_id, op, "bad_request",
                    "result_path must be a new absolute path inside the output root",
                )

        warnings = []
        if not self.is_running:
            self._discard_process()
            previous = self._last_exit
            self.restart_count += 1
            failure = self._start_process()
            if failure is not None:
                return _error_result(job_id, op, "start_failed", failure["error"]["message"])
            warnings.append(f"worker restarted (previous exit code {previous})")
        result = self._exchange(job_id, op, path, timeout, params)
        result["warnings"] = warnings + result["warnings"]
        return result

    def _write_line(self, text):
        stream = self._tree.process.stdin
        data = memoryview((text + "\n").encode("utf-8"))
        while data:
            data = data[stream.write(data):]

    def _exchange(self, job_id, op, path, timeout, params=None):
        """Send one request and wait for its result file or for a failure."""
        started = time.perf_counter()

        def failed(error_type, message):
            self._discard_process()  # first, so that the log is complete
            if error_type == "exited":
                code = self._last_exit
                error_type = "missing_result" if code == 0 else "crash"
                message = f"worker exited with code {code} without writing a result"
            tail = self._log_tail()
            if tail:
                message += f"\nlog tail ({self.log_path}):\n{tail}"
            return _error_result(job_id, op, error_type, message, time.perf_counter() - started)

        process = self._tree.process
        try:
            try:
                self._write_line(json.dumps(
                    {**(params or {}), "job_id": job_id, "op": op,
                     "result_path": str(path)}
                ))
            except OSError:
                pass  # the child is gone; the loop below reports how it ended
            exited_at = None
            deadline = started + timeout
            while True:
                exit_code = process.poll()  # read before looking for the file
                problem = None
                if os.path.exists(path):
                    try:
                        with open(path, "rb") as stream:
                            result = json.loads(stream.read().decode("utf-8"))
                    except PermissionError as exc:  # briefly locked: try again
                        problem = f"result cannot be read: {exc}"
                    except (OSError, ValueError, RecursionError) as exc:
                        return failed("corrupt_result", f"result cannot be read: {exc}")
                    else:
                        problem = _result_problem(result, job_id, op)
                        if problem is None:
                            return result
                        return failed("corrupt_result", problem)
                if exit_code is not None:
                    # One more pass after the exit was seen, then give up.
                    if exited_at is not None:
                        return failed("corrupt_result" if problem else "exited", problem or "")
                    exited_at = time.perf_counter()
                if time.perf_counter() >= deadline:
                    if problem:
                        return failed("corrupt_result", problem)
                    return failed("timeout", f"no result within {timeout} s; process tree killed")
                time.sleep(_POLL_S)
        except BaseException:  # e.g. Ctrl+C: never leave a worker mid-job
            self._discard_process()
            raise

    def _log_tail(self):
        try:
            with open(self.log_path, "rb") as stream:
                stream.seek(0, os.SEEK_END)
                stream.seek(max(0, stream.tell() - _LOG_TAIL_BYTES))
                return stream.read().decode("utf-8", "replace").strip()
        except (OSError, TypeError):
            return ""
