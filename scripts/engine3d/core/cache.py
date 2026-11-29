"""Reuse an earlier render or export when nothing it depends on has changed.

No bpy. Contract: scripts/docs/ENGINE3D.md, "Output cache". An entry is two
files in ``<root>/cache``: the output and a record of the job that made it. Only
successful jobs are stored, and an entry whose output no longer matches its
recorded SHA-256 is ignored.

The key covers the normalised spec, the content of every file the spec names,
the operation and its options, the engine's own source and the Blender
executable. It does **not** cover the graphics driver, the operating system or
Blender's other files.
"""

import copy
import hashlib
import json
import os
import tempfile
from pathlib import Path

from . import deliver

FORMAT = 1
ENGINE = Path(__file__).resolve().parents[1]
_SOURCES = ("blender/*.py", "core/*.py")


def _file_hash(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fingerprint(blender, engine=ENGINE):
    """What produced an output, apart from its inputs. Raises ``OSError``."""
    source = hashlib.sha256()
    for pattern in _SOURCES:
        for path in sorted(Path(engine).glob(pattern)):
            name = path.relative_to(engine).as_posix()
            source.update(f"{name}\0{_file_hash(path)}\n".encode("utf-8"))
    information = os.stat(blender)
    return {
        "engine": source.hexdigest(),
        "blender": {
            "path": os.path.normcase(os.path.realpath(blender)),
            "bytes": information.st_size,
            "modified_ns": information.st_mtime_ns,
        },
    }


def key(operation, spec_hash, assets, options, made_by):
    """``assets`` maps each path written in the spec to its SHA-256."""
    text = json.dumps(
        {"format": FORMAT, "operation": operation, "spec_hash": spec_hash,
         "assets": assets, "options": options, "made_by": made_by},
        sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class Cache:
    def __init__(self, output_root):
        self.folder = Path(output_root) / "cache"

    def _paths(self, entry, extension):
        folder = self.folder / entry[:2]
        return folder / f"{entry}.json", folder / f"{entry}{extension}"

    def fetch(self, entry, extension, target):
        """Copy a stored output to ``target``.

        Returns ``(job, None)`` on a hit, ``(None, None)`` when there is no
        entry and ``(None, reason)`` when an entry cannot be used. Raises
        ``OSError`` only if ``target`` cannot be written.
        """
        record_path, output_path = self._paths(entry, extension)
        if not record_path.exists():
            return None, None
        try:
            job = json.loads(record_path.read_text(encoding="utf-8"))
            expected = job["outputs"]["output"]["sha256"]
            if job["status"] != "ok" or not isinstance(job["warnings"], list):
                raise ValueError("not a record of a successful job")
            if _file_hash(output_path) != expected:
                raise ValueError("the stored output has changed")
        except (OSError, ValueError, KeyError, TypeError) as exc:
            return None, f"a damaged cache entry was ignored: {exc}"
        deliver.copy_atomic(output_path, target)
        job["outputs"]["output"]["path"] = os.path.abspath(target)
        return job, None

    def store(self, entry, extension, job):
        """Keep the output of a successful job. Raises ``OSError``."""
        record_path, output_path = self._paths(entry, extension)
        record = copy.deepcopy(job)
        record["warnings"] = [w for w in record["warnings"]
                              if not w.startswith("worker restarted")]
        outputs = record["outputs"]
        deliver.copy_atomic(outputs["output"]["path"], output_path)
        if _file_hash(output_path) != outputs["output"]["sha256"]:
            os.remove(output_path)
            raise OSError("the output changed before it could be stored")
        outputs["made_in_s"] = outputs.get("seconds", {})
        outputs["seconds"] = {}  # a later hit spends no build or render time
        record["peak_memory_mb"] = 0.0
        # The record is written last: without it there is no entry.
        record_path.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(
            prefix=".partial-", suffix=".tmp", dir=record_path.parent)
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as stream:
                json.dump(record, stream)
            os.replace(temporary, record_path)
        finally:
            if os.path.exists(temporary):
                os.remove(temporary)
