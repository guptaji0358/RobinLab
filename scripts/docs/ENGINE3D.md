# RobinLab 3D Engine

Offline rendering on this machine; the website receives finished files. Done: M1
(scene spec v1, `validate`, headless worker, unchanged-install check), M2 (scene
building: geometry, materials, image textures, lights, camera), M3 (EEVEE and
Cycles stills, checked GLB export) and M4 (benchmarks, HDRI, output cache, several
specs per Blender process) and M5 (`publish` and the `/3d` web viewer).

## Layout

| Path (under `scripts/`) | Role | May import `bpy` |
| --- | --- | --- |
| `engine3d/core/` | spec validation, worker client, jobs, output cache, benchmarks, install check | no |
| `engine3d/blender/` | code that runs inside Blender (GPL-3.0-or-later) | yes |
| `engine3d/cli.py` | command line entry point | no |
| `engine3d/examples/` | valid example specs | - |
| `engine3d/benchmarks/` | five benchmark scenes and the script that writes them | no |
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
| `world` | object | HDRI lighting and background |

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

**World** (optional): `hdri`* path of a `.hdr` file (same path rules as textures);
`strength` 0..1000 (default 1); `rotation` radians about Z (default 0). Without the
key the spec hash is the same as before the world existed.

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

**HDRI:** a Radiance RGBE file (`#?RADIANCE` or `#?RGBE`,
`FORMAT=32-bit_rle_rgbe`, size line `-Y height +X width`), run-length encoded or
flat, with every row present. The same size and total limits as textures apply, and
the file counts towards the totals. It is read as linear colour.

## Scene building

| Primitive | Meaning of `size` (s) | Mesh before modifiers |
| --- | --- | --- |
| `cube` | edge s | 6 faces |
| `plane` | edge s, in XY | 1 face |
| `uv_sphere` | diameter s | 32 segments, 16 rings; faces and edges are re-ordered so exports repeat |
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
Without `world` the background is black; with it the HDRI lights the scene and
fills the background. Nothing is saved to a `.blend` file.

## Rendering

```
python scripts/engine3d/cli.py render <spec.json>... [--output F.png] [--no-cache] [--json] [--timeout S]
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
python scripts/engine3d/cli.py export <spec.json>... [--output F.glb] [--no-draco] [--no-cache] [--json] [--timeout S]
```

Default timeout 600 s; default file `out/engine3d/exports/<name>-<hash12>.glb`
(`-plain` is added with `--no-draco`).

- Contents: objects (names are the spec ids), hierarchy, modifiers applied, materials,
  textures and the camera. Z-up becomes Y-up.
- **No lights** (glTF has no area lights; the web page lights the model itself) and
  no world. Omitted light ids, an omitted world and materials no object uses are
  listed as warnings.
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

## Several specs

`render` and `export` accept several specs and run them in one Blender process, which
starts only if some spec is not in the cache. `--timeout` applies to each job. A spec
that fails is reported and the others still run; the exit code is the highest one.
`--output` needs exactly one spec. `--json` prints one object per line, each with
`spec` (the path as given). If Blender cannot start, it is not tried again for the
remaining specs.

A shared process does not always give the same bytes as a fresh one. In the M4
benchmarks two of the five renders sometimes differed by at most 1 of 255 in a few
pixels (31 and 1 of 518,400). The cause was not identified.

## Output cache

`render` and `export` keep each successful output in `out/engine3d/cache/` and reuse
it while the key is unchanged. The key is a SHA-256 over: operation, spec hash,
SHA-256 of every file the spec names, `draco` (export), the source of
`engine3d/core/` and `engine3d/blender/`, and the Blender executable's path, size and
modification time. `--json` results carry `cache`: `hit`, `miss` or `off`
(`--no-cache`, or no Blender executable).

- A hit starts no Blender; its `outputs.seconds` is empty and `outputs.made_in_s`
  holds the original times.
- Not stored: failed jobs, and jobs during which a named file, the engine source or
  Blender changed (a warning says so).
- An entry whose output no longer matches its SHA-256 is ignored with a warning and
  made again.
- **Not in the key:** graphics driver (EEVEE), operating system, other files of the
  Blender install. Use `--no-cache` after changing those.
- Nothing removes old entries; deleting the folder is safe.

## Publishing to the website

```
python scripts/engine3d/cli.py publish <spec.json>... [--title T] [--dest DIR] [--timeout S]
```

For each spec: export a Draco GLB and render the fallback image (both use the cache),
copy them to `scripts/root/assets/3d/<name>/` under content-hashed names, and list
the model in `assets/3d/manifest.json`. Publishing the same `name` again replaces its
files and keeps its place and title. A model above 5 MiB is refused and changes
nothing; so is a manifest that cannot be read. `--title` needs one spec; the default
title comes from `name`. Commit `assets/3d/`; nothing is deployed by publishing.
To remove a model, delete its folder and its manifest entry.

