"""RobinLab 3D Engine command line.

    python scripts/engine3d/cli.py validate <spec.json> [--json]
    python scripts/engine3d/cli.py build <spec.json> [--json] [--timeout S]
    python scripts/engine3d/cli.py render <spec.json>... [--output F.png]
                                          [--no-cache] [...]
    python scripts/engine3d/cli.py export <spec.json>... [--output F.glb]
                                          [--no-draco] [--no-cache] [...]
    python scripts/engine3d/cli.py publish <spec.json>... [--title T] [--dest DIR]
    python scripts/engine3d/cli.py sync [--force] [--prune] [--dest DIR]
    python scripts/engine3d/cli.py bench (--label NAME [...] | --compare A B)

Several specs share one Blender process; --output needs exactly one spec, and
--json then prints one object per line. The exit code is the highest of them.

validate: exit code 0 valid, 1 invalid spec or texture, 2 usage error or
unreadable file. build, render, export: 0 done, 1 invalid spec or texture, or
the job failed, 2 usage error, unreadable file, unusable output path, or the
worker could not start. publish uses the same codes and also gives 1 for a model
over the web budget. sync publishes the bucket's .blend files; it gives 1 if any
file failed and 2 if the bucket cannot be listed.
"""

import argparse
import json
import os
import re
import sys

_SCRIPTS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Keep bytecode in <repo>/out/ instead of __pycache__ folders beside the sources.
sys.pycache_prefix = sys.pycache_prefix or os.path.join(
    os.path.dirname(_SCRIPTS), "out", "engine3d", "pycache")
sys.path.insert(0, _SCRIPTS)

from engine3d.core import bench  # noqa: E402
from engine3d.core import publish as web  # noqa: E402
from engine3d.core import sync as bucket  # noqa: E402
from engine3d.core.assets import check_textures  # noqa: E402
from engine3d.core.jobs import Maker  # noqa: E402
from engine3d.core.spec import validate_file  # noqa: E402
from engine3d.core.worker_client import (  # noqa: E402
    DEFAULT_OUTPUT_ROOT, WorkerClient, WorkerStartError)


def _parser():
    parser = argparse.ArgumentParser(
        prog="cli.py", description="RobinLab 3D Engine", allow_abbrev=False)
    commands = parser.add_subparsers(dest="command", required=True)
    validate = commands.add_parser(
        "validate", help="check a scene spec", allow_abbrev=False)
    validate.add_argument("spec", help="path to a scene spec JSON file")
    validate.add_argument("--json", action="store_true",
                          help="print the result as JSON")
    build = commands.add_parser(
        "build", help="build the scene in Blender and describe it",
        allow_abbrev=False)
    build.add_argument("spec", help="path to a scene spec JSON file")
    build.add_argument("--json", action="store_true",
                       help="print the whole job result as JSON")
    build.add_argument("--timeout", type=_seconds, default=300.0,
                       help="seconds allowed for the build (default 300)")
    for name, extension, timeout, text in (
            ("render", ".png", 3600.0, "render a still image (PNG)"),
            ("export", ".glb", 600.0, "export a checked GLB model")):
        command = commands.add_parser(name, help=text, allow_abbrev=False)
        command.add_argument("specs", nargs="+", metavar="spec",
                             help="paths to scene spec JSON files")
        command.add_argument("--no-cache", action="store_true",
                             help="neither reuse nor store an output")
        command.add_argument("--output", help=f"where to write the {extension}")
        command.add_argument("--json", action="store_true",
                             help="print the whole job result as JSON")
        command.add_argument(
            "--timeout", type=_seconds, default=timeout,
            help=f"seconds allowed for each job (default {timeout:g})")
        command.set_defaults(extension=extension)
        if name == "export":
            command.add_argument("--no-draco", action="store_true",
                                 help="do not compress the meshes")
    put = commands.add_parser(
        "publish", help="export, render a fallback image and add to the website",
        allow_abbrev=False)
    put.add_argument("specs", nargs="+", metavar="spec",
                     help="paths to scene spec JSON files")
    put.add_argument("--title", help="name shown on the page (one spec only)")
    put.add_argument("--dest", default=str(web.DEFAULT_DEST),
                     help="web folder (default scripts/root/assets/3d)")
    put.add_argument("--timeout", type=_seconds, default=3600.0,
                     help="seconds allowed for each job (default 3600)")
    mirror = commands.add_parser(
        "sync", help="publish the .blend files in the bucket folder 3D-Model",
        allow_abbrev=False)
    mirror.add_argument("--force", action="store_true",
                        help="remake unchanged models too")
    mirror.add_argument("--prune", action="store_true",
                        help="remove models whose file left the bucket")
    mirror.add_argument("--dest", default=str(web.DEFAULT_DEST),
                        help="web folder (default scripts/root/assets/3d)")
    mirror.add_argument("--timeout", type=_seconds, default=3600.0,
                        help="seconds allowed for each file (default 3600)")
    measure = commands.add_parser(
        "bench", help="time the benchmark scenes", allow_abbrev=False)
    action = measure.add_mutually_exclusive_group(required=True)
    action.add_argument("--label", type=_label,
                        help="measure and save under this name")
    action.add_argument("--compare", nargs=2, type=_label,
                        metavar=("BEFORE", "AFTER"),
                        help="compare two saved measurements")
    measure.add_argument("--runs", type=_count, default=5,
                         help="counted rounds (default 5)")
    measure.add_argument("--warmup", type=int, choices=range(0, 6), default=1,
                         help="rounds left out first (default 1)")
    measure.add_argument("--mode", choices=sorted(bench.MODES), default="cold",
                         help="what to measure (default cold)")
    measure.add_argument("specs", nargs="*",
                         help="scene specs (default: the five benchmarks)")
    return parser


