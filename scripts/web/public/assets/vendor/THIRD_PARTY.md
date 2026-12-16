# Vendored third-party files

Self-hosted for `/3d`. Do not edit them. To upgrade, add a new versioned folder and
update the paths in `js/viewer3d.js` (`/assets/*` is cached for a day).

Both components are licensed under the Apache License 2.0:
<https://www.apache.org/licenses/LICENSE-2.0>

| File | Version | Source | SHA-256 |
| --- | --- | --- | --- |
| `model-viewer-4.4.0/model-viewer.min.js` | 4.4.0 | <https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js> | `18b2e711035aa4705ee281530a55dc2338ff05eed3d70ae16d54105282a75ed5` |
| `draco-1.5.6/draco_decoder.wasm` | 1.5.6 | <https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_decoder.wasm> | `c55a594e8ffd18426d36b27fea9618af3df5e173640a3e56d46f09d76f0574f2` |
| `draco-1.5.6/draco_wasm_wrapper.js` | 1.5.6 | <https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_wasm_wrapper.js> | `e8049906ef3f8f75d3456c22a3f31bfdfe5b5b5bd09ccdec613b9e9a49d554d8` |

- model-viewer: Copyright Google LLC. The bundle includes three.js (MIT) and Lit
  (BSD-3-Clause); their notices are in the file's own comments.
- Draco: Copyright Google LLC.
