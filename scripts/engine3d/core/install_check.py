"""Unchanged-install check: record every file under a folder and compare records.

The checked folder is only ever read. Contract: scripts/docs/ENGINE3D.md.

    python install_check.py snapshot <folder> <record.json> [--hash]
    python install_check.py compare <before.json> <after.json> [--json]

Exit codes: 0 success / identical, 1 differences, 2 usage or read error.

Behaviour:
- Any entry that cannot be listed or read fails the whole snapshot; no record
  is written.
- Symlinks, junctions and other name-surrogate reparse points inside the folder
  are recorded (kind and target) and never followed. If the folder given is
  itself a link, it is followed.
- Records are comparable only if they describe the same folder and were both
  taken with, or both without, hashes.
- Directories, alternate data streams, attributes and permissions are not
  recorded.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import stat
import sys
import tempfile
import time

FORMAT = "engine3d-install-record"
VERSION = 1

_REPARSE_ATTRIBUTE = 0x400  # FILE_ATTRIBUTE_REPARSE_POINT
_NAME_SURROGATE = 0x20000000  # reparse tag bit: the entry stands for another path
_TAG_SYMLINK = 0xA000000C
_TAG_JUNCTION = 0xA0000003
_CHUNK = 1024 * 1024
_SHA256 = re.compile(r"[0-9a-f]{64}")


class InstallCheckError(Exception):
    """A usage or read error. ``problems`` lists every individual failure."""

    def __init__(self, message, problems=()):
        self.problems = list(problems)
        super().__init__("\n".join([message, *("  " + p for p in self.problems)]))


# --- paths -----------------------------------------------------------------

def _plain(path):
    """Absolute, normalised path without the Windows long-path prefix."""
    path = os.fspath(path)
    if not path:
        raise InstallCheckError("empty path")
    if os.name == "nt":
        if path.startswith("\\\\?\\UNC\\"):
            path = "\\\\" + path[8:]
        elif path.startswith("\\\\?\\"):
            path = path[4:]
            if not re.match(r"[A-Za-z]:\\", path):
                raise InstallCheckError(f"unsupported device path: \\\\?\\{path}")
    path = os.path.abspath(path)
    if os.name == "nt" and path.startswith(("\\\\.\\", "\\\\?\\")):
        raise InstallCheckError(f"unsupported device path: {path}")
    return path


def _long(path):
    """Form of an absolute path that is not limited to MAX_PATH on Windows."""
    if os.name != "nt" or path.startswith("\\\\?\\"):
        return path
    if path.startswith("\\\\"):
        return "\\\\?\\UNC\\" + path[2:]
    return "\\\\?\\" + path


def _real(path):
    return _plain(os.path.realpath(_long(path)))


def _is_within(path, root):
    """True if ``path`` or any ancestor of it is the directory ``root``.

    Directory identity (device and file number) is compared, so letter case,
    short names and links that lead to ``root`` are all recognised.
    """
    try:
        root_stat = os.stat(_long(root))
    except OSError as exc:
        raise InstallCheckError(f"cannot read folder {root}: {exc}") from exc
    root_name = os.path.normcase(root)
    current = path
    while True:
        if os.path.normcase(current) == root_name:
            return True
        try:
            current_stat = os.stat(_long(current))
        except (FileNotFoundError, NotADirectoryError):
            pass
        except OSError as exc:
            raise InstallCheckError(f"cannot verify location of {current}: {exc}") from exc
        else:
            if root_stat.st_ino and os.path.samestat(current_stat, root_stat):
                return True
        parent = os.path.dirname(current)
        if parent == current:
            return False
        current = parent


def check_record_path(folder, record):
    """Return the resolved path to write ``record`` to.

    Raises InstallCheckError if it is inside ``folder``, either as written or
    after resolving links.
    """
    folder = _plain(folder)
    record = _plain(record)
    if os.name == "nt" and ":" in os.path.splitdrive(record)[1]:
        # "folder:name" is an alternate data stream written onto the folder.
        raise InstallCheckError(f"record path may not contain ':' after the drive: {record}")
    resolved = _real(record)
    real_folder = _real(folder)
    for candidate in (record, resolved):
        if _is_within(candidate, real_folder):
            raise InstallCheckError(
                f"refusing to write the record inside the checked folder: {record}")
    return resolved


# --- snapshot ----------------------------------------------------------------

def _link_info(path, info):
    """Describe ``path`` if it is a link that must not be followed, else None."""
    tag = 0
    if getattr(info, "st_file_attributes", 0) & _REPARSE_ATTRIBUTE:
        tag = info.st_reparse_tag
    if stat.S_ISLNK(info.st_mode) or tag == _TAG_SYMLINK:
        kind = "symlink"
    elif tag == _TAG_JUNCTION:
        kind = "junction"
    elif tag & _NAME_SURROGATE:
        return {"kind": f"reparse-0x{tag:08x}", "target": None}
    else:
        return None
    return {"kind": kind, "target": os.readlink(path)}


def _hash_file(path, expected):
    """SHA-256 of ``path``; fails if it changes while being read."""
    digest = hashlib.sha256()
    length = 0
    with open(path, "rb") as handle:
        while chunk := handle.read(_CHUNK):
            digest.update(chunk)
            length += len(chunk)
    after = os.lstat(path)
    if (length != expected.st_size or after.st_size != expected.st_size
            or after.st_mtime_ns != expected.st_mtime_ns):
        raise OSError("file changed while it was being read")
    return digest.hexdigest()


def snapshot(folder, with_hash=False):
    """Return a record (dict) of every file and link under ``folder``."""
    started = time.perf_counter()
    root = _plain(folder)
    real_root = _real(root)
    try:
        if not stat.S_ISDIR(os.stat(_long(real_root)).st_mode):
            raise InstallCheckError(f"not a folder: {root}")
    except OSError as exc:
        raise InstallCheckError(f"cannot read folder {root}: {exc}") from exc

    files, links, problems = {}, {}, []
    total_bytes = 0
    pending = [""]
    while pending:
        relative_dir = pending.pop()
        directory = os.path.join(real_root, relative_dir) if relative_dir else real_root
        try:
            with os.scandir(_long(directory)) as entries:
                names = sorted(entry.name for entry in entries)
        except OSError as exc:
            problems.append(f"{relative_dir or '.'}: cannot list folder: {exc}")
            continue
        for name in names:
            native = os.path.join(relative_dir, name)
            relative = native.replace(os.sep, "/")
            path = _long(os.path.join(real_root, native))
            try:
                # lstat per file: Windows directory listings can hold stale sizes.
                info = os.lstat(path)
                link = _link_info(path, info)
                if link is not None:
                    links[relative] = link
                elif stat.S_ISDIR(info.st_mode):
                    pending.append(native)
                elif stat.S_ISREG(info.st_mode):
                    item = {"size": info.st_size, "mtime_ns": info.st_mtime_ns}
                    if with_hash:
                        item["sha256"] = _hash_file(path, info)
                    files[relative] = item
                    total_bytes += info.st_size
                else:
                    problems.append(f"{relative}: not a regular file, folder or link")
            except (OSError, ValueError) as exc:
                problems.append(f"{relative}: {exc}")

    if problems:
        raise InstallCheckError(
            f"snapshot failed, {len(problems)} entries could not be read:", sorted(problems))

    return {
        "format": FORMAT,
        "version": VERSION,
        "root": root,
        "real_root": real_root,
        "hashed": bool(with_hash),
        "created_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "duration_s": round(time.perf_counter() - started, 3),
        "file_count": len(files),
        "link_count": len(links),
        "total_bytes": total_bytes,
        "files": dict(sorted(files.items())),
        "links": dict(sorted(links.items())),
    }


def snapshot_to_file(folder, record_path, with_hash=False):
    """Take a snapshot and write it atomically outside ``folder``."""
    check_record_path(folder, record_path)  # fail before the slow part
    record = snapshot(folder, with_hash)
    target = check_record_path(folder, record_path)
    parent = os.path.dirname(target)
    temporary = None
    try:
        os.makedirs(_long(parent), exist_ok=True)
        handle, temporary = tempfile.mkstemp(
            prefix=".install-check-", suffix=".tmp", dir=_long(parent))
        with open(handle, "w", encoding="ascii", newline="\n") as stream:
            json.dump(record, stream, indent=1)
            stream.write("\n")
        os.replace(temporary, _long(target))
        temporary = None
    except OSError as exc:
        raise InstallCheckError(f"cannot write record {target}: {exc}") from exc
    finally:
        if temporary is not None and os.path.exists(temporary):
            os.remove(temporary)
    return record


# --- compare -----------------------------------------------------------------

def _unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate JSON key")
    return result


def _is_count(value):
    return type(value) is int and value >= 0


def _validate_record(record):
    """Return a description of what is wrong with ``record``, or None."""
    if not isinstance(record, dict) or record.get("format") != FORMAT:
        return "not an install-check record"
    if type(record.get("version")) is not int or record["version"] != VERSION:
        return f"unsupported record version {record.get('version')!r}"
    for key in ("root", "real_root"):
        if not isinstance(record.get(key), str) or not record[key]:
            return f"missing {key}"
    if type(record.get("hashed")) is not bool:
        return "missing hashed flag"
    files, links = record.get("files"), record.get("links")
    if not isinstance(files, dict) or not isinstance(links, dict):
        return "missing files or links"
    for count_key, table in (("file_count", files), ("link_count", links)):
        if not _is_count(record.get(count_key)) or record[count_key] != len(table):
            return f"{count_key} does not match the number of entries"
    expected = {"size", "mtime_ns"} | ({"sha256"} if record["hashed"] else set())
    for path, item in files.items():
        if (not isinstance(item, dict) or set(item) != expected
                or not _is_count(item["size"]) or type(item["mtime_ns"]) is not int):
            return f"bad file entry {path!r}"
        if record["hashed"] and not (
                isinstance(item["sha256"], str) and _SHA256.fullmatch(item["sha256"])):
            return f"bad sha256 for {path!r}"
    for path, item in links.items():
        if (not isinstance(item, dict) or set(item) != {"kind", "target"}
                or not isinstance(item["kind"], str)
                or not isinstance(item["target"], (str, type(None)))):
            return f"bad link entry {path!r}"
    if files.keys() & links.keys():
        return "a path is listed as both file and link"
    return None


def load_record(path):
    """Read and validate a record file."""
    path = _plain(path)
    try:
        with open(_long(path), "r", encoding="utf-8") as stream:
            record = json.load(stream, object_pairs_hook=_unique_keys)
    except (OSError, ValueError, RecursionError) as exc:
        raise InstallCheckError(f"cannot read record {path}: {exc}") from exc
    problem = _validate_record(record)
    if problem:
        raise InstallCheckError(f"invalid record {path}: {problem}")
    return record


def compare_records(before, after):
    """Compare two records of the same folder, as returned by ``snapshot``."""
    for record in (before, after):
        problem = _validate_record(record)
        if problem:
            raise InstallCheckError(f"invalid record: {problem}")
    roots = [os.path.normcase(r["real_root"]) for r in (before, after)]
    if roots[0] != roots[1]:
        raise InstallCheckError(
            "records describe different folders: "
            f"{before['real_root']} and {after['real_root']}")
    if before["hashed"] != after["hashed"]:
        raise InstallCheckError(
            "one record has hashes and the other does not; "
            "take both with --hash or both without")

    added, removed, changed = [], [], []
    for table, kind in (("files", "file"), ("links", "link")):
        old, new = before[table], after[table]
        added += [{"path": p, "type": kind} for p in new.keys() - old.keys()]
        removed += [{"path": p, "type": kind} for p in old.keys() - new.keys()]
        for path in old.keys() & new.keys():
            fields = sorted(k for k in old[path] if old[path][k] != new[path][k])
            if fields:
                changed.append({"path": path, "type": kind, "fields": fields})
    for entries in (added, removed, changed):
        entries.sort(key=lambda e: (e["path"], e["type"]))
    compared = ["size", "mtime_ns"] + (["sha256"] if before["hashed"] else [])
    return {
        "identical": not (added or removed or changed),
        "root": after["real_root"],
        "compared": compared,
        "added": added,
        "removed": removed,
        "changed": changed,
    }


# --- command line ------------------------------------------------------------

def _print_comparison(result):
    for label in ("added", "removed", "changed"):
        for entry in result[label]:
            note = " (link)" if entry["type"] == "link" else ""
            if "fields" in entry:
                note += " [" + ", ".join(entry["fields"]) + "]"
            print(f"{label}: {entry['path']}{note}")
    verdict = "identical" if result["identical"] else "DIFFERENT"
    print(f"{verdict}: {len(result['added'])} added, {len(result['removed'])} removed, "
          f"{len(result['changed'])} changed (compared: {', '.join(result['compared'])})")


def _parser():
    parser = argparse.ArgumentParser(
        prog="install_check.py", description="Check that a folder has not changed.")
    commands = parser.add_subparsers(dest="command", required=True)
    take = commands.add_parser("snapshot", help="record every file under a folder")
    take.add_argument("folder")
    take.add_argument("record")
    take.add_argument("--hash", action="store_true", help="also record SHA-256")
    diff = commands.add_parser("compare", help="compare two records")
    diff.add_argument("before")
    diff.add_argument("after")
    diff.add_argument("--json", action="store_true", help="machine-readable output")
    return parser


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):  # file names the console cannot encode
            stream.reconfigure(errors="backslashreplace")
    args = _parser().parse_args(argv)  # exits with 2 on usage errors
    # Nothing may escape as a traceback: that exits 1, which means "differences".
    try:
        if args.command == "snapshot":
            record = snapshot_to_file(args.folder, args.record, args.hash)
            print(f"recorded {record['file_count']} files, {record['link_count']} links, "
                  f"{record['total_bytes']} bytes in {record['duration_s']} s "
                  f"({'with' if record['hashed'] else 'without'} SHA-256): {args.record}")
            code = 0
        else:
            result = compare_records(load_record(args.before), load_record(args.after))
            if args.json:
                print(json.dumps(result, indent=1))
            else:
                _print_comparison(result)
            code = 0 if result["identical"] else 1
        sys.stdout.flush()
        return code
    except InstallCheckError as exc:
        print(f"error: {exc}", file=sys.stderr)
    except KeyboardInterrupt:
        print("error: interrupted", file=sys.stderr)
    except Exception as exc:
        print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