def _label(text):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", text):
        raise argparse.ArgumentTypeError(
            "use 1 to 64 letters, digits, '_' or '-'")
    return text


def _count(text):
    value = int(text)
    if not 1 <= value <= 100:
        raise argparse.ArgumentTypeError("must be from 1 to 100")
    return value


def _bench(args):
    root = DEFAULT_OUTPUT_ROOT
    if args.compare:
        try:
            before, after = (bench.load(root, name) for name in args.compare)
        except (OSError, ValueError) as exc:
            print(f"error: cannot read a measurement: {exc}", file=sys.stderr)
            return 2
        compare = (bench.batch_comparison if after.get("mode") == "batch"
                   else bench.comparison)
        print(compare(before, after))
        return 0
    if (root / "bench" / f"{args.label}.json").exists():
        print(f"error: {args.label} was already measured; choose another label",
              file=sys.stderr)
        return 2
    target, result = bench.run(
        root, args.label, args.runs, args.warmup, args.specs, args.mode,
        report=lambda line: print(line, flush=True))
    print(bench.table(result))
    print(f"saved: {target}")
    return 1 if any(s["exit_code"] != 0 for s in result["samples"]) else 0


def _seconds(text):
    value = float(text)
    if not 0 < value <= 86400:
        raise argparse.ArgumentTypeError("must be above 0 and at most 86400")
    return value


def _check(path):
    """Validate the spec file and, if it is valid, its texture files."""
    result = validate_file(path)
    if result.valid:
        folder = os.path.dirname(os.path.abspath(path))
        result.assets, errors = check_textures(result.spec, folder)
        if errors:
            result.valid, result.errors, result.spec_hash = False, errors, None
    return result


def _build(args):
    try:
        with WorkerClient() as worker:
            job = worker.submit(
                "build", {"spec_path": os.path.abspath(args.spec)},
                timeout=args.timeout)
    except WorkerStartError as exc:
        job, code = exc.result, 2
    else:
        code = 0 if job["status"] == "ok" else 1
    if args.json:
        print(json.dumps(job))
    elif job["status"] == "ok":
        outputs = job["outputs"]
        totals = outputs["scene"]["totals"]
        print(f"built: {args.spec}\nspec_hash: {outputs['spec_hash']}")
        print(", ".join(f"{name}: {count}" for name, count in totals.items()))
        print(f"textures: {len(outputs['textures'])}, "
              f"seconds: {job['timings_s']['total']:.2f}")
        for warning in job["warnings"]:
            print(f"warning: {warning}")
    else:
        error = job["error"]
        print(f"error: {error['type']}: {error['message']}", file=sys.stderr)
    return code


def _refused(args, kind, message, extra=None):
    if args.json:
        print(json.dumps({**(extra or {}), "status": "error", "outputs": {},
                          "error": {"type": kind, "message": message}}))
    else:
        print(f"error: {kind}: {message}", file=sys.stderr)


def _invalid(args, path, check):
    """Report a spec that cannot be used by ``build``, ``render`` or ``export``."""
    kind = "unreadable" if check.unreadable else "invalid_spec"
    message = "; ".join(f"{e.path}: {e.message}" for e in check.errors[:20])
    if args.json:
        _refused(args, kind, message, {"spec": path})
    elif check.unreadable:
        print(f"error: {path}: {check.errors[0].message}", file=sys.stderr)
    else:
        print(f"invalid: {path}: {len(check.errors)} error(s)")
        print("\n".join(f"  {e.path}: {e.message}" for e in check.errors))
    return 2 if check.unreadable else 1


