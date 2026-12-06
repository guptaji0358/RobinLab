"""Mirror the bucket's ``.blend`` files onto the website.

No bpy. Contract: scripts/docs/ENGINE3D.md, "Models from the bucket".
"""

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

from . import glb, publish
from .process_tree import ProcessTree
from .worker_client import (
    DEFAULT_OUTPUT_ROOT, build_environment, resolve_blender, worker_folders)

BUCKET = "robinlabdev/robinvault"
PREFIX = "3D-Model"
SCRIPT = Path(__file__).resolve().parents[1] / "blender" / "blend.py"
_SOURCES = (Path(__file__), Path(publish.__file__), SCRIPT)


class SyncError(Exception):
    """A listing, download or Blender run that failed."""


def slug_of(path):
    """The web name of a bucket file: its file name, made into an id."""
    stem = Path(path).stem.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")
    if not slug[:1].isalpha():
        slug = f"model-{slug}".strip("-")
    return slug[:64].rstrip("-")


def pipeline_hash():
    """Changes when the code that makes the web files changes."""
    digest = hashlib.sha256()
    for path in _SOURCES:
        digest.update(path.read_bytes().replace(b"\r\n", b"\n"))
    return digest.hexdigest()[:16]


def _hf(*arguments, timeout):
    program = shutil.which("hf")
    if program is None:
        raise SyncError("the 'hf' command was not found; install huggingface_hub")
    try:
        done = subprocess.run(
            [program, *arguments], capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise SyncError(f"hf did not finish in {timeout} s") from exc
    if done.returncode:
        raise SyncError(f"hf failed: {done.stderr.strip()[-500:]}")
    return done.stdout


def list_remote():
    """The ``.blend`` files under the bucket folder, sorted by path."""
    text = _hf("buckets", "list", f"{BUCKET}/{PREFIX}", "-R",
               "--format", "json", timeout=120)
    try:
        files = [
            {"path": item["path"], "size": item["size"],
             "hash": item.get("xet_hash") or item.get("mtime")}
            for item in json.loads(text)
            if item.get("type") == "file"
            and item["path"].lower().endswith(".blend")]
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise SyncError(f"cannot read the bucket listing: {exc}") from exc
    return sorted(files, key=lambda item: item["path"])


def download(remote, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    _hf("buckets", "cp", f"hf://buckets/{BUCKET}/{remote['path']}",
        str(target), timeout=1800)
    if target.stat().st_size != remote["size"]:
        raise SyncError("the downloaded file has the wrong size")


def make(blend, folder, timeout, output_root=DEFAULT_OUTPUT_ROOT):
    """Run Blender on one file and return its checked result."""
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for path in worker_folders(output_root).values():
        path.mkdir(parents=True, exist_ok=True)
    command = [
        str(resolve_blender()), "--background", "--factory-startup",
        # Before the file: its scripts and drivers must never run.
        "--disable-autoexec", str(blend), "--python-use-system-env",
        "--python-exit-code", "1", "--python", str(SCRIPT),
        "--", "--out", str(folder)]
    log = folder / "blender.log"
    with open(log, "wb") as stream:
        try:
            tree = ProcessTree(
                command, env=build_environment(output_root), stdout=stream,
                stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
        except OSError as exc:
            raise SyncError(f"Blender could not start: {exc}") from exc
        try:
            tree.process.wait(timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            raise SyncError(f"Blender did not finish in {timeout:g} s") from exc
        finally:
            tree.kill()
    try:
        result = json.loads((folder / "result.json").read_text("utf-8"))
    except (OSError, ValueError) as exc:
        raise SyncError(f"Blender left no result; see {log}") from exc
    if result.get("status") != "ok":
        raise SyncError(result.get("error") or f"Blender failed; see {log}")
    errors, _summary = glb.check((folder / "model.glb").read_bytes(), draco=True)
    if errors:
        raise SyncError("the exported model failed its check: "
                        + "; ".join(errors[:5]))
    if (folder / "poster.jpg").read_bytes()[:2] != b"\xff\xd8":
        raise SyncError("the rendered image is not a JPEG")
    return result


def sync(dest=publish.DEFAULT_DEST, *, force=False, prune=False, timeout=3600,
         report=print, output_root=DEFAULT_OUTPUT_ROOT):
    """Publish new and changed ``.blend`` files. Returns the number of failures.

    A model already made from the same file by the same code is left alone. A
    published model whose file left the bucket is removed only with ``prune``.
    """
    dest = Path(dest)
    remote = list_remote()
    work = Path(output_root) / "blend"
    pipeline = pipeline_hash()
    published = {item["slug"]: item
                 for item in publish.load_manifest(dest)["models"]}
    failures, seen = 0, {}
    for item in remote:
        path = item["path"]
        slug = slug_of(path)
        if not slug or slug in seen:
            report(f"error: {path}: its name clashes with {seen.get(slug)}; "
                   "rename it")
            failures += 1
            continue
        seen[slug] = path
        source = {**item, "pipeline": pipeline}
        known = published.get(slug)
        if known is not None and "source" not in known:
            report(f"error: {path}: a spec model is already called {slug}")
            failures += 1
            continue
        if (not force and known and known["source"] == source
                and all((dest / known[key]).is_file()
                        for key in ("model", "poster"))):
            report(f"unchanged: {slug}")
            continue
        try:
            blend = work / slug / f"{slug}.blend"
            report(f"downloading: {path} ({item['size']} bytes)")
            download(item, blend)
            report(f"rendering and exporting: {slug}")
            made = make(blend, work / slug / "web", timeout, output_root)
            details = {key: made[key] for key in (
                "width", "height", "orbit", "target", "radius", "fov", "tone",
                "background", "clip")}
            entry = publish.add(
                slug, Path(path).stem, work / slug / "web" / "model.glb",
                work / slug / "web" / "poster.jpg",
                {**details, "source": source}, dest)
        except (SyncError, publish.PublishError, OSError) as exc:
            report(f"error: {path}: {exc}")
            failures += 1
            continue
        report(f"published: {slug} ({entry['bytes']} bytes)")
        for warning in made["warnings"]:
            report(f"warning: {slug}: {warning}")
    for slug, known in published.items():
        if "source" in known and slug not in seen:
            if prune:
                publish.remove(slug, dest)
                report(f"removed: {slug}")
            else:
                report(f"no longer in the bucket: {slug} (--prune removes it)")
    return failures