Manifest entry: `slug`, `title`, `model`, `poster` (paths relative to `assets/3d/`),
`bytes`, `width`, `height`, `spec_hash`, and the spec camera for the viewer: `orbit`
(`[theta, phi]` degrees, Y-up), `fov` (vertical, degrees), `target` and `radius`.
`target` is the point on the camera's view line nearest the scene origin, `radius`
its distance; both are `null` if the origin is behind the camera, and the viewer
then frames the whole model. Keep the subject near the origin.

## Models from the bucket

```
python scripts/engine3d/cli.py sync [--force] [--prune] [--dest DIR] [--timeout S]
```

Publishes every `.blend` under `3D-Model/` in the bucket `robinlabdev/robinvault`
(read only; needs the `hf` command). Add or replace a file there, then run `sync`.
The page title is the file name; the id is the file name in lower case with `-`.
A file is remade only if its content or the pipeline code changed, or with `--force`.
A failed file keeps its previously published version. A model whose file left the
bucket stays until `--prune`. `sync` itself commits and deploys nothing.
`deploy.bat` runs `sync` first and deploys nothing if it fails; a manual
`wrangler pages deploy` does not run it.

What a file needs: a scene camera (the image and the opening view), textures packed
into the file, and materials glTF can carry (Principled BSDF with image textures;
procedural nodes are lost without any warning). Textures are stored as WebP, meshes
Draco compressed, and the 5 MiB budget applies. Animation clips are exported; where
objects list clips as NLA tracks, clips in no track are left out. Lights are not
exported. The `.blend` is never saved and its scripts are not run
(`--disable-autoexec`). That is not a sandbox: only put your own files in the folder.

The image uses the file's render engine and size (longest side at most 1920; samples
capped at 64 for EEVEE, 128 for Cycles). An orthographic camera is shown in the
viewer with a 10 degree lens. Downloads and logs are in `out/engine3d/blend/`.

## Web viewer (`/3d`)

`3d.html`, `js/viewer3d.js`, `css/viewer3d.css`; `<model-viewer>` 4.4.0 and the Draco
1.5.6 decoder are self-hosted (`assets/vendor/THIRD_PARTY.md`). The page shows the
rendered image; the viewer (1.04 MiB, 289 KB gzipped), decoder and model are fetched
only after **View in 3D**. The image stays if there is no WebGL 2 or the viewer or
model fails to load. A model with
clips gets a clip list and Play/Pause; it does not start by itself if the visitor
prefers reduced motion.

### Viewport navigation

