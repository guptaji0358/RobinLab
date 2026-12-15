/* ------------------------------------------------------------------
   companion-host.js — owns the companion's <model-viewer> element.

   The element lives on document.body, outside <main>, so the page
   content can be swapped later (companion-nav.js, W2) without touching
   it. js/bot.js fetches and caches the model, then calls RLHost.mount();
   js/bot-companion.js listens for the 'rl-bot-ready' event this fires.
   No behaviour change: the element, attributes and events are the ones
   js/bot.js used to create itself.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var host = null;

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

  // blob: the GLB as a Blob. Returns the viewer element, or null if one exists.
  function mount(blob) {
    if (host) return null;
    var src = URL.createObjectURL(blob);
    var v = document.createElement('model-viewer');
    v.className = 'site-bot';
    v.dataset.companion = 'host';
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
      host = null;
    });
    // An empty slot replaces the viewer's built-in progress line.
    var bar = document.createElement('div');
    bar.slot = 'progress-bar';
    v.appendChild(bar);
    document.body.appendChild(v);
    host = v;
    return v;
  }

  // The current viewer element, or null when none is mounted.
  function element() { return host; }

  window.RLHost = { mount: mount, element: element };
})();
