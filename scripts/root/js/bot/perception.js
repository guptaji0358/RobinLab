/* ------------------------------------------------------------------
   bot/perception.js — what the robot can sense about the page. Read-only.

   snapshot(env) builds one observation. env is injected so the module
   can be tested without a browser:
     env.now            () => ms timestamp
     env.scrollY        number
     env.innerHeight    number
     env.docHeight      number   (scrollable document height)
     env.hidden         boolean  (document.hidden)
     env.lastActivityAt number   (ms of last pointer/key/scroll, 0 if none)
     env.lastVisitAt    number   (ms of previous visit, 0 if none)
     env.hour           0–23
     env.elementsFor    (affordance) -> { top, bottom } | null  (viewport rect)

   Observation:
     { scrollFrac, inView: [affordance ids], idleMs, sinceVisitMs,
       visitorActive, hidden, hour }

   start(target, onActivity) wires pointer/key/scroll listeners that only
   record a timestamp. It writes no DOM and returns a stop() function.
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var ACTIVE_WINDOW_MS = 4000;  // a visitor action this recent counts as present

  function snapshot(env, registry) {
    var now = env.now();
    var max = Math.max(1, env.docHeight - env.innerHeight);
    var scrollFrac = Math.min(1, Math.max(0, env.scrollY / max));

    var inView = [];
    registry.list().forEach(function (a) {
      var r = env.elementsFor(a);
      if (r && r.bottom > 0 && r.top < env.innerHeight) inView.push(a.id);
    });

    var last = env.lastActivityAt || 0;
    var idleMs = last ? Math.max(0, now - last) : Infinity;
    var lastVisit = env.lastVisitAt || 0;

    return {
      scrollFrac: scrollFrac,
      inView: inView,
      idleMs: idleMs,
      sinceVisitMs: lastVisit ? Math.max(0, now - lastVisit) : Infinity,
      visitorActive: idleMs <= ACTIVE_WINDOW_MS,
      hidden: !!env.hidden,
      hour: env.hour
    };
  }

  // Browser-only. Records timestamps; nothing else.
  function start(win, doc, onActivity) {
    var stamp = function () { onActivity(Date.now()); };
    var events = ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchstart'];
    var opts = { passive: true, capture: true };
    events.forEach(function (e) { win.addEventListener(e, stamp, opts); });
    return function stop() {
      events.forEach(function (e) { win.removeEventListener(e, stamp, opts); });
    };
  }

  var api = { snapshot: snapshot, start: start, ACTIVE_WINDOW_MS: ACTIVE_WINDOW_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotPerception = api;
})(this);