`js/viewport3d.js` (input, gizmo, axes) and `js/viewport3d-math.js` (camera maths,
tested by `tests/viewport3d.test.mjs`). Drag orbits with no angle limits, middle-,
right- or Shift-drag pans, the wheel zooms; Perspective/Orthographic, Frame model,
Reset view (back to the render's camera), a clickable orientation gizmo and axis lines.
Keys: arrows, `+`/`-`, `1`/`3`/`7` (Ctrl: opposite), `5`, `F`, `R`. Touch: one finger
orbits, two pan and pinch. Only the camera moves; the model is never transformed.

`<model-viewer>` still loads and renders, but runs without `camera-controls`: its
renderer is given a copy of its camera that the viewport owns. This uses the library's
internal `scene` object, so **re-test navigation before upgrading the vendor folder**.
Axis names follow Blender (Z up; glTF -Z is Blender +Y). Axis lines are an overlay, so
they are not hidden behind the model.

The viewer uses AgX tone mapping and a neutral environment. Compared by eye with the
render (three example scenes published temporarily): framing matches; the viewer is
flatter and lighter, has no shadows and none of the spec's lights, and shows black
where nothing is modelled. It is a model inspector, not a preview of the render.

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

## Benchmarks

```
python scripts/engine3d/cli.py bench --label NAME [--mode cold|cached|batch] [--runs 5] [--warmup 1] [spec...]
python scripts/engine3d/cli.py bench --compare BEFORE AFTER
```

One sample is the wall time of one `cli.py` process. `cold` runs one command per
scene and operation without the cache, `cached` the same with it (the warm-up round
fills it), `batch` one command per operation for all scenes without the cache. Each
sample records CPU load (over the second before it), free memory, peak memory, build
and render seconds and a hash of the output (PNG: header and pixels only). Scenes
take turns within a round. Results: `out/engine3d/bench/NAME.json`. A label cannot be
reused. Comparing with a `batch` result adds up the one-per-scene times of each round.

| Scene (`engine3d/benchmarks/`) | Render settings | What it stresses |
| --- | --- | --- |
| `1-primitive` | EEVEE 960x540, 32 samples | smallest useful scene |
| `2-mechanical` | Cycles 640x360, 32, denoise | many parented objects with bevels |
| `3-product` | Cycles 960x540, 64, denoise | textures, metal, soft lights |
| `4-organic` | Cycles 640x360, 32, denoise | high subdivision levels |
| `5-environment` | EEVEE 960x540, 64 | nine lights and an HDRI |

`make_scenes.py` writes the scenes and their self-made images; changing a scene makes
older numbers incomparable.

## Running (from the repository root, PowerShell)

```powershell
$env:PYTHONPYCACHEPREFIX = "$PWD\out\pycache"
python -m unittest discover -s scripts/tests/engine3d
python scripts/engine3d/cli.py validate scripts/engine3d/examples/showcase.scene.json
python scripts/engine3d/cli.py build scripts/engine3d/examples/textured.scene.json
python scripts/engine3d/cli.py render scripts/engine3d/examples/showcase.scene.json
python scripts/engine3d/cli.py export scripts/engine3d/examples/textured.scene.json
python scripts/engine3d/cli.py bench --label cold-1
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

M4 complete on 2026-11-29. Verified: 179 engine tests (178 pass, 1 skipped as
above); the Blender install still matches the M3 SHA-256 record. Measurements on this
machine only, median of 5 counted runs after 1 warm-up, no failed runs. Baseline
(code before the cache) against the cache and batch code, seconds:

| Case | Baseline | No cache | Cache hit |
| --- | --- | --- | --- |
| primitive render | 3.27 | 3.18 | 0.37 |
| primitive export | 1.29 | 1.33 | 0.38 |
| mechanical render | 5.37 | 4.55 | 0.38 |
| mechanical export | 1.58 | 1.55 | 0.38 |
| product render | 29.66 | 28.21 | 0.42 |
| product export | 1.76 | 1.42 | 0.45 |
| organic render | 6.94 | 6.40 | 0.41 |
| organic export | 2.77 | 2.63 | 0.38 |
| environment render | 5.83 | 5.59 | 0.41 |
| environment export | 1.48 | 1.35 | 0.40 |

| All five scenes | One process each (sum) | One shared process |
| --- | --- | --- |
| render, baseline code | 50.88 | - |
| render, M4 code | 49.47 | 48.37 |
| export, baseline code | 8.96 | - |
| export, M4 code | 8.69 | 3.82 |

- A cache hit is 3.4 to 71 times faster than the baseline; it helps only when
  nothing in the key changed. A first render is not faster.
- A shared process makes exports 2.3 times faster. For renders the gain is within the
  run-to-run noise, and peak memory rose from at most 1,613 MiB to 2,276 MiB.
- "No cache" against baseline (up to 1.2 times) is noise: the code that builds and
  renders did not get faster. Single samples varied by up to 2 times.
- Rendered pixels were identical between baseline and M4 with one process per scene.
- No 20 times figure is claimed for iteration in general.
- After these measurements a fix made `uv_sphere` exports repeatable (Blender 5.3.0
  returned its faces and edges in a different order in each process). Its effect on
  the timings was not measured.

M3 complete on 2026-11-29. Verified: 154 engine tests (153 pass, 1 skipped as above),
including renders in both engines with pixel checks (colour, texture orientation,
OpenGL normal-map direction, Cycles repeatability) and exports with the packed
metallic-roughness pixels; all three examples render and export; the exported files,
Draco included, import back into Blender 5.3.0; the Blender install still matches the
M2 SHA-256 record. Plan and research: `out/engine3d-phase0/` (git-ignored).

M5 complete on 2026-12-04, with no models published yet. Checked by hand in the app's
browser pane: lazy load, all files self-hosted, camera buttons, model switching, the
fallbacks, empty list and a 375 px screen. Not checked: real phones, touch gestures,
Safari, Firefox, the deployed site. The page itself has no automated test. Next: M6
(validation).

Added 2026-12-04: `sync`, with two animated fish published from the bucket (2.2 and
2.6 MiB). Checked in the browser pane: both load and animate, clip switching and
pause. Their scripts were not run. Real phones and the deployed site were not checked.

Known limitations:
- Exports were not opened in any viewer other than Blender, and not run through the
  Khronos glTF validator. Web appearance (lighting, tone mapping) is an M5 question.
- Rendered-image tests check small controlled scenes, not whole-image references.
- The cache key misses the graphics driver, operating system and Blender files other
  than the executable; the cache is never cleaned up.
- Each command line call that misses the cache starts a new Blender process. There
  is no background service or job queue.
- GLB files of the product benchmark can still differ in bytes from run to run.
  Without Draco the difference is in the last bit of some texture coordinates
  (about 6e-8) on its bevelled, textured cylinders. With Draco one compressed mesh
  sometimes differed; that mesh data was not decoded. The cause was not confirmed.
- Benchmarks ran on one machine; peak memory is that of the Blender worker.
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
