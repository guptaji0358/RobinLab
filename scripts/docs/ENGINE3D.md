# RobinLab 3D Engine

Offline rendering on this machine; the website receives finished files. Done: M1
(scene spec v1, `validate`, headless worker, unchanged-install check) and M2 (scene
building: geometry, materials, image textures, lights, camera). Rendering and export
are later milestones.

## Layout

| Path (under `scripts/`) | Role | May import `bpy` |
| --- | --- | --- |
| `engine3d/core/` | spec validation, worker client, install check | no |
| `engine3d/blender/` | code that runs inside Blender (GPL-3.0-or-later) | yes |
| `engine3d/cli.py` | command line entry point | no |
| `engine3d/examples/` | valid example specs | - |
| `tests/engine3d/` | `unittest` tests | no (they may start Blender as a subprocess) |
| `../out/engine3d/` | runtime output, git-ignored | - |

Rules: Python 3.13 standard library only. Blender 5.3.0, build hash `02f0899d78e3`, at
`D:\Apps\Blender\Blender Foundation\Blender 5.3\blender.exe` (override: environment
variable `ENGINE3D_BLENDER`). Nothing is written into the Blender install or source tree.
Failures are recorded and shown, never skipped.

## Scene spec, version 1

A UTF-8 JSON object. Units are metres and radians; axes are Z-up. The spec is data only:
it can never carry code. **Unknown keys are errors** at every level.

Common types: `id` = string matching `^[a-z][a-z0-9_-]{0,63}$`; `vec3` = array of 3
finite numbers; `color` = array of 3 numbers in 0..1. Booleans are not numbers.
NaN and Infinity are errors. Duplicate JSON keys are errors. Maximum file size 1 MiB.

Top level (* = required):

| Key | Type | Notes |
| --- | --- | --- |
| `schema_version`* | integer, exactly `1` | |
| `name`* | id | |
| `materials` | array, max 256 | |
| `objects`* | array, 1..1000 | |
| `lights` | array, max 64 | |
| `camera`* | object | |
| `render`* | object | |

**Material:** `id`*; `base_color` color (default `[0.8,0.8,0.8]`); `metallic` 0..1
(default 0); `roughness` 0..1 (default 0.5); `textures` object (optional).

**Textures:** at least one of `base_color`, `metallic`, `roughness`, `normal`; each is
a file path (see "Texture files"). A texture **replaces** the number or colour of the
same name; it is not multiplied with it. Without the key, the spec hash is the same as
before textures existed.

**Object:** `id`*; `primitive`* one of `cube`, `plane`, `uv_sphere`, `ico_sphere`,
`cylinder`, `cone`, `torus`, `monkey`, `empty`; `size` number > 0, <= 1000 (default 2);
`location`, `rotation` vec3 (default zeros); `scale` vec3, no zero component (default
ones); `parent` id of another object (no self-reference, no cycles); `material` id of a
material (not allowed on `empty`); `smooth` boolean (default false); `modifiers` array,
max 16 (not allowed on `empty`).

**Modifier** (`type`* selects the other keys):

| `type` | Keys |
| --- | --- |
| `subdivision` | `levels`* integer 0..6 |
| `bevel` | `width`* > 0 and <= 100; `segments` integer 1..16 (default 1) |

**Light:** `id`*; `type`* one of `point`, `sun`, `spot`, `area`; `energy`* >= 0 and
<= 1000000; `color` color (default white); `location`, `rotation` vec3 (default zeros);
`size` > 0 and <= 1000 (`area` only); `spot_angle` > 0 and <= pi (`spot` only).

**Camera:** `location`*, `rotation`* vec3; `lens_mm` 1..1000 (default 50).

**Render:** `engine`* `eevee` or `cycles`; `width`*, `height`* integers 16..8192;
`samples`* integer 1..4096; `denoise` boolean (default false, `cycles` only);
`seed` integer 0..2147483647 (default 0).

Object ids, light ids and material ids must each be unique; object and light ids also
must not collide with each other.

