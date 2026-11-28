"""RobinLab 3D Engine command line.

    python scripts/engine3d/cli.py validate <spec.json> [--json]

Exit code 0: valid. 1: invalid spec. 2: usage error or unreadable file.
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

from engine3d.core.spec import validate_file  # noqa: E402


def _parser():
    parser = argparse.ArgumentParser(
        prog="cli.py", description="RobinLab 3D Engine", allow_abbrev=False)
    commands = parser.add_subparsers(dest="command", required=True)
    validate = commands.add_parser(
        "validate", help="check a scene spec", allow_abbrev=False)
    validate.add_argument("spec", help="path to a scene spec JSON file")
    validate.add_argument("--json", action="store_true",
                          help="print the result as JSON")
    return parser


def main(argv=None):
    # A console that cannot show a character must not turn into a crash.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")
    args = _parser().parse_args(argv)
    result = validate_file(args.spec)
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
