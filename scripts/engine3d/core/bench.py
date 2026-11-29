"""Benchmark harness: time whole command-line runs of the benchmark scenes.

No bpy. Contract: scripts/docs/ENGINE3D.md, "Benchmarks". One sample is the wall
time of one ``cli.py`` process, which is what a person waits for. Warm-up rounds
are recorded but left out of the summary. Scenes take turns inside each round, so
a slow period of the machine is spread over all of them. A failed run is kept
and counted, never dropped.

Modes: ``cold`` runs one command per scene without the cache; ``cached`` runs one
command per scene with it (the warm-up round fills it); ``batch`` runs one
command per operation for all scenes, without the cache.
"""

import hashlib
import json
import os
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
BENCHMARKS = ENGINE / "benchmarks"
OPERATIONS = ("render", "export")
MODES = {"cold": ("--no-cache",), "cached": (), "batch": ("--no-cache",)}
ALL = "all scenes"
_EXTENSIONS = {"render": ".png", "export": ".glb"}
_LOAD_SAMPLE_S = 1.0


def default_specs():
    return sorted(BENCHMARKS.glob("*.scene.json"))


def system_load():
    """CPU busy share over one second and free memory; ``None`` if unknown."""
    busy = free = None
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

        def times():
            values = [wintypes.FILETIME() for _ in range(3)]
            if not kernel32.GetSystemTimes(*map(ctypes.byref, values)):
                raise OSError("GetSystemTimes failed")
            return [(v.dwHighDateTime << 32) | v.dwLowDateTime for v in values]

        class Memory(ctypes.Structure):
            _fields_ = [("length", wintypes.DWORD), ("load", wintypes.DWORD)] + [
                (name, ctypes.c_ulonglong) for name in (
                    "total", "available", "page_total", "page_available",
                    "virtual_total", "virtual_available", "extended")]

        try:
            before = times()
            time.sleep(_LOAD_SAMPLE_S)
            idle, kernel, user = (b - a for a, b in zip(before, times()))
            if kernel + user:  # kernel time includes idle time
                busy = round(100 * (1 - idle / (kernel + user)), 1)
            memory = Memory(length=ctypes.sizeof(Memory))
            if kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
                free = round(memory.available / 1024 ** 2)
        except OSError:
            pass
    return {"cpu_busy_percent": busy, "free_memory_mb": free}


def content_hash(path):
    """SHA-256 of what a file shows; ``None`` if there is no file.

    For a PNG only the header and pixel chunks count: Blender also stores the
    date and the render time in text chunks, which differ on every run.
    """
    try:
        data = Path(path).read_bytes()
    except OSError:
        return None
    if data.startswith(b"\x89PNG"):
        position, kept = 8, []
        while position + 12 <= len(data):
            end = position + 12 + int.from_bytes(data[position:position + 4], "big")
            if data[position + 4:position + 8] in (b"IHDR", b"IDAT"):
                kept.append(data[position:end])
            position = end
        data = b"".join(kept)
    return hashlib.sha256(data).hexdigest()


def run_cli(arguments, timeout):
    """Run ``cli.py`` once; return wall seconds, exit code and its JSON lines."""
    command = [sys.executable, str(ENGINE / "cli.py"), *map(str, arguments)]
    started = time.perf_counter()
    try:
        done = subprocess.run(command, capture_output=True, text=True,
                              encoding="utf-8", errors="replace",
                              timeout=timeout)
    except subprocess.TimeoutExpired:
        return time.perf_counter() - started, None, [], "timeout"
    seconds = time.perf_counter() - started
    jobs = []
    for line in done.stdout.splitlines():
        try:
            jobs.append(json.loads(line))
        except ValueError:
            pass
    return seconds, done.returncode, jobs, done.stderr[-2000:]


def job_record(job):
    outputs = job.get("outputs") or {}
    error = job.get("error")
    return {
        "status": job.get("status"),
        "error": error["type"] if error else None,
        "cache": job.get("cache"),
        "worker_seconds": (job.get("timings_s") or {}).get("total"),
        "seconds": outputs.get("seconds"),
        "peak_memory_mb": job.get("peak_memory_mb"),
        "bytes": (outputs.get("output") or {}).get("bytes"),
        "sha256": (outputs.get("output") or {}).get("sha256"),
        "spec_hash": outputs.get("spec_hash"),
    }