**Spec hash:** SHA-256 hex of the normalised spec (all defaults filled in; numbers in
number-typed fields written as floats and integer-typed fields as integers; `-0.0`
written as `0.0`), serialised as JSON with sorted keys, separators `(",", ":")`,
`ensure_ascii=False`, UTF-8. Absent optional keys without a default (`parent`,
`material`) stay absent. Array order is significant. `size` and `spot_angle` defaults
apply only where the key is allowed (`size` 1.0 for area lights, `spot_angle` pi/4);
`denoise` is filled only for `cycles`; `modifiers` defaults to `[]` on non-empty
objects; omitted `materials` and `lights` become `[]`.

## Texture files

A path is relative to the folder of the spec file, at most 255 characters, ending in
`.png`, `.jpg` or `.jpeg`. Parts are separated by `/` and use only ASCII letters,
digits, space, `.`, `_`, `-`; a part cannot start with a dot or space, end with a dot
or space, or be a Windows device name. So `..`, absolute paths, drives and backslashes
are not expressible, and a link or junction that leads outside the folder is rejected.

`engine3d/core/assets.py` (`check_textures`) requires a complete PNG or JPEG whose
content matches the extension, sides 1..8192, at most 64 MiB per file, 256 MiB and
4 x 8192 x 8192 pixels in total. It returns size, dimensions and SHA-256 per file.
Texture contents are **not** part of the spec hash; a later cache key must include
the file hashes.

`base_color` is read as sRGB, the others as non-colour data (`metallic` and
`roughness` are greyscale images; `normal` is a tangent-space map, OpenGL convention).
Colour numbers in the spec are linear RGB.

## Scene building

| Primitive | Meaning of `size` (s) | Mesh before modifiers |
| --- | --- | --- |
| `cube` | edge s | 6 faces |
| `plane` | edge s, in XY | 1 face |
| `uv_sphere` | diameter s | 32 segments, 16 rings |
| `ico_sphere` | circumscribed diameter s | 2 subdivisions, 80 faces |
| `cylinder` | diameter s, height s | 32 segments, capped |
| `cone` | base diameter s, height s | 32 segments, capped |
| `torus` | outer diameter s, height 0.2 s | 48 x 12 |
| `monkey` | Blender's monkey scaled by s / 2 | 500 faces |
| `empty` | display size s / 2 | none |

Every mesh has a UV layer `UVMap`. `rotation` is Euler XYZ. A child's transform is
relative to its parent. Modifiers apply in array order. Datablock names equal the spec
ids; the camera object is `Camera`. Each build starts from an empty file. Of `render`,
only `width` and `height` are applied; the rest belongs to M3. There is no world
(black background). Nothing is saved to a `.blend` file.

## `validate` command

```
python scripts/engine3d/cli.py validate <spec.json> [--json]
```

Reports every error found, each with a JSON path (such as `$.objects[0].size`), up to
100; further errors are replaced by one notice at `$`. Texture files are checked only
once the spec itself is valid.
Exit code `0` valid, `1` invalid spec or texture, `2` usage error or unreadable file. `--json`
prints `{"valid": bool, "errors": [{"path": str, "message": str}], "spec_hash": str|null}`.

Public API in `engine3d/core/spec.py` (no file access for textures):
`validate_file(path)` and `validate_text(text)`
return a result with `.valid`, `.errors`, `.spec` (normalised dict or `None`) and
`.spec_hash`.

## `build` command

```
python scripts/engine3d/cli.py build <spec.json> [--json] [--timeout S]
```

Validates, builds the scene in a headless worker and prints totals (`--json`: the whole
job result). Default timeout 300 s. Exit code `0` built, `1` invalid spec or texture or
failed build, `2` usage error, unreadable file or the worker could not start.

## Headless worker

`engine3d/blender/worker.py` runs inside one Blender process and serves jobs one after
another. Blender is started with `--background --factory-startup --disable-autoexec`.

