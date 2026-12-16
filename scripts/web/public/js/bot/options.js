/* ------------------------------------------------------------------
   bot/options.js — builds the candidate activities the bandit chooses from.

   A candidate is data: { id, steps: [{ primitive }], source }.
   Sources:
     single    one primitive an affordance supports, e.g. blink while a card is in view
     macro     a learned sequence from procedural memory (versioned)
     compose   two or three primitives joined from the vocabulary, e.g.
               look left -> wait -> blink. Generated from what is available,
               never from a fixed list of whole activities.

   Limits (checked here, so a bad candidate never reaches the executor):
     at most 3 steps per candidate, total duration at most 8 s, every
     primitive must exist in primitives.js, and motion primitives are
     dropped when reduced motion is on.

   candidates(input) -> array of candidates, deduplicated, stable order.
     input: { affordances: [ {primitives} ], macros: [ {id, version, steps} ],
              primitives: module, reducedMotion: boolean, maxCompose?: number }

   API (module or window.RLBotOptions): candidates(input), isValid(candidate, prims)
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var MAX_STEPS = 3;
  var MAX_MS = 8000;

  function motionOk(name, prims, reducedMotion) {
    return !(reducedMotion && prims.isMotion(name));
  }

  function totalMs(steps, prims) {
    return steps.reduce(function (sum, s) { return sum + prims.durationOf(s.primitive); }, 0);
  }

  function isValid(c, prims) {
    if (!c || !Array.isArray(c.steps) || c.steps.length === 0 || c.steps.length > MAX_STEPS) return false;
    for (var i = 0; i < c.steps.length; i++) {
      if (!prims.get(c.steps[i].primitive)) return false;
    }
    return totalMs(c.steps, prims) <= MAX_MS;
  }

  function candidates(input) {
    var prims = input.primitives;
    var reduced = !!input.reducedMotion;
    var maxCompose = typeof input.maxCompose === 'number' ? input.maxCompose : 6;
    var out = [];
    var seen = Object.create(null);

    function add(c) {
      if (!isValid(c, prims)) return;
      var key = c.steps.map(function (s) { return s.primitive; }).join('>');
      if (seen[key]) return;
      seen[key] = true;
      out.push(c);
    }

    // 1. Single primitives the affordances in view support.
    var pool = [];
    (input.affordances || []).forEach(function (a) {
      (a.primitives || []).forEach(function (p) {
        if (motionOk(p, prims, reduced) && pool.indexOf(p) < 0) pool.push(p);
      });
    });
    pool.sort();
    pool.forEach(function (p) {
      add({ id: 'single:' + p, steps: [{ primitive: p }], source: 'single' });
    });

    // 2. Learned macros, skipping any that now reference something unavailable.
    (input.macros || []).forEach(function (m) {
      var steps = m.steps.filter(function (s) { return prims.get(s.primitive); });
      var usable = steps.length === m.steps.length && steps.every(function (s) {
        return motionOk(s.primitive, prims, reduced);
      });
      if (usable) add({ id: 'macro:' + m.id + '@' + m.version, steps: steps, source: 'macro' });
    });

    // 3. Compositions: pairs and triples from the pool, in order, capped.
    var composed = 0;
    for (var i = 0; i < pool.length && composed < maxCompose; i++) {
      for (var j = 0; j < pool.length && composed < maxCompose; j++) {
        if (i === j) continue;
        var pair = [{ primitive: pool[i] }, { primitive: 'WAIT' }, { primitive: pool[j] }];
        var before = out.length;
        add({ id: 'compose:' + pool[i] + '+' + pool[j], steps: pair, source: 'compose' });
        if (out.length > before) composed++;
      }
    }

    return out;
  }

  var api = { candidates: candidates, isValid: isValid, MAX_STEPS: MAX_STEPS, MAX_MS: MAX_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotOptions = api;
})(this);
