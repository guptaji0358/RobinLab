"""Render or export validated specs: from the cache, else in one shared worker.

No bpy. Contract: scripts/docs/ENGINE3D.md, "Output cache" and "Several specs".
"""

import os
import time

from . import cache, deliver
from .spec import asset_paths
from .worker_client import (
    DEFAULT_OUTPUT_ROOT, WorkerClient, WorkerStartError, resolve_blender)


def _failed(operation, kind, message):
    return {"op": operation, "status": "error", "outputs": {}, "warnings": [],
            "error": {"type": kind, "message": message}}


class Maker:
    """Runs jobs of one operation. Blender starts only for the first miss."""

    def __init__(self, operation, extension, *, timeout, draco=True,
                 use_cache=True, output_root=None):
        self.operation = operation
        self.extension = extension
        self.timeout = timeout
        self.draco = draco
        self.use_cache = use_cache
        self.output_root = os.path.realpath(output_root or DEFAULT_OUTPUT_ROOT)
        self.cache = cache.Cache(self.output_root)
        self._worker = None
        self._start_failure = None

    def __enter__(self):
        return self

    def __exit__(self, *_exception):
        if self._worker is not None:
            self._worker.stop()
            self._worker = None

    def make(self, path, check, output=None):
        """Return ``(job, exit_code)`` for a spec that passed ``check``.

        ``check`` is the validation result with ``assets``, the file records of
        the spec. ``job["cache"]`` is ``hit``, ``miss`` or ``off``.
        """
        spec_path = os.path.abspath(path)
        if output:
            folder = os.path.dirname(spec_path)
            inputs = [spec_path, *(os.path.join(folder, relative)
                                   for relative in asset_paths(check.spec))]
            problem = deliver.output_problem(
                output, self.extension, inputs, resolve_blender().parent)
            if problem:
                return _failed(self.operation, "bad_output", problem), 2
        export = self.operation == "export"
        target = str(deliver.default_path(
            self.output_root, check.spec, check.spec_hash, self.extension,
            "-plain" if export and not self.draco else ""))
        notes = []
        entry = made_by = None
        if self.use_cache:
            try:
                made_by = cache.fingerprint(resolve_blender())
            except OSError as exc:  # no Blender: the worker reports it below
                notes.append(f"the cache was not used: {exc}")
        if made_by is not None:
            assets = {name: record["sha256"]
                      for name, record in check.assets.items()}
            options = {"draco": self.draco} if export else {}
            entry = cache.key(self.operation, check.spec_hash, assets, options,
                              made_by)
            started = time.perf_counter()
            try:
                job, reason = self.cache.fetch(entry, self.extension, target)
            except OSError as exc:
                job, reason = None, f"the cached output could not be copied: {exc}"
            if job is not None:
                job.update(cache="hit",
                           timings_s={"total": time.perf_counter() - started})
                return self._deliver(job, output)
            if reason:
                notes.append(reason)
        job, code = self._submit(spec_path, target)
        job["cache"] = "off" if entry is None else "miss"
        if code == 0 and entry is not None:
            problem = self._changed(job, check, assets, made_by)
            if problem is None:
                try:
                    self.cache.store(entry, self.extension, job)
                except OSError as exc:
                    problem = str(exc)
            if problem:
                notes.append(f"the output was not cached: {problem}")
        job["warnings"] = job["warnings"] + notes
        return self._deliver(job, output) if code == 0 else (job, code)

    def _changed(self, job, check, assets, made_by):
        """Why the job may not match its cache key, or ``None``."""
        used = {name: record["sha256"]
                for name, record in job["outputs"]["textures"].items()}
        if job["outputs"]["spec_hash"] != check.spec_hash or used != assets:
            return "an input file changed during the job"
        try:
            if cache.fingerprint(resolve_blender()) != made_by:
                return "the engine or Blender changed during the job"
        except OSError as exc:
            return str(exc)
        return None

    def _submit(self, spec_path, target):
        if self._start_failure is None and self._worker is None:
            worker = WorkerClient(self.output_root)
            try:
                worker.start()
            except WorkerStartError as exc:
                self._start_failure = exc.result
            else:
                self._worker = worker
        if self._start_failure is not None:  # not tried again for later specs
            return dict(self._start_failure, op=self.operation), 2
        params = {"spec_path": spec_path, "output_path": target}
        if self.operation == "export":
            params["draco"] = self.draco
        job = self._worker.submit(self.operation, params, timeout=self.timeout)
        return job, 0 if job["status"] == "ok" else 1

    def _deliver(self, job, output):
        """Copy a finished output to the place that was asked for."""
        if output:
            made = job["outputs"]["output"]
            try:
                deliver.copy_atomic(made["path"], output)
            except OSError as exc:
                return _failed(
                    self.operation, "bad_output",
                    f"could not copy to {output}: {exc}; the file is at "
                    f"{made['path']}"), 2
            made["path"] = os.path.abspath(output)
        return job, 0
