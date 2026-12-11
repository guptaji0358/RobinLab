/* ------------------------------------------------------------------
   bot/drives.js — the robot's four needs. Pure maths, no DOM.

   Each drive is a need in [0, 1]. 0 = satisfied, 1 = urgent.
     curiosity    rises while nothing new is seen
     comfort      rises with time since the robot last rested
     sociability  rises with time since a visitor last engaged
     stimulation  rises with repetition of the same activity

   Growth is exponential toward 1 at a per-drive rate k (per second):
       need' = 1 - (1 - need) * exp(-k * dt)
   so tick(s, 60) equals tick(tick(s, 30), 30). That property lets a
   return visit reconcile elapsed time in one call, with no per-second
   simulation while the tab was closed.

   Satisfaction is multiplicative: need' = need * (1 - amount).
   The module never reads or writes the DOM and never stores anything.

   API (module or window.RLBotDrives):
     create(overrides?)          -> drives object, every need at its start value
     tick(drives, dtSeconds)     -> new drives object (does not mutate input)
     satisfy(drives, name, amt)  -> new drives object, amt in [0, 1]
     dominant(drives)            -> name of the most urgent drive
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  // Growth rate per second toward 1. 1/600 ≈ a drive doubles its unmet
  // share in roughly 7 minutes. Tuned later by the evaluation harness.
  var RATES = {
    curiosity: 1 / 600,
    comfort: 1 / 1200,
    sociability: 1 / 900,
    stimulation: 1 / 480
  };
  var NAMES = Object.keys(RATES);
  var START = { curiosity: 0.5, comfort: 0, sociability: 0.3, stimulation: 0 };

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function create(overrides) {
    var d = {};
    NAMES.forEach(function (n) {
      var v = overrides && typeof overrides[n] === 'number' ? overrides[n] : START[n];
      d[n] = clamp01(v);
    });
    return d;
  }

  function tick(drives, dt) {
    var out = {};
    var t = Math.max(0, Number(dt) || 0);
    NAMES.forEach(function (n) {
      var x = clamp01(drives[n]);
      out[n] = clamp01(1 - (1 - x) * Math.exp(-RATES[n] * t));
    });
    return out;
  }

  function satisfy(drives, name, amount) {
    if (NAMES.indexOf(name) < 0) throw new Error('unknown drive: ' + name);
    var a = clamp01(Number(amount) || 0);
    var out = {};
    NAMES.forEach(function (n) { out[n] = clamp01(drives[n]); });
    out[name] = clamp01(out[name] * (1 - a));
    return out;
  }

  function dominant(drives) {
    var best = NAMES[0];
    NAMES.forEach(function (n) { if (drives[n] > drives[best]) best = n; });
    return best;
  }

  var api = { NAMES: NAMES, create: create, tick: tick, satisfy: satisfy, dominant: dominant };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotDrives = api;
})(this);