def single(spec, operation, work, extra=(), timeout=1800):
    """One sample: one command for one scene."""
    target = Path(work) / f"{spec.stem}{_EXTENSIONS[operation]}"
    target.unlink(missing_ok=True)  # never measure an earlier file
    load = system_load()
    seconds, code, jobs, stderr = run_cli(
        [operation, spec, "--output", target, "--json", *extra], timeout)
    sample = {"scene": spec.name, "operation": operation, "wall_s": seconds,
              "exit_code": code, "load": load,
              "jobs": [job_record(job) for job in jobs],
              "content": {spec.name: content_hash(target)}}
    if code != 0:
        sample["stderr"] = stderr
    return sample


def together(specs, operation, extra=(), timeout=1800):
    """One sample: one command for every scene."""
    load = system_load()
    seconds, code, jobs, stderr = run_cli(
        [operation, *specs, "--json", *extra], timeout * len(specs))
    content = {}
    for job in jobs:
        if job.get("status") == "ok":
            content[Path(job["spec"]).name] = content_hash(
                job["outputs"]["output"]["path"])
    if code == 0 and len(content) != len(specs):
        code, stderr = -1, "not every scene has a successful result"
    sample = {"scene": ALL, "operation": operation, "wall_s": seconds,
              "exit_code": code, "load": load,
              "jobs": [job_record(job) for job in jobs], "content": content}
    if code != 0:
        sample["stderr"] = stderr
    return sample


def summarise(samples):
    """Median and range of the successful, counted samples of each case."""
    cases = {}
    for sample in samples:
        key = f"{sample['scene']} {sample['operation']}"
        case = cases.setdefault(key, {"good": [], "failed": 0})
        if sample["exit_code"] != 0:
            case["failed"] += 1
        elif not sample["warmup"]:
            case["good"].append(sample)
    summary = {}
    for key, case in cases.items():
        walls = [sample["wall_s"] for sample in case["good"]]
        entry = {"runs": len(walls), "failed": case["failed"]}
        if walls:
            median = statistics.median(walls)
            jobs = [job for sample in case["good"] for job in sample["jobs"]]
            entry.update(
                median_s=median, min_s=min(walls), max_s=max(walls),
                spread=(max(walls) - min(walls)) / median,
                peak_memory_mb=max(
                    (job["peak_memory_mb"] or 0 for job in jobs), default=0),
                different_outputs=len({
                    value for sample in case["good"]
                    for value in sample["content"].values()}))
            for name in ("build", "render", "export"):
                values = [job["seconds"][name] for job in jobs
                          if job["seconds"] and name in job["seconds"]]
                if values:
                    entry[f"{name}_s"] = statistics.median(values)
            busy = [s["load"]["cpu_busy_percent"] for s in case["good"]
                    if s["load"]["cpu_busy_percent"] is not None]
            if busy:
                entry["cpu_busy_percent"] = statistics.median(busy)
        summary[key] = entry
    return summary


def environment():
    def git(*arguments):
        try:
            return subprocess.run(
                ["git", "-C", str(ENGINE), *arguments], capture_output=True,
                text=True, timeout=30).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return None

    return {
        "date": time.strftime("%Y-%m-%d %H:%M:%S"),
        "platform": platform.platform(),
        "processor": platform.processor(),
        "logical_processors": os.cpu_count(),
        "python": platform.python_version(),
        "git_head": git("rev-parse", "HEAD"),
        "git_changes": git("status", "--short", "--", "."),
    }


