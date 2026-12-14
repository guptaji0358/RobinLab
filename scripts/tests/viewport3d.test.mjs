// Camera maths of the /3d viewport. Run: node --test scripts/tests/viewport3d.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('../root/js/viewport3d-math.js');
const near = (a, b) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 1e-9, `${a} != ${b}`));
const view = (over = {}) => ({ yaw: 0, pitch: 0, dist: 2, pivot: [0, 0, 0], ...over });
const fov = Math.PI / 2;   // tan(fov/2) = 1

test('orbit keeps the distance and passes the poles', () => {
  for (const pitch of [0, -Math.PI / 2, -2.5, 4, -9]) {
    const p = M.position(view({ pitch, yaw: 1.3 }));
    assert.ok(Math.abs(Math.hypot(...p) - 2) < 1e-9);
  }
  near(M.position(view({ pitch: -Math.PI / 2 })), [0, 2, 0]);
  near(M.position(view({ pitch: -Math.PI })), [0, 0, -2]);
  near(M.basis(0, -Math.PI).up, [0, -1, 0]);   // upside down, not clamped
});

test('pan moves the pivot with the pointer, in the screen plane', () => {
  near(M.pan(view(), 100, 0, fov, 400), [-1, 0, 0]);
  near(M.pan(view(), 0, 100, fov, 400), [0, 1, 0]);
  near(M.pan(view({ yaw: Math.PI / 2 }), 100, 0, fov, 400), [0, 0, 1]);
});

test('frame centres the box and fits it', () => {
  const ortho = M.frame(view(), [1, 2, 3], [4, 2, 2], fov, 1, true);
  near(ortho.pivot, [1, 2, 3]);
  assert.ok(Math.abs(ortho.dist - 2 * 1.08) < 1e-9);
  const persp = M.frame(view(), [0, 0, 0], [4, 2, 2], fov, 1, false);
  assert.ok(persp.dist > ortho.dist);   // the near face needs more room
});

test('nearest takes the short way round', () => {
  assert.ok(Math.abs(M.nearest(4 * Math.PI + 0.1, 0) - 4 * Math.PI) < 1e-9);
});

test('lines project to the screen and clip behind the camera', () => {
  near(M.projectLine(view(), fov, 400, 400, false, [0, 0, 0], [1, 0, 0])[1], [300, 200]);
  assert.equal(M.projectLine(view(), fov, 400, 400, false, [0, 0, 5], [1, 0, 5]), null);
  const clipped = M.projectLine(view(), fov, 400, 400, false, [0, 0, 0], [0, 0, 9]);
  assert.ok(clipped.flat().every(Number.isFinite));
});

test('the vendored viewer still has the internals the viewport uses', () => {
  const lib = readFileSync(new URL('../root/assets/vendor/model-viewer-4.4.0/model-viewer.min.js', import.meta.url), 'utf8');
  assert.ok(lib.includes('Symbol("scene")'));
  assert.ok(lib.includes('queueRender(){'));
});