def _report(args, path, job, code):
    if args.json:
        print(json.dumps({**job, "spec": path}), flush=True)
    elif code == 0:
        output = job["outputs"]["output"]
        seconds = job["outputs"]["seconds"]
        reused = " (from the cache)" if job["cache"] == "hit" else ""
        print(f"{args.command}ed: {output['path']}{reused}")
        print(f"spec_hash: {job['outputs']['spec_hash']}")
        print(", ".join([f"bytes: {output['bytes']}"] + [
            f"{name} seconds: {value:.2f}" for name, value in seconds.items()]))
        for warning in job["warnings"]:
            print(f"warning: {warning}", flush=True)
    else:
        error = job["error"]
        print(f"error: {path}: {error['type']}: {error['message']}",
              file=sys.stderr, flush=True)


def _make(args):
    """Run ``render`` or ``export`` for each spec; a failure stops only its own."""
    if args.output and len(args.specs) > 1:
        _refused(args, "bad_output", "--output needs exactly one spec")
        return 2
    worst = 0
    with Maker(args.command, args.extension, timeout=args.timeout,
               draco=not getattr(args, "no_draco", False),
               use_cache=not args.no_cache) as maker:
        for path in args.specs:
            check = _check(path)
            if check.valid:
                job, code = maker.make(path, check, args.output)
                _report(args, path, job, code)
            else:
                code = _invalid(args, path, check)
            worst = max(worst, code)
    return worst


def _publish(args):
    """Export and render each spec, then list both in the web manifest."""
    if args.title and len(args.specs) > 1:
        print("error: --title needs exactly one spec", file=sys.stderr)
        return 2
    worst = 0
    with Maker("export", ".glb", timeout=args.timeout) as export,             Maker("render", ".png", timeout=args.timeout) as render:
        for path in args.specs:
            check = _check(path)
            if not check.valid:
                worst = max(worst, _invalid(args, path, check))
                continue
            made = []
            for maker in (export, render):
                job, code = maker.make(path, check)
                if code:
                    error = job["error"]
                    print(f"error: {path}: {error['type']}: {error['message']}",
                          file=sys.stderr, flush=True)
                    worst = max(worst, code)
                    break
                made.append(job)
            if len(made) < 2:
                continue
            try:
                entry = web.publish(
                    check.spec, check.spec_hash,
                    *(job["outputs"]["output"]["path"] for job in made),
                    args.dest, args.title)
            except (web.PublishError, OSError) as exc:
                print(f"error: {path}: {exc}", file=sys.stderr, flush=True)
                worst = max(worst, 1)
                continue
            print(f"published: {entry['slug']} ({entry['bytes']} bytes) "
                  f"to {os.path.abspath(args.dest)}")
            for job in made:
                for warning in job["warnings"]:
                    print(f"warning: {warning}", flush=True)
    return worst


def main(argv=None):
    # A console that cannot show a character must not turn into a crash.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")
    args = _parser().parse_args(argv)
    if args.command == "bench":
        return _bench(args)
    if args.command in ("render", "export"):
        return _make(args)
    if args.command == "sync":
        try:
            failures = bucket.sync(
                args.dest, force=args.force, prune=args.prune,
                timeout=args.timeout,
                report=lambda line: print(line, flush=True))
        except (bucket.SyncError, web.PublishError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        return 1 if failures else 0
    if args.command == "publish":
        args.json = False
        return _publish(args)
    result = _check(args.spec)
    if args.command == "build":
        return _build(args) if result.valid else _invalid(args, args.spec, result)
    code = 2 if result.unreadable else 0 if result.valid else 1
    if args.json:
        print(json.dumps({
            "valid": result.valid,
            "errors": [error.as_dict() for error in result.errors],
            "spec_hash": result.spec_hash,
        }))
    elif result.valid:
        print(f"valid: {args.spec}\nspec_hash: {result.spec_hash}")
    elif result.unreadable:
        print(f"error: {args.spec}: {result.errors[0].message}", file=sys.stderr)
    else:
        print(f"invalid: {args.spec}: {len(result.errors)} error(s)")
        print("\n".join(f"  {e.path}: {e.message}" for e in result.errors))
    return code


if __name__ == "__main__":
    sys.exit(main())
