# RobinLab 3D Engine

Offline rendering on this machine; the website receives finished files. Done: M1
(scene spec v1, `validate`, headless worker, unchanged-install check), M2 (scene
building: geometry, materials, image textures, lights, camera) and M3 (EEVEE and
Cycles stills, checked GLB export). Benchmarks, caching and the web viewer are later
milestones.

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
ids; the camera object is `Camera`. Each build starts from an empty file. A build
applies only `width` and `height` from `render`; the `render` job applies the rest.
There is no world (black background). Nothing is saved to a `.blend` file.

## Rendering

```
python scripts/engine3d/cli.py render <spec.json> [--output F.png] [--json] [--timeout S]
```

Writes an 8-bit RGB PNG with Blender's default AgX view transform. Default timeout
3600 s. Without `--output` the file is `out/engine3d/renders/<name>-<hash12>.png`
(overwritten by a later render of the same spec).

| `render` key | `cycles` | `eevee` |
| --- | --- | --- |
| `samples` | maximum samples (adaptive sampling stays on) | render samples |
| `seed` | sampling seed | ignored (warning if not 0) |
| `denoise` | OpenImageDenoise | not allowed |

Cycles runs on the CPU. Every render follows a fresh build with persistent data off.
Output is dithered, so a black background can read as 1 or 2 rather than 0. EEVEE and
Cycles images of one scene differ; neither is a preview guarantee for the other.

## GLB export

```
python scripts/engine3d/cli.py export <spec.json> [--output F.glb] [--no-draco] [--json] [--timeout S]
```

Default timeout 600 s; default file `out/engine3d/exports/<name>-<hash12>.glb`
(`-plain` is added with `--no-draco`).

- Contents: objects (names are the spec ids), hierarchy, modifiers applied, materials,
  textures and the camera. Z-up becomes Y-up.
- **No lights** (glTF has no area lights; the web page lights the model itself). The
  omitted ids are listed as a warning, as are materials no object uses.
- A mesh without a material gets `_default` (grey 0.8, roughness 0.5, non-metal),
  because glTF's own default is white metal.
- Meshes are Draco compressed unless `--no-draco`; a viewer then needs a Draco decoder.
- `metallic` and `roughness` textures are packed into one image (roughness in green,
  metallic in blue); the one without a texture keeps its number.
- A file above 5 MiB (the web budget) is still written, with a warning.

## GLB validation

`engine3d/core/glb.py` (no `bpy`) checks every export before it is delivered: GLB
container and chunks; asset version; index references; buffer view and accessor
bounds; node hierarchy without cycles or double parents; images embedded, complete
and matching their type; no external files; Draco applied or not as requested; and
against the spec: every object, its mesh, parent and material, material numbers and
which textures exist, texture coordinates, camera present, no lights. It is **not** a
full glTF 2.0 conformance test, and it decodes neither Draco nor pixel data.
`check(data, spec=None, draco=None)` returns `(errors, summary)`.

## Output rules

The worker writes outputs only inside its output root: to a temporary file first,
moved to the target only after it passes its check, so a failed job leaves an earlier
file as it was. `--output` may point elsewhere: the host copies the finished file
there. It must have the right extension, must not be the spec or one of its textures
and must not lie inside the Blender folder. Other existing files are overwritten.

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
| `render` | `spec_path`, `output_path` | `spec_hash`, `textures`, `render` (settings read back), `output` (path, bytes, SHA-256, size), `seconds` (build, render) |
| `export` | `spec_path`, `output_path`, optional `draco` (default true) | `spec_hash`, `textures`, `output` (path, bytes, SHA-256, `summary`), `seconds` (build, export) |

`output_path` must be inside the output root and end in `.png` or `.glb`. These two
operations add the error types `RenderError`, `ExportError`, `missing_output` (Blender
wrote nothing) and `invalid_output` (the file failed its check).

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
python scripts/engine3d/cli.py render scripts/engine3d/examples/showcase.scene.json
python scripts/engine3d/cli.py export scripts/engine3d/examples/textured.scene.json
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
comparison of the Blender install before and after was identical.

M3 complete on 2026-11-29. Verified: 154 engine tests (153 pass, 1 skipped as above),
including renders in both engines with pixel checks (colour, texture orientation,
OpenGL normal-map direction, Cycles repeatability) and exports with the packed
metallic-roughness pixels; all three examples render and export; the exported files,
Draco included, import back into Blender 5.3.0; the Blender install still matches the
M2 SHA-256 record. Plan and research: `out/engine3d-phase0/` (git-ignored). Next: M4
(benchmark scenes, then optimisation).

Known limitations:
- Exports were not opened in any viewer other than Blender, and not run through the
  Khronos glTF validator. Web appearance (lighting, tone mapping) is an M5 question.
- Rendered-image tests check small controlled scenes, not whole-image references.
- No output cache: every render and export starts again, in a new Blender process per
  command line call.
- A render that exceeds its timeout loses all progress.
- No polygon budget: high subdivision levels on many objects can exhaust memory; only
  the job timeout bounds a build.
- A damaged image with an intact structure is rejected only if Blender fails to decode
  it; partial JPEG damage may load without an error.
- A texture changed between the check and the load is not detected.
- The install check records files and links only; a new or removed empty folder is missed.
- A real Blender crash during a job and a hung Blender were not provoked (a killed idle
  worker, a zero timeout and fake workers were).
- Worker logs and result files under `out/engine3d/` are never cleaned up.
- `engine3d/blender/` carries GPL-3.0-or-later headers; no licence text file is included.
