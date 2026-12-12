/* ------------------------------------------------------------------
   bot/personality.js — traits that develop from experience. Pure maths.

   Four traits in [0, 1]: playful, calm, curious, shy. Every trait starts
   at 0.5 (neutral). The only hardcoded parts are that starting point and
   which activity tags feed each trait. The values themselves move with
   what the visitor actually responds to.

   Each tagged outcome is evidence for the traits its tags link to:
     evidence = (outcome + 1) / 2, so +1 engagement → 1, −1 → 0
   Each trait moves toward its evidence slowly (RATE per update), so one
   event barely changes it and a consistent pattern does.

   Tags (set on primitives by the caller):
     expressive  feeds playful  (expression clips, excited/wink)
     still       feeds calm     (wait, blink, sleepy)
     looking     feeds curious  (look and eye clips)
     withdrawn   feeds shy      (sleepy, neutral: time spent quiet)

   API (module or window.RLBotPersonality):
     create(opts?)           -> personality with traits at 0.5
     update(p, events)       -> new personality; events: [{ tags: [], outcome }]
     traits(p)               -> copy of { playful, calm, curious, shy }
     dominant(p)             -> most pronounced trait name, or null if all near 0.5
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var RATE = 0.02;          // per update: a single event moves a trait ~2% of the way
  var NEAR = 0.05;          // within this of 0.5, a trait is not pronounced
  var TAG_TO_TRAIT = {
    expressive: ['playful'],
    still: ['calm'],
    looking: ['curious'],
    withdrawn: ['shy']
  };
  var TRAITS = ['playful', 'calm', 'curious', 'shy'];

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function create() {
    var p = {};
    TRAITS.forEach(function (t) { p[t] = 0.5; });
    return p;
  }

  function update(p, events) {
    var out = {};
    TRAITS.forEach(function (t) { out[t] = clamp01(p[t]); });
    (events || []).forEach(function (ev) {
      var evidence = clamp01(((Number(ev.outcome) || 0) + 1) / 2);
      var hit = {};
      (ev.tags || []).forEach(function (tag) {
        (TAG_TO_TRAIT[tag] || []).forEach(function (t) { hit[t] = true; });
      });
      Object.keys(hit).forEach(function (t) {
        out[t] = clamp01(out[t] + RATE * (evidence - out[t]));
      });
    });
    return out;
  }

  function traits(p) {
    var out = {};
    TRAITS.forEach(function (t) { out[t] = clamp01(p[t]); });
    return out;
  }

  function dominant(p) {
    var best = null, bestDist = NEAR;
    TRAITS.forEach(function (t) {
      var d = Math.abs(p[t] - 0.5);
      if (d > bestDist) { bestDist = d; best = t; }
    });
    return best;
  }

  // Multiplier for a draw: a trait above 0.5 boosts options tagged with it, below 0.5 damps them.
  // STRENGTH 0.6 keeps a fully developed trait within 0.7x–1.3x, so it nudges, never dictates.
  var STRENGTH = 0.6;
  function biasFor(p, tags) {
    var w = 1;
    (tags || []).forEach(function (tag) {
      (TAG_TO_TRAIT[tag] || []).forEach(function (t) {
        w *= 1 + STRENGTH * 2 * (clamp01(p[t]) - 0.5);
      });
    });
    return Math.max(0.1, w);
  }

  var api = { create: create, update: update, traits: traits, dominant: dominant, biasFor: biasFor,
    RATE: RATE, TRAITS: TRAITS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotPersonality = api;
})(this);
