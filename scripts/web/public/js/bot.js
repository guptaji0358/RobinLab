/* ------------------------------------------------------------------
   bot.js — the website bot, shown in the bottom-right corner of the
   home page. Display only. The model URL is RL_LINKS.bot.model
   (js/links.js); while it is empty, nothing is loaded or shown.

   The model is about 108 MB, and one long download of it failed. So it
   is fetched in small pieces, each retried on its own, then kept in the
   Cache API so later visits do not download it again. A new model needs
   a new file name (URL), or returning visitors keep the old one.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var url = window.RL_LINKS && RL_LINKS.bot && RL_LINKS.bot.model;
  if (!url || !window.customElements || !window.WebGLRenderingContext ||
      !window.fetch || !window.AbortController) return;

  var PIECE = 2 * 1024 * 1024;  // bytes per request
  var PARALLEL = 3;
  var TRIES = 5;
  var TIMEOUT = 120000;         // ms allowed for one piece
  var CACHE = 'rl-bot';

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function piece(start, end, attempt) {
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, TIMEOUT);
    return fetch(url, { headers: { Range: 'bytes=' + start + '-' + end }, signal: stop.signal })
      .then(function (r) {
        if (r.status !== 206) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then(function (data) {
        clearTimeout(timer);
        return data;
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (attempt >= TRIES) throw err;
        return wait(1000 * attempt).then(function () { return piece(start, end, attempt + 1); });
      });
  }

  function download() {
    return piece(0, PIECE - 1, 1).then(function (first) {
      // A GLB states its total length in bytes 8-11 of its header.
      var total = new DataView(first).getUint32(8, true);
      var parts = [first];
      var next = 1;
      var count = Math.ceil(total / PIECE);

      function worker() {
        if (next >= count) return Promise.resolve();
        var i = next++;
        var end = Math.min((i + 1) * PIECE, total) - 1;
        return piece(i * PIECE, end, 1).then(function (data) {
          parts[i] = data;
          return worker();
        }, function (err) {
          next = count;  // give up: stop the other workers too
          throw err;
        });
      }

      var workers = [];
      for (var n = 0; n < PARALLEL; n++) workers.push(worker());
      return Promise.all(workers).then(function () {
        var blob = new Blob(parts, { type: 'model/gltf-binary' });
        if (blob.size !== total) throw new Error('incomplete model');
        return blob;
      });
    });
  }

  // Storage can be unavailable (private window, full disk): never fatal.
  function model() {
    if (!window.caches) return download();
    return caches.open(CACHE).then(function (cache) {
      return cache.match(url).then(function (hit) {
        if (hit) return hit.blob();
        return download().then(function (blob) {
          cache.put(url, new Response(blob)).catch(function () {});
          return blob;
        });
      });
    }, download);
  }

  function viewer() {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.type = 'module';
      s.src = 'assets/vendor/model-viewer-4.4.0/model-viewer.min.js';
      s.onload = function () { customElements.whenDefined('model-viewer').then(resolve); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // The model's expression layer draws white shapes over the eyes painted
  // on its face. Make that layer invisible (revisit if expressions are used).
  function hideOverlayEyes(v) {
    v.model.materials.forEach(function (m) {
      if (m.name !== 'MAT_Expression_Glow') return;
      m.setAlphaMode('BLEND');
      m.pbrMetallicRoughness.setBaseColorFactor([0, 0, 0, 0]);
      m.setEmissiveFactor([0, 0, 0]);
    });
  }

  function show() {
    Promise.all([model(), viewer()]).then(function (done) {
      var src = URL.createObjectURL(done[0]);
      var v = document.createElement('model-viewer');
      v.className = 'site-bot';
      v.setAttribute('loading', 'eager');
      v.setAttribute('src', src);
      v.setAttribute('alt', 'RobinLabs website bot');
      v.setAttribute('interaction-prompt', 'none');
      v.addEventListener('load', function () {
        URL.revokeObjectURL(src);
        hideOverlayEyes(v);
        // Lets js/bot-companion.js start once the model is ready.
        document.dispatchEvent(new CustomEvent('rl-bot-ready', { detail: v }));
      });
      v.addEventListener('error', function () {
        console.warn('bot: the model could not be displayed');
        v.remove();
      });
      // An empty slot replaces the viewer's built-in progress line.
      var bar = document.createElement('div');
      bar.slot = 'progress-bar';
      v.appendChild(bar);
      document.body.appendChild(v);
    }).catch(function (err) {
      console.warn('bot: the model could not be loaded', err);
    });
  }

  // The model is large: start only after the page itself has loaded.
  if (document.readyState === 'complete') show();
  else window.addEventListener('load', show);
})();
