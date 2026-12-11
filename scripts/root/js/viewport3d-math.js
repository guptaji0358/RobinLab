/* viewport3d-math.js — camera maths for the /3d viewport. No DOM, no three.js.

   World axes are glTF's (Y up). The camera is yaw about Y, then pitch about its own
   right axis, with no roll and no limits: pitch may pass the poles. Negative pitch
   looks down. Orbiting changes only the camera; nothing here moves the model. */
(function (root) {
  'use strict';

  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function add(a, b, s) { return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]; }

  /* back points from the pivot to the camera. */
  function basis(yaw, pitch) {
    var sy = Math.sin(yaw), cy = Math.cos(yaw), sx = Math.sin(pitch), cx = Math.cos(pitch);
    return { right: [cy, 0, -sy], up: [sy * sx, cx, cy * sx], back: [cx * sy, -sx, cx * cy] };
  }

  function position(view) { return add(view.pivot, basis(view.yaw, view.pitch).back, view.dist); }

  /* World units covered by one screen pixel at the pivot's depth. */
  function unitsPerPixel(view, fov, height) { return 2 * view.dist * Math.tan(fov / 2) / height; }

  /* Pivot after dragging the scene by (dx, dy) pixels: it follows the pointer. */
  function pan(view, dx, dy, fov, height) {
    var b = basis(view.yaw, view.pitch), k = unitsPerPixel(view, fov, height);
    return add(add(view.pivot, b.right, -dx * k), b.up, dy * k);
  }

  /* Centre and distance that fit an axis-aligned box from the current direction. */
  function frame(view, centre, size, fov, aspect, ortho) {
    var b = basis(view.yaw, view.pitch), tv = Math.tan(fov / 2), th = tv * aspect;
    var dist = 0, i, k, c, x, y, z;
    for (i = 0; i < 8; i++) {
      c = [0, 0, 0];
      for (k = 0; k < 3; k++) c[k] = (i >> k & 1 ? 0.5 : -0.5) * size[k];
      x = Math.abs(dot(c, b.right)); y = Math.abs(dot(c, b.up)); z = ortho ? 0 : dot(c, b.back);
      dist = Math.max(dist, x / th + z, y / tv + z);
    }
    return { pivot: centre.slice(), dist: dist * 1.08 };
  }

  /* The angle equal to `to` that is the shortest turn from `from`. */
  function nearest(from, to) {
    var turn = 2 * Math.PI;
    return to + Math.round((from - to) / turn) * turn;
  }

  /* Screen position of a world segment, clipped at the near plane; null if behind. */
  function projectLine(view, fov, width, height, ortho, p, q) {
    var b = basis(view.yaw, view.pitch), eye = position(view), near = view.dist / 100;
    function toCamera(v) {
      var d = add(v, eye, -1);
      return [dot(d, b.right), dot(d, b.up), -dot(d, b.back)];   // z = depth
    }
    var a = toCamera(p), c = toCamera(q);
    if (!ortho) {
      if (a[2] < near && c[2] < near) return null;
      if (a[2] < near) a = add(a, add(c, a, -1), (near - a[2]) / (c[2] - a[2]));
      else if (c[2] < near) c = add(c, add(a, c, -1), (near - c[2]) / (a[2] - c[2]));
    }
    function toScreen(v) {
      var k = height / 2 / (Math.tan(fov / 2) * (ortho ? view.dist : v[2]));
      return [width / 2 + v[0] * k, height / 2 - v[1] * k];
    }
    return [toScreen(a), toScreen(c)];
  }

  var api = { basis: basis, position: position, unitsPerPixel: unitsPerPixel, pan: pan,
    frame: frame, nearest: nearest, projectLine: projectLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLViewportMath = api;
})(this);