Protocol: the host writes one JSON object per line to the worker's standard input:
`{"job_id": id, "op": str, "result_path": absolute path}` plus the keys of that
operation (any other key is a `bad_request`), or `{"op": "shutdown"}`.
For every job the worker writes `result_path` atomically:

```json
{"job_id": "...", "op": "...", "status": "ok", "outputs": {}, "timings_s": {"total": 0.0},
 "peak_memory_mb": 0.0, "warnings": [], "error": null}
```

`status` is `ok` or `error`; `error` is `null` or `{"type": str, "message": str}`.
Operations:

| `op` | Extra keys | Outputs |
| --- | --- | --- |
| `ping` | none | `blender_version`, `build_hash`, `python_version` |
| `build` | `spec_path` (absolute) | `spec_hash`, `textures` (per path: format, size, bytes, SHA-256), `scene` |

`scene` is read back from Blender, not copied from the spec: objects (counts and local
size after modifiers), materials with their linked textures, lights, camera,
resolution, totals. The worker validates the spec and textures itself. Build error
types: `bad_request`, `invalid_spec` (also an unreadable file), `invalid_asset`,
`BuildError` (for example an image Blender cannot decode). An unknown operation or bad request is a recorded `error` result
when a usable `result_path` exists, and the worker keeps running. Result paths must lie
inside the output root given at start-up. End of input stops the worker.

`engine3d/core/worker_client.py` (no `bpy`) starts and stops the worker, submits jobs,
enforces a per-job timeout (killing the process tree), and turns a crash, timeout or
missing result into an `error` result. It also redirects Blender user resources and
Python caches into `out/engine3d/`.

## Unchanged-install check

`engine3d/core/install_check.py` records every file under a folder (relative path, size,
modification time, optionally SHA-256) and compares two records, listing added,
removed and changed files. It only reads the checked folder and refuses to write its
record inside it. Exit code `0` identical, `1` differences, `2` usage or read error.

## Running (from the repository root, PowerShell)

```powershell
$env:PYTHONPYCACHEPREFIX = "$PWD\out\pycache"
python -m unittest discover -s scripts/tests/engine3d
python scripts/engine3d/cli.py validate scripts/engine3d/examples/showcase.scene.json
python scripts/engine3d/cli.py build scripts/engine3d/examples/textured.scene.json
python scripts/engine3d/core/install_check.py snapshot "D:\Apps\Blender\Blender Foundation\Blender 5.3" out\engine3d\install.json --hash
```

Worker, with `scripts/` on `sys.path`:
`with WorkerClient() as worker: worker.submit("build", {"spec_path": path}, timeout=300)`.

## Status

M1 complete on 2026-11-28 (verified then: 92 tests, a real worker ping, recovery after
a killed worker and after a timeout).

M2 complete on 2026-11-29. Verified: 121 engine tests (120 pass, 1 skipped: no
symlink privilege), including builds in Blender 5.3.0; all three examples build; one
manual EEVEE still of the textured example looked correct (not an automated test); a
1000-object scene (482,000 vertices) built in 11 s with 274 MB peak; the SHA-256
comparison of the Blender install before and after was identical. Plan and research:
`out/engine3d-phase0/` (git-ignored). Next: M3 (render and export).

Known limitations:
- No rendered-image tests: lighting, normal-map direction and texture appearance are
  checked only through scene data until M3.
- No polygon budget: high subdivision levels on many objects can exhaust memory; only
  the job timeout bounds a build.
- A damaged image with an intact structure is rejected only if Blender fails to decode
  it; partial JPEG damage may load without an error.
- A texture changed between the check and the load is not detected.
- glTF export (M3) will need `metallic` and `roughness` packed into one image.
- The install check records files and links only; a new or removed empty folder is missed.
- A real Blender crash during a job and a hung Blender were not provoked (a killed idle
  worker, a zero timeout and fake workers were).
- Worker logs and result files under `out/engine3d/` are never cleaned up.
- `engine3d/blender/` carries GPL-3.0-or-later headers; no licence text file is included.
