"""RobinLab 3D Engine command line.

    python scripts/engine3d/cli.py validate <spec.json> [--json]
    python scripts/engine3d/cli.py build <spec.json> [--json] [--timeout S]
    python scripts/engine3d/cli.py render <spec.json> [--output F.png] [...]
    python scripts/engine3d/cli.py export <spec.json> [--output F.glb]
                                          [--no-draco] [...]

validate: exit code 0 valid, 1 invalid spec or texture, 2 usage error or
unreadable file. build, render, export: 0 done, 1 invalid spec or texture, or
the job failed, 2 usage error, unreadable file, unusable output path, or the
worker could not start.
"""

import argparse
import json
import os
import sys

_SCRIPTS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Keep bytecode in <repo>/out/ instead of __pycache__ folders beside the sources.
sys.pycache_prefix = sys.pycache_prefix or os.path.join(
    os.path.dirname(_SCRIPTS), "out", "engine3d", "pycache")
sys.path.insert(0, _SCRIPTS)

from engine3d.core import deliver  # noqa: E402
from engine3d.core.assets import check_textures  # noqa: E402
from engine3d.core.spec import validate_file  # noqa: E402
from engine3d.core.worker_client import (  # noqa: E402
    WorkerClient, WorkerStartError, resolve_blender)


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
        command.add_argument("spec", help="path to a scene spec JSON file")
        command.add_argument("--output", help=f"where to write the {extension}")
        command.add_argument("--json", action="store_true",
                             help="print the whole job result as JSON")
        command.add_argument(
            "--timeout", type=_seconds, default=timeout,
            help=f"seconds allowed for the job (default {timeout:g})")
        command.set_defaults(extension=extension)
        if name == "export":
            command.add_argument("--no-draco", action="store_true",
                                 help="do not compress the meshes")
    return parser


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
        _, errors = check_textures(result.spec, folder)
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


def _refuse(args, kind, message):
    if args.json:
        print(json.dumps({"status": "error", "outputs": {},
                          "error": {"type": kind, "message": message}}))
    else:
        print(f"error: {kind}: {message}", file=sys.stderr)
    return 2


def _make(args, check):
    """Run a ``render`` or ``export`` job for an already validated spec."""
    spec_path = os.path.abspath(args.spec)
    if args.output:
        folder = os.path.dirname(spec_path)
        inputs = [spec_path, *(
            os.path.join(folder, relative)
            for material in check.spec["materials"]
            for relative in material.get("textures", {}).values())]
        problem = deliver.output_problem(
            args.output, args.extension, inputs, resolve_blender().parent)
        if problem:
            return _refuse(args, "bad_output", problem)
    params = {"spec_path": spec_path}
    tag = ""
    if args.command == "export":
        params["draco"] = not args.no_draco
        tag = "-plain" if args.no_draco else ""
    try:
        with WorkerClient() as worker:
            params["output_path"] = str(deliver.default_path(
                worker.output_root, check.spec, check.spec_hash,
                args.extension, tag))
            job = worker.submit(args.command, params, timeout=args.timeout)
    except WorkerStartError as exc:
        job, code = exc.result, 2
    else:
        code = 0 if job["status"] == "ok" else 1
    if code == 0 and args.output:
        output = job["outputs"]["output"]
        try:
            deliver.copy_atomic(output["path"], args.output)
        except OSError as exc:
            return _refuse(args, "bad_output",
                           f"could not copy to {args.output}: {exc}; the file "
                           f"is at {output['path']}")
        output["path"] = os.path.abspath(args.output)
    if args.json:
        print(json.dumps(job))
    elif code == 0:
        output = job["outputs"]["output"]
        seconds = job["outputs"]["seconds"]
        print(f"{args.command}ed: {output['path']}")
        print(f"spec_hash: {job['outputs']['spec_hash']}")
        print(f"bytes: {output['bytes']}, " + ", ".join(
            f"{name} seconds: {value:.2f}" for name, value in seconds.items()))
        for warning in job["warnings"]:
            print(f"warning: {warning}")
    else:
        error = job["error"]
        print(f"error: {error['type']}: {error['message']}", file=sys.stderr)
    return code


def main(argv=None):
    # A console that cannot show a character must not turn into a crash.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")
    args = _parser().parse_args(argv)
    result = _check(args.spec)
    code = 2 if result.unreadable else 0 if result.valid else 1
    if args.command == "build" and result.valid:
        return _build(args)
    if args.command in ("render", "export") and result.valid:
        return _make(args, result)
    if args.command != "validate" and args.json:
        kind = "unreadable" if result.unreadable else "invalid_spec"
        message = "; ".join(f"{e.path}: {e.message}" for e in result.errors[:20])
        print(json.dumps({"status": "error", "outputs": {},
                          "error": {"type": kind, "message": message}}))
    elif args.json:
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
