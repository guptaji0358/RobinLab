# SPDX-License-Identifier: GPL-3.0-or-later
"""Persistent job loop that runs inside one Blender process.

Started by ``engine3d/core/worker_client.py`` as::

    blender --background --factory-startup --disable-autoexec ...
            --python worker.py -- --output-root <absolute folder>

The output root is given once, at start-up, as the ``--output-root`` argument
after Blender's ``--`` separator. It must be an existing folder. No job can
write a result outside it.

Protocol (contract: scripts/docs/ENGINE3D.md, "Headless worker"):

* standard input, one JSON object per line:
  ``{"job_id": id, "op": str, "result_path": absolute path}`` plus the
  parameters of that operation, or ``{"op": "shutdown"}``;
* operations: ``ping``; ``build`` with ``spec_path`` (absolute path of a scene
  spec file);
* every answer is a file written atomically at ``result_path``;
* standard output and standard error carry no protocol data. They are plain
  logs, so anything Blender prints cannot corrupt a result. The host must send
  them to a file (or drain them) so that a full pipe cannot block Blender;
* a request without a usable ``result_path`` (bad JSON, relative path, outside
  the output root) is only logged to standard error;
* ``shutdown`` or end of input stops the worker.

``peak_memory_mb`` is the peak of the whole worker process since it started, not
of the single job.
"""

import argparse
import json
import math
import os
import platform
import sys
import tempfile
import time
import traceback

import bpy

# scripts/, so that the engine3d package can be imported inside Blender.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__)))))

from engine3d.blender import scene  # noqa: E402
from engine3d.core.assets import check_textures  # noqa: E402
from engine3d.core.spec import validate_file  # noqa: E402

_REPLACE_ATTEMPTS = 50
_REPLACE_DELAY_S = 0.02


class JobError(Exception):
    """A job failure with its own ``error.type``."""

    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def _log(message):
    print(f"[engine3d-worker] {message}", file=sys.stderr, flush=True)


def _peak_memory_mb():
    """Peak resident memory of this process in MiB, or 0.0 if unavailable."""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class Counters(ctypes.Structure):
                _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + [
                    (name, ctypes.c_size_t)
                    for name in (
                        "PeakWorkingSetSize", "WorkingSetSize",
                        "QuotaPeakPagedPoolUsage", "QuotaPagedPoolUsage",
                        "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage",
                        "PagefileUsage", "PeakPagefileUsage",
                    )
                ]

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.GetCurrentProcess.restype = wintypes.HANDLE
            kernel32.K32GetProcessMemoryInfo.argtypes = [
                wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD,
            ]
            counters = Counters()
            counters.cb = ctypes.sizeof(counters)
            if not kernel32.K32GetProcessMemoryInfo(
                kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb
            ):
                return 0.0
            return round(counters.PeakWorkingSetSize / (1024 * 1024), 3)
        import resource

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        divisor = 1024 * 1024 if sys.platform == "darwin" else 1024
        return round(peak / divisor, 3)
    except Exception:  # a missing measurement must not fail a job
        _log("could not read peak memory:\n" + traceback.format_exc())
        return 0.0


def usable_result_path(value, output_root):
    """Return ``(resolved_path, None)`` or ``(None, reason)``."""
    if not isinstance(value, str) or not value:
        return None, "result_path is missing or not a string"
    if "\0" in value:
        return None, "result_path contains a null character"
    if not os.path.isabs(value):
        return None, "result_path is not absolute"
    try:
        resolved = os.path.realpath(value)
        root = os.path.normcase(output_root)
        candidate = os.path.normcase(resolved)
        inside = os.path.commonpath([root, candidate]) == root
    except (OSError, ValueError) as exc:
        return None, f"result_path cannot be resolved: {exc}"
    if not inside or candidate == root:
        return None, "result_path is not inside the output root"
    if os.name == "nt" and ":" in os.path.splitdrive(resolved)[1]:
        return None, "result_path names an alternate data stream"
    if os.path.isdir(resolved):
        return None, "result_path is a folder"
    return resolved, None


