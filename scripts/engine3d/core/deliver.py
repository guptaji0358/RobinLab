"""Where outputs go: default names, checks on ``--output`` and the final copy.

No bpy. The worker writes only inside the output root; anything outside it is
copied there by the host.
"""

import os
import shutil
import tempfile
from pathlib import Path

_FOLDERS = {".png": "renders", ".glb": "exports"}


def default_path(output_root, spec, spec_hash, extension, tag=""):
    """``<root>/renders|exports/<name>-<hash12>[tag].<ext>``."""
    return Path(output_root) / _FOLDERS[extension] / (
        f"{spec['name']}-{spec_hash[:12]}{tag}{extension}")


def output_problem(path, extension, inputs, forbidden_folder):
    """Why a requested output path cannot be used, or ``None``."""
    if not str(path).lower().endswith(extension):
        return f"the output must end in {extension}"
    try:
        target = os.path.realpath(path)
        if os.path.isdir(target):
            return "the output is a folder"
        folder = os.path.normcase(os.path.realpath(forbidden_folder))
        try:
            if os.path.commonpath(
                    [folder, os.path.normcase(target)]) == folder:
                return "the output must not be inside the Blender folder"
        except ValueError:  # different drives
            pass
        if os.path.exists(target) and any(
                os.path.exists(item) and os.path.samefile(item, target)
                for item in inputs):
            return "the output would overwrite an input file"
    except (OSError, ValueError) as exc:
        return f"the output path cannot be used: {exc}"
    return None


def copy_atomic(source, target):
    """Copy ``source`` to ``target`` so that readers see all of it or nothing."""
    target = os.path.abspath(target)
    folder = os.path.dirname(target)
    os.makedirs(folder, exist_ok=True)
    handle, temporary = tempfile.mkstemp(
        prefix=".partial-", suffix=".tmp", dir=folder)
    os.close(handle)
    try:
        shutil.copyfile(source, temporary)
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