def run(output_root, label, runs=5, warmup=1, specs=None, mode="cold",
        report=print):
    """Measure every scene and operation and write ``bench/<label>.json``."""
    specs = [Path(p).resolve() for p in (specs or default_specs())]
    folder = Path(output_root) / "bench"
    work = folder / "work" / label
    work.mkdir(parents=True, exist_ok=True)
    target = folder / f"{label}.json"
    result = {"label": label, "runs": runs, "warmup": warmup,
              "mode": mode, "environment": environment(),
              "samples": [], "summary": {}}
    for number in range(warmup + runs):
        for spec in [None] if mode == "batch" else specs:
            for operation in OPERATIONS:
                if spec is None:
                    sample = together(specs, operation, MODES[mode])
                else:
                    sample = single(spec, operation, work, MODES[mode])
                    hits = {job["cache"] for job in sample["jobs"]}
                    if (mode == "cached" and number >= warmup
                            and sample["exit_code"] == 0 and hits != {"hit"}):
                        sample.update(exit_code=-1,
                                      stderr="expected a cache hit")
                sample.update(round=number, warmup=number < warmup)
                result["samples"].append(sample)
                result["summary"] = summarise(result["samples"])
                # Written after every sample, so an interrupted run keeps them.
                target.write_text(json.dumps(result, indent=1),
                                  encoding="utf-8")
                report(f"round {number} {sample['scene']} {operation}: "
                       f"{sample['wall_s']:.2f} s, exit {sample['exit_code']}")
    return target, result


def table(result):
    """The summary of one run as Markdown."""
    lines = ["| Case | Runs | Failed | Median s | Min - max s | Peak MiB |",
             "| --- | --- | --- | --- | --- | --- |"]
    for key, entry in result["summary"].items():
        if "median_s" in entry:
            numbers = (f"{entry['median_s']:.2f} | {entry['min_s']:.2f} - "
                       f"{entry['max_s']:.2f} | {entry['peak_memory_mb']:.0f}")
        else:
            numbers = "- | - | -"
        lines.append(f"| {key} | {entry['runs']} | {entry['failed']} | {numbers} |")
    return "\n".join(lines)


def comparison(before, after):
    """Median times of two runs side by side as Markdown."""
    lines = [f"| Case | {before['label']} s | {after['label']} s | "
             "Times faster | Same output |",
             "| --- | --- | --- | --- | --- |"]
    for key, old in before["summary"].items():
        new = after["summary"].get(key, {})
        if "median_s" not in old or "median_s" not in new:
            lines.append(f"| {key} | - | - | - | - |")
            continue

        def hashes(result):
            return {value for sample in result["samples"]
                    if f"{sample['scene']} {sample['operation']}" == key
                    for value in sample["content"].values()}

        same = "yes" if hashes(before) == hashes(after) else "no"
        lines.append(
            f"| {key} | {old['median_s']:.2f} | {new['median_s']:.2f} | "
            f"{old['median_s'] / new['median_s']:.1f} | {same} |")
    return "\n".join(lines)


def batch_comparison(single_runs, batch):
    """One command per scene against one command for all, per counted round."""
    lines = [f"| Case | {single_runs['label']} sum s | {batch['label']} s | "
             "Times faster | Same output |",
             "| --- | --- | --- | --- | --- |"]
    for operation in OPERATIONS:
        def counted(result):
            return [s for s in result["samples"]
                    if s["operation"] == operation and not s["warmup"]
                    and s["exit_code"] == 0]

        rounds = {}
        for sample in counted(single_runs):
            rounds.setdefault(sample["round"], []).append(sample["wall_s"])
        scenes = max((len(walls) for walls in rounds.values()), default=0)
        sums = [sum(w) for w in rounds.values() if len(w) == scenes]
        walls = [s["wall_s"] for s in counted(batch)]
        if not sums or not walls:
            lines.append(f"| {operation} | - | - | - | - |")
            continue

        def shown(result):
            return {(name, value) for s in counted(result)
                    for name, value in s["content"].items()}

        before, after = statistics.median(sums), statistics.median(walls)
        same = "yes" if shown(single_runs) == shown(batch) else "no"
        lines.append(f"| {operation}, {scenes} scenes | {before:.2f} | "
                     f"{after:.2f} | {before / after:.1f} | {same} |")
    return "\n".join(lines)


def load(output_root, label):
    path = Path(output_root) / "bench" / f"{label}.json"
    return json.loads(path.read_text(encoding="utf-8"))