def write_result(path, result):
    """Write ``result`` as JSON so that readers see all of it or nothing."""
    data = json.dumps(result, ensure_ascii=True, allow_nan=False).encode("ascii")
    folder = os.path.dirname(path)
    os.makedirs(folder, exist_ok=True)
    handle, temporary = tempfile.mkstemp(prefix=".result-", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        for attempt in range(_REPLACE_ATTEMPTS):
            try:
                os.replace(temporary, path)
                return
            except PermissionError:
                # Windows: a reader or scanner may hold the target for a moment.
                if attempt == _REPLACE_ATTEMPTS - 1:
                    raise
                time.sleep(_REPLACE_DELAY_S)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def _op_ping(_request, _warnings):
    return {
        "blender_version": bpy.app.version_string,
        "build_hash": bpy.app.build_hash.decode("ascii", "replace"),
        "python_version": platform.python_version(),
    }


def _listed(errors):
    return "; ".join(f"{error.path}: {error.message}" for error in errors[:20])


def _op_build(request, warnings):
    path = request.get("spec_path")
    if not isinstance(path, str) or "\0" in path or not os.path.isabs(path):
        raise JobError("bad_request", "spec_path must be an absolute path")
    # The worker validates again: it does not rely on the host having done so.
    result = validate_file(path)
    if not result.valid:
        raise JobError("invalid_spec", _listed(result.errors))
    textures, errors = check_textures(result.spec, os.path.dirname(path))
    if errors:
        raise JobError("invalid_asset", _listed(errors))
    scene.build(result.spec, textures)
    if not result.spec["lights"]:
        warnings.append("the scene has no lights")
    return {
        "spec_hash": result.spec_hash,
        "textures": {name: {k: v for k, v in record.items() if k != "path"}
                     for name, record in textures.items()},
        "scene": scene.describe(),
    }


# Each operation takes (request, warnings) and returns the "outputs" object.
# Beside it: the request keys that only this operation accepts.
OPERATIONS = {"ping": (_op_ping, set()), "build": (_op_build, {"spec_path"})}

_REQUEST_KEYS = {"job_id", "op", "result_path"}


def run_job(request):
    """Run one request and return its result object. Never raises for job errors."""
    started = time.perf_counter()
    job_id = request.get("job_id")
    op = request.get("op")
    outputs, warnings, error = {}, [], None
    try:
        known = isinstance(op, str) and op in OPERATIONS
        allowed = _REQUEST_KEYS | (OPERATIONS[op][1] if known else set())
        unknown = sorted(set(request) - allowed)
        if not isinstance(job_id, str) or not job_id:
            error = {"type": "bad_request", "message": "job_id must be a non-empty string"}
        elif not isinstance(op, str) or not op:
            error = {"type": "bad_request", "message": "op must be a non-empty string"}
        elif not known:
            error = {"type": "unknown_op", "message": f"unknown operation: {op!r}"}
        elif unknown:
            error = {"type": "bad_request", "message": f"unknown request keys: {unknown}"}
        else:
            outputs = OPERATIONS[op][0](request, warnings)
    except JobError as exc:
        outputs = {}
        error = {"type": exc.kind, "message": str(exc)}
    except (Exception, SystemExit) as exc:
        _log(f"job failed:\n{traceback.format_exc()}")
        outputs = {}
        error = {"type": type(exc).__name__, "message": str(exc)}
    total = time.perf_counter() - started
    return {
        "job_id": job_id if isinstance(job_id, str) else "",
        "op": op if isinstance(op, str) else "",
        "status": "ok" if error is None else "error",
        "outputs": outputs,
        "timings_s": {"total": total if math.isfinite(total) else 0.0},
        "peak_memory_mb": _peak_memory_mb(),
        "warnings": warnings,
        "error": error,
    }


def handle_line(raw, output_root):
    """Process one input line. Return False when the worker must stop."""
    if not raw.strip():
        return True
    try:
        request = json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError) as exc:
        _log(f"ignored a line that is not valid UTF-8 JSON: {exc}")
        return True
    if not isinstance(request, dict):
        _log("ignored a request that is not a JSON object")
        return True
    if request.get("op") == "shutdown":
        _log("shutdown requested")
        return False
    path, reason = usable_result_path(request.get("result_path"), output_root)
    if path is None:
        _log(f"rejected request, nothing written: {reason}")
        return True
    result = run_job(request)
    try:
        write_result(path, result)
    except (TypeError, ValueError) as exc:  # outputs that cannot become JSON
        result.update(
            status="error",
            outputs={},
            error={"type": type(exc).__name__, "message": f"result is not valid JSON: {exc}"},
        )
        try:
            write_result(path, result)
        except (OSError, TypeError, ValueError):
            _log(f"could not write the result:\n{traceback.format_exc()}")
    except OSError:
        _log(f"could not write the result:\n{traceback.format_exc()}")
    return True


def main(argv):
    own = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser(prog="worker.py")
    parser.add_argument("--output-root", required=True)
    args = parser.parse_args(own)
    if not os.path.isabs(args.output_root) or not os.path.isdir(args.output_root):
        parser.error("--output-root must be an existing absolute folder")
    output_root = os.path.realpath(args.output_root)
    _log(f"ready, output root: {output_root}")
    for raw in iter(sys.stdin.buffer.readline, b""):
        keep_running = handle_line(raw, output_root)
        sys.stdout.flush()
        if not keep_running:
            break
    else:
        _log("end of input")


if __name__ == "__main__":
    main(sys.argv)
