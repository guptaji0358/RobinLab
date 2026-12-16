/* ------------------------------------------------------------------
   bot/primitives.js — the robot's action vocabulary. Data only.

   A primitive is one thing the executor can do:
     clip        plays an authored GLB clip (ANIM_*), one-shot
     expression  holds an EXPR_* clip for holdMs, then returns to neutral
     wait        does nothing for holdMs (pauses between actions)

   Every primitive declares its priority (matches bot-companion.js:
   idle 1 < reaction 2 < expression 3), an approximate duration in ms,
   and whether it is motion (reduced-motion users skip motion primitives).

   Clip durations are estimates until measured in the browser; the
   scheduler uses them only to bound sequence length, not for timing.

   API (module or window.RLBotPrimitives):
     get(name)            -> primitive or null
     names()              -> sorted list
     isMotion(name)       -> boolean
     durationOf(name)     -> ms
     register(prim)       -> adds a primitive (validated; no duplicates)
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var PRI = { idle: 1, reaction: 2, expression: 3 };
  var KINDS = { clip: 1, expression: 1, wait: 1 };
  var table = Object.create(null);

  function validate(p) {
    if (!p || typeof p.name !== 'string' || !p.name) throw new Error('primitive needs a name');
    if (!KINDS[p.kind]) throw new Error('unknown primitive kind: ' + p.kind);
    if (typeof p.durationMs !== 'number' || p.durationMs <= 0 || p.durationMs > 20000) {
      throw new Error('durationMs must be in (0, 20000]: ' + p.name);
    }
    if (typeof p.priority !== 'number' || p.priority < 1 || p.priority > 3) {
      throw new Error('priority must be 1–3: ' + p.name);
    }
  }

  function register(p) {
    validate(p);
    if (table[p.name]) throw new Error('duplicate primitive: ' + p.name);
    table[p.name] = { name: p.name, kind: p.kind, priority: p.priority,
      durationMs: p.durationMs, motion: !!p.motion };
    return table[p.name];
  }

  function get(name) { return table[name] ? Object.assign({}, table[name]) : null; }
  function names() { return Object.keys(table).sort(); }
  function isMotion(name) { return !!(table[name] && table[name].motion); }
  function durationOf(name) { return table[name] ? table[name].durationMs : 0; }

  // Vocabulary from the GLB clips named in bot-companion.js.
  var IDLE = ['ANIM_Blink', 'ANIM_Look_Left', 'ANIM_Look_Right', 'ANIM_Head_Tilt', 'ANIM_Eyes_Dart', 'ANIM_Look_Around'];
  var EXPR = ['EXPR_Happy', 'EXPR_Excited', 'EXPR_Wink', 'EXPR_Confused', 'EXPR_Surprised',
    'EXPR_Thinking', 'EXPR_Sleepy', 'EXPR_Neutral'];
  IDLE.forEach(function (n) {
    register({ name: n, kind: 'clip', priority: PRI.idle, durationMs: 1200,
      motion: n !== 'ANIM_Blink' });
  });
  EXPR.forEach(function (n) {
    register({ name: n, kind: 'expression', priority: PRI.expression, durationMs: 2500, motion: false });
  });
  register({ name: 'WAIT', kind: 'wait', priority: PRI.idle, durationMs: 1000, motion: false });

  var api = { PRI: PRI, register: register, get: get, names: names, isMotion: isMotion, durationOf: durationOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotPrimitives = api;
})(this);
