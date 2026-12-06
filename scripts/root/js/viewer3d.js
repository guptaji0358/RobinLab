/* viewer3d.js — /3d. Lists the models in assets/3d/manifest.json (written by
   `engine3d/cli.py publish`). Each shows its rendered image; the viewer (~1 MB) and
   the model are fetched only when the visitor asks. If 3D cannot run, the image stays. */
(function () {
  var BASE = 'assets/3d/';
  var VIEWER = 'assets/vendor/model-viewer-4.4.0/model-viewer.min.js';
  var DRACO = 'assets/vendor/draco-1.5.6/';

  function $(id) { return document.getElementById(id); }
  var app = $('td-app');
  if (!app) return;
  var chips = $('td-models'), stage = $('td-stage'), poster = $('td-poster'),
      open = $('td-open'), views = $('td-views'), status = $('td-status'), state = $('td-state'),
      motion = $('td-motion'), clips = $('td-clip'), play = $('td-play');

  var current = null, viewer = null, library = null;

  function say(text) { status.textContent = text; }

  function button(label, pressed, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'col-chip';
    b.textContent = label;
    b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', onClick);
    return b;
  }

  function press(group, pressed) {
    Array.prototype.forEach.call(group.children, function (b) {
      b.setAttribute('aria-pressed', String(b === pressed));
    });
  }

  function hasWebGL2() {
    try {
      var gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return false;
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }

  function loadLibrary() {
    if (library) return library;
    library = new Promise(function (resolve, reject) {
      // Read by model-viewer when it starts; without it Draco comes from a Google CDN.
      self.ModelViewerElement = self.ModelViewerElement || {};
      self.ModelViewerElement.dracoDecoderLocation = new URL(DRACO, location.href).href;
      var s = document.createElement('script');
      s.type = 'module';
      s.src = VIEWER;
      s.onload = function () { customElements.whenDefined('model-viewer').then(resolve); };
      s.onerror = function () { library = null; s.remove(); reject(new Error('viewer')); };
      document.head.appendChild(s);
    });
    return library;
  }

  /* Back to the still image, keeping the button so the visitor can try again. */
  function fallBack(message) {
    if (viewer) viewer.remove();
    viewer = null;
    views.hidden = true;
    motion.hidden = true;
    poster.hidden = false;
    open.hidden = false;
    open.disabled = false;
    say(message);
  }

  /* The distance, aim point and lens come from the camera the image was rendered with. */
  function orbitText(model, angles) {
    return angles[0] + 'deg ' + angles[1] + 'deg ' + (model.radius ? model.radius + 'm' : 'auto');
  }
  function targetText(model) {
    return model.target ? model.target.map(function (n) { return n + 'm'; }).join(' ') : 'auto auto auto';
  }

  function showViews(model) {
    var list = [['Render view', model.orbit], ['Front', [0, 90]], ['Side', [90, 90]], ['Top', [0, 0]]];
    views.textContent = '';
    list.forEach(function (view, index) {
      var b = button(view[0], index === 0, function () {
        press(views, b);
        // Set through a different value first: after dragging, the same string is no change.
        viewer.cameraOrbit = 'auto auto auto';
        viewer.updateComplete.then(function () {
          if (!viewer) return;
          viewer.cameraOrbit = orbitText(model, view[1]);
          viewer.cameraTarget = targetText(model);
          viewer.fieldOfView = model.fov + 'deg';
        });
      });
      views.appendChild(b);
    });
    views.hidden = false;
  }

  /* "FishRef_Swim_Fast" -> "Swim Fast": drop a prefix that every clip shares. */
  function clipLabels(names) {
    var prefix = names.length > 1 ? (names[0].match(/^[^_]+_/) || [''])[0] : '';
    if (!names.every(function (n) { return n.indexOf(prefix) === 0; })) prefix = '';
    return names.map(function (n) { return n.slice(prefix.length).replace(/_/g, ' '); });
  }

  function setPlaying(playing) {
    if (playing) viewer.play(); else viewer.pause();
    play.textContent = playing ? 'Pause' : 'Play';
  }

  function showClips(model) {
    var names = viewer.availableAnimations;
    if (!names.length) return;
    var labels = clipLabels(names);
    clips.textContent = '';
    names.forEach(function (name, index) { clips.add(new Option(labels[index], name)); });
    clips.value = names.indexOf(model.clip) >= 0 ? model.clip : names[0];
    viewer.animationName = clips.value;
    motion.hidden = false;
    var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var v = viewer;
    v.updateComplete.then(function () { if (v === viewer) setPlaying(!still); });
  }

  clips.addEventListener('change', function () {
    if (!viewer) return;
    var v = viewer;
    v.animationName = clips.value;
    v.updateComplete.then(function () { if (v === viewer) setPlaying(true); });
  });
  play.addEventListener('click', function () {
    if (viewer) setPlaying(viewer.paused);
  });

  function view3d() {
    var model = current;
    if (!hasWebGL2()) {
      fallBack('This browser or device cannot show 3D, so here is the rendered image.');
      open.hidden = true;
      return;
    }
    open.disabled = true;
    say('Loading the 3D viewer…');
    loadLibrary().then(function () {
      if (model !== current || viewer) return;
      var v = document.createElement('model-viewer');
      v.setAttribute('alt', '3D model: ' + model.title);
      v.setAttribute('poster', BASE + model.poster);
      v.setAttribute('loading', 'eager');
      v.setAttribute('camera-controls', '');
      v.setAttribute('touch-action', 'pan-y');
      v.setAttribute('tone-mapping', model.tone || 'agx');   // near the render's view transform
      v.setAttribute('environment-image', 'neutral');
      v.setAttribute('shadow-intensity', '0');
      v.setAttribute('camera-orbit', orbitText(model, model.orbit));
      v.setAttribute('camera-target', targetText(model));
      v.setAttribute('field-of-view', model.fov + 'deg');
      // The defaults would clamp a long lens or a camera close to a large floor.
      v.setAttribute('min-field-of-view', '1deg');
      v.setAttribute('max-field-of-view', '120deg');
      if (model.radius) {
        v.setAttribute('min-camera-orbit', 'auto auto ' + model.radius / 10 + 'm');
        v.setAttribute('max-camera-orbit', 'auto auto ' + model.radius * 4 + 'm');
      }
      v.addEventListener('load', function () {
        if (v !== viewer) return;
        poster.hidden = true;
        open.hidden = true;
        showViews(model);
        showClips(model);
        say('Drag to turn, scroll or pinch to zoom.');
      });
      v.addEventListener('error', function () {
        if (v === viewer) fallBack('The 3D model could not be loaded, so here is the rendered image.');
      });
      v.setAttribute('src', BASE + model.model);
      viewer = v;
      stage.appendChild(v);
      say('Loading the model…');
    }, function () {
      if (model === current) fallBack('The 3D viewer could not be loaded, so here is the rendered image.');
    });
  }

  function select(model) {
    current = model;
    fallBack('');
    poster.src = BASE + model.poster;
    poster.alt = 'Rendered image of ' + model.title;
    poster.width = model.width;
    poster.height = model.height;
    stage.style.aspectRatio = model.width + ' / ' + model.height;
    stage.style.setProperty('--td-bg', model.background || '#000');
    open.textContent = 'View in 3D (' + Math.max(1, Math.round(model.bytes / 1024)) + ' KB model)';
  }

  function nothing(message) {
    app.hidden = true;
    state.hidden = false;
    state.textContent = message;
  }

  open.addEventListener('click', view3d);

  // no-cache: file names are hashed, so only the manifest must always be revalidated.
  fetch(BASE + 'manifest.json', { cache: 'no-cache' }).then(function (res) {
    if (res.status === 404) return { models: [] };
    if (!res.ok) throw new Error(res.status);
    return res.json();
  }).then(function (data) {
    var models = data.models || [];
    if (!models.length) return nothing('No 3D models are published yet.');
    models.forEach(function (model, index) {
      var b = button(model.title, index === 0, function () {
        if (model === current) return;
        press(chips, b);
        select(model);
      });
      chips.appendChild(b);
    });
    chips.hidden = models.length < 2;
    app.hidden = false;
    state.hidden = true;
    select(models[0]);
  }).catch(function () {
    nothing('The model list could not be loaded. Please reload the page.');
  });
})();
