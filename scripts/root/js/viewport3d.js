/* viewport3d.js — Blender-style navigation for a loaded <model-viewer>.

   model-viewer still loads, lights, animates and renders. This file gives its renderer
   a copy of the camera that only this file moves, so model-viewer's own orbit limits no
   longer apply. It relies on the internal "scene" object of the pinned, self-hosted
   4.4.0 build: re-check that when upgrading the vendor folder. */
(function () {
  'use strict';
  var M = window.RLViewportMath;
  var RAD = Math.PI / 180;
  var SVG = 'http://www.w3.org/2000/svg';
  // Blender's axis names (Z up) expressed in glTF world directions (Y up).
  var AXES = [
    { name: 'X', dir: [1, 0, 0], color: '#f0505e', views: ['Right', 'Left'] },
    { name: 'Y', dir: [0, 0, -1], color: '#7cc62d', views: ['Back', 'Front'] },
    { name: 'Z', dir: [0, 1, 0], color: '#3f8ef0', views: ['Top', 'Bottom'] }
  ];
  var VIEWS = {   // yaw, pitch in degrees
    Front: [0, 0], Back: [180, 0], Right: [90, 0], Left: [-90, 0], Top: [0, -90], Bottom: [0, 90]
  };

  function el(name, attrs, parent) {
    var node = name === 'canvas' || name === 'div' ? document.createElement(name) : document.createElementNS(SVG, name);
    for (var key in attrs) node.setAttribute(key, attrs[key]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function sceneOf(viewer) {
    for (var o = viewer; o; o = Object.getPrototypeOf(o)) {
      var found = Object.getOwnPropertySymbols(o).filter(function (s) { return s.description === 'scene'; })[0];
      if (found) return viewer[found];
    }
    return null;
  }

  /* options: home {orbit:[theta,phi] deg, radius, target, fov}, onChange(state).
     Returns null if the viewer's camera cannot be reached. */
  function attach(stage, viewer, options) {
    var scene = sceneOf(viewer);
    if (!scene || !scene.camera) return null;
    var camera = scene.camera.clone();   // model-viewer's controls keep moving the original
    scene.camera = camera;

    var centre = viewer.getBoundingBoxCenter(), dims = viewer.getDimensions();
    var box = { centre: [centre.x, centre.y, centre.z], size: [dims.x, dims.y, dims.z] };
    var span = Math.max(Math.hypot(dims.x, dims.y, dims.z), 1e-6);
    var home = options.home;
    var fov = home.fov * RAD;
    var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var ortho = false, axesOn = true, frameId = 0, last = 0, dead = false;
    var homeView = {
      yaw: home.orbit[0] * RAD, pitch: (home.orbit[1] - 90) * RAD,
      dist: home.radius || span * 3, pivot: (home.target || box.centre).slice()
    };
    var limits = { min: Math.min(span, homeView.dist) / 20, max: Math.max(span, homeView.dist) * 8 };

    function copy(v) { return { yaw: v.yaw, pitch: v.pitch, dist: v.dist, pivot: v.pivot.slice() }; }
    var view = copy(homeView), goal = copy(homeView);

    var overlay = el('canvas', { 'class': 'td-axes', 'aria-hidden': 'true' }, stage);
    var gizmo = el('svg', { 'class': 'td-gizmo', viewBox: '-50 -50 100 100', role: 'group', 'aria-label': 'View orientation' }, stage);

    /* ---- drawing ---- */

    function applyCamera(width, height) {
      // The model sits at scene.target (minus the aim point); it is never rotated here.
      var o = scene.target.position, p = M.position(view);
      camera.position.set(p[0] + o.x, p[1] + o.y, p[2] + o.z);
      camera.rotation.set(view.pitch, view.yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
      var aspect = width / height, tan = Math.tan(fov / 2);
      var far = view.dist + span * 10;
      if (ortho) {
        var h = view.dist * tan;
        camera.projectionMatrix.makeOrthographic(-h * aspect, h * aspect, h, -h, -far, far, camera.coordinateSystem);
      } else {
        var near = Math.max(view.dist / 100, far / 10000), t = near * tan;
        camera.projectionMatrix.makePerspective(-t * aspect, t * aspect, t, -t, near, far, camera.coordinateSystem);
      }
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.isOrthographicCamera = ortho;
      camera.isPerspectiveCamera = !ortho;
      scene.queueRender();
    }

    function drawAxes(width, height) {
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
        overlay.width = Math.round(width * ratio);
        overlay.height = Math.round(height * ratio);
      }
      var g = overlay.getContext('2d');
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      if (!axesOn) return;
      var zero = [0, 0, 0];   // the model's own origin
      AXES.forEach(function (axis) {
        [1, -1].forEach(function (sign) {
          var end = axis.dir.map(function (n) { return n * span * 0.75 * sign; });
          var line = M.projectLine(view, fov, width, height, ortho, zero, end);
          if (!line) return;
          g.globalAlpha = sign > 0 ? 0.85 : 0.3;
          g.strokeStyle = axis.color;
          g.lineWidth = 1.25;
          g.beginPath();
          g.moveTo(line[0][0], line[0][1]);
          g.lineTo(line[1][0], line[1][1]);
          g.stroke();
          if (sign > 0) {
            g.fillStyle = axis.color;
            g.font = '600 11px system-ui, sans-serif';
            g.fillText(axis.name, line[1][0] + 3, line[1][1] - 3);
          }
        });
      });
      g.globalAlpha = 1;
    }

    var balls = [];
    el('circle', { r: 48, 'class': 'td-gizmo-back' }, gizmo);
    AXES.forEach(function (axis) {
      [1, -1].forEach(function (sign) {
        var name = axis.views[sign > 0 ? 0 : 1];
        // axis.views is [seen from +axis, seen from -axis].
        var group = el('g', { 'class': 'td-gizmo-axis', role: 'button', tabindex: '0', 'aria-label': name + ' view' });
        var title = el('title', {}, group);
        title.textContent = name + ' view';
        var stem = sign > 0 ? el('line', { stroke: axis.color, 'stroke-width': 2.5, x1: 0, y1: 0 }) : null;
        el('circle', { r: sign > 0 ? 9 : 7, fill: sign > 0 ? axis.color : '#1a1d22', stroke: axis.color, 'stroke-width': 2 }, group);
        if (sign > 0) el('text', { 'text-anchor': 'middle', dy: '0.36em' }, group).textContent = axis.name;
        group.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); snap(name); }
        });
        balls.push({ group: group, stem: stem, name: name, dir: axis.dir.map(function (n) { return n * sign; }) });
      });
    });

    function drawGizmo() {
      var b = M.basis(view.yaw, view.pitch);
      function dot(a, c) { return a[0] * c[0] + a[1] * c[1] + a[2] * c[2]; }
      balls.forEach(function (ball) {
        ball.x = dot(ball.dir, b.right) * 36;
        ball.y = -dot(ball.dir, b.up) * 36;
        ball.depth = dot(ball.dir, b.back);
      });
      // Farthest first, so near axes are drawn on top. Skip the re-append while one has focus.
      var focused = gizmo.contains(document.activeElement);
      balls.slice().sort(function (a, c) { return a.depth - c.depth; }).forEach(function (ball) {
        ball.group.querySelector('circle').setAttribute('cx', ball.x);
        ball.group.querySelector('circle').setAttribute('cy', ball.y);
        var text = ball.group.querySelector('text');
        if (text) { text.setAttribute('x', ball.x); text.setAttribute('y', ball.y); }
        if (ball.stem) { ball.stem.setAttribute('x2', ball.x); ball.stem.setAttribute('y2', ball.y); }
        if (focused && ball.group.parentNode) return;
        if (ball.stem) gizmo.appendChild(ball.stem);
        gizmo.appendChild(ball.group);
      });
    }

    function draw() {
      var width = viewer.clientWidth, height = viewer.clientHeight;
      if (!width || !height) return;
      applyCamera(width, height);
      drawAxes(width, height);
      drawGizmo();
    }

    /* ---- movement: `goal` is set by input, `view` eases towards it ---- */

    function tick(now) {
      frameId = 0;
      if (dead) return;
      var k = still ? 1 : 1 - Math.exp(-Math.min(Math.max(now - last, 1), 100) / 45);
      last = now;
      var left = 0;
      function ease(from, to, scale) {
        var next = from + (to - from) * k;
        left = Math.max(left, Math.abs(to - next) / scale);
        return next;
      }
      view.yaw = ease(view.yaw, goal.yaw, 1);
      view.pitch = ease(view.pitch, goal.pitch, 1);
      view.dist = Math.exp(ease(Math.log(view.dist), Math.log(goal.dist), 1));
      view.pivot = view.pivot.map(function (n, i) { return ease(n, goal.pivot[i], span); });
      if (left < 0.0005) view = copy(goal);
      draw();
      if (left >= 0.0005) frameId = requestAnimationFrame(tick);
    }

    function move() {
      if (!frameId && !dead) {
        last = performance.now() - 16;
        frameId = requestAnimationFrame(tick);
      }
    }

    function state() { if (options.onChange) options.onChange({ ortho: ortho, axes: axesOn }); }

    function orbit(dYaw, dPitch) { goal.yaw += dYaw; goal.pitch += dPitch; move(); }
    function panBy(dx, dy) { goal.pivot = M.pan(goal, dx, dy, fov, viewer.clientHeight || 1); move(); }
    function zoom(factor) { goal.dist = Math.min(limits.max, Math.max(limits.min, goal.dist * factor)); move(); }
    /* Past a pole the picture is upside down, so horizontal drag is reversed, as in Blender. */
    function yawSign() { return Math.cos(goal.pitch) < -1e-6 ? -1 : 1; }

    function snap(name) {
      goal.yaw = M.nearest(view.yaw, VIEWS[name][0] * RAD);
      goal.pitch = M.nearest(view.pitch, VIEWS[name][1] * RAD);
      move();
    }
    function frameModel() {
      var fit = M.frame(goal, box.centre, box.size, fov, viewer.clientWidth / viewer.clientHeight, ortho);
      goal.pivot = fit.pivot;
      goal.dist = fit.dist;
      limits.max = Math.max(limits.max, fit.dist * 4);
      move();
    }
    function reset() {
      goal = copy(homeView);
      goal.yaw = M.nearest(view.yaw, homeView.yaw);
      goal.pitch = M.nearest(view.pitch, homeView.pitch);
      ortho = false;
      state();
      move();
    }
    function setOrtho(on) { ortho = on; state(); draw(); }
    function setAxes(on) { axesOn = on; state(); draw(); }

    /* ---- input ---- */

    var pointers = {};   // id -> {x, y, mode}
    var dragged = false;
    var listeners = [];
    function on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      listeners.push(function () { target.removeEventListener(type, fn, opts); });
    }

    function down(e) {
      if (e.button > 2) return;
      e.preventDefault();   // also stops the middle-button autoscroll
      if (!Object.keys(pointers).length) dragged = false;
      var panning = e.button === 1 || e.button === 2 || e.shiftKey;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY, mode: panning ? 'pan' : 'orbit', sign: yawSign() };
      // Capturing on the gizmo would retarget the click away from its axis, so wait for movement.
      if (!gizmo.contains(e.target)) {
        e.currentTarget.setPointerCapture(e.pointerId);
        viewer.focus({ preventScroll: true });
      }
    }

    function moved(e) {
      var p = pointers[e.pointerId];
      if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!dragged && Math.hypot(dx, dy) < 3) return;
      if (!dragged && !e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
      dragged = true;
      var ids = Object.keys(pointers);
      if (ids.length === 2) {   // two fingers: pinch to zoom, move together to pan
        var other = pointers[ids[0] === String(e.pointerId) ? ids[1] : ids[0]];
        var before = Math.hypot(p.x - other.x, p.y - other.y);
        var after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (before && after) zoom(before / after);
        panBy(dx / 2, dy / 2);
      } else if (p.mode === 'pan') {
        panBy(dx, dy);
      } else {
        var turn = 2 * Math.PI / (viewer.clientHeight || 1);
        orbit(-dx * turn * p.sign, -dy * turn);
      }
      p.x = e.clientX;
      p.y = e.clientY;
    }

    function up(e) { delete pointers[e.pointerId]; }

    [viewer, gizmo].forEach(function (target) {
      on(target, 'pointerdown', down);
      on(target, 'pointermove', moved);
      on(target, 'pointerup', up);
      on(target, 'pointercancel', up);
      on(target, 'lostpointercapture', up);
      on(target, 'contextmenu', function (e) { e.preventDefault(); });
      on(target, 'mousedown', function (e) { if (e.button === 1) e.preventDefault(); });
    });

    on(window, 'pointerup', up);

    on(gizmo, 'click', function (e) {
      if (dragged) return;
      var hit = balls.filter(function (ball) { return ball.group.contains(e.target); })[0];
      if (hit) snap(hit.name);
    });

    on(viewer, 'wheel', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var step = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      zoom(Math.exp(Math.max(-300, Math.min(300, step)) * 0.0015));
    }, { passive: false });

    var STEP = 15 * RAD;
    on(viewer, 'keydown', function (e) {
      if (e.altKey || e.metaKey) return;
      var key = e.key, numpad = /^Numpad\d$/.test(e.code) ? e.code.slice(6) : key;
      var views = { '1': ['Front', 'Back'], '3': ['Right', 'Left'], '7': ['Top', 'Bottom'] };
      if (views[numpad]) snap(views[numpad][e.ctrlKey ? 1 : 0]);
      else if (e.ctrlKey) return;
      else if (key.indexOf('Arrow') === 0) {
        var x = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
        var y = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
        if (e.shiftKey) panBy(-x * 40, -y * 40);
        else orbit(x * STEP * yawSign(), y * STEP);
      } else if (numpad === '5') setOrtho(!ortho);
      else if (key === '+' || key === '=') zoom(1 / 1.2);
      else if (key === '-') zoom(1.2);
      else if (key === 'f' || key === 'F' || key === '.') frameModel();
      else if (key === 'r' || key === 'R' || key === 'Home') reset();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    var resize = new ResizeObserver(function () { draw(); });
    resize.observe(viewer);
    draw();
    state();

    return {
      frame: frameModel,
      reset: reset,
      setOrtho: setOrtho,
      setAxes: setAxes,
      /* For checks: the current camera state, and where the model is. */
      inspect: function () {
        return { view: copy(view), ortho: ortho, camera: camera.position.toArray(),
          model: scene.target.position.toArray().concat(scene.rotation.y) };
      },
      destroy: function () {
        dead = true;
        cancelAnimationFrame(frameId);
        resize.disconnect();
        listeners.forEach(function (off) { off(); });
        overlay.remove();
        gizmo.remove();
      }
    };
  }

  window.RLViewport = { attach: attach };
})();
