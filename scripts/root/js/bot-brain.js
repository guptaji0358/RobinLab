/* ------------------------------------------------------------------
   bot-brain.js — the robot's learning. No scripted sequences.

   Every idle choice is a guess. After a choice, the brain watches what
   happens for a few seconds: a visitor moves, clicks or scrolls
   (engagement) or nothing happens (boredom). That outcome nudges the
   value of the choice up or down, the way a person learns what
   others respond to. Repeating the same thing soon feels stale
   (habituation), so novelty bonuses fade with use.

   Memory lives in this browser only (localStorage). Nothing is sent
   anywhere. Clearing site data resets the robot to a newborn.

   API (window.RLBrain):
     choose(options, context) -> option name
     observe(outcome)         -> outcome: number in [-1, 1]
     visits()                 -> how many times this browser visited
------------------------------------------------------------------- */
(function () {
  'use strict';

  var KEY = 'rl-bot-brain';
  var LR = 0.15;            // how fast a single outcome moves a value
  var TEMP = 0.35;          // softmax temperature: lower = more decisive
  var HABIT = 0.85;         // each repeat multiplies novelty by this
  var MAX_MEMORY = 40;      // recent choices remembered for habituation

  var state = load();

  function fresh() {
    return { values: {}, counts: {}, recent: [], visits: 0, lastVisit: 0 };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return fresh();
      var s = JSON.parse(raw);
      return (s && typeof s === 'object' && s.values) ? s : fresh();
    } catch (err) {
      return fresh();
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) {}
  }

  function valueOf(name) {
    return typeof state.values[name] === 'number' ? state.values[name] : 0;
  }

  // Novelty falls with each recent repeat, so the robot stops
  // doing the same thing over and over, and drifts back to it later.
  function novelty(name) {
    var repeats = 0;
    for (var i = state.recent.length - 1; i >= 0; i--) {
      if (state.recent[i] === name) repeats++;
    }
    return Math.pow(HABIT, repeats);
  }

  // Pick one option. Scores blend learned value with novelty, then a
  // softmax draw keeps some exploration: the robot sometimes tries
  // something it has not learned much about yet.
  function choose(options) {
    if (!options || !options.length) return null;
    var scores = options.map(function (name) {
      return valueOf(name) + 0.6 * novelty(name);
    });
    var max = Math.max.apply(null, scores);
    var weights = scores.map(function (s) { return Math.exp((s - max) / TEMP); });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var r = Math.random() * total;
    var pick = options[options.length - 1];
    for (var i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) { pick = options[i]; break; }
    }
    state.recent.push(pick);
    if (state.recent.length > MAX_MEMORY) state.recent.shift();
    state.counts[pick] = (state.counts[pick] || 0) + 1;
    save();
    return pick;
  }

  // Credit the most recent choice with the outcome that followed it.
  // Learns from each event by an amount that shrinks with experience.
  function observe(outcome) {
    var last = state.recent[state.recent.length - 1];
    if (!last || typeof outcome !== 'number') return;
    var v = valueOf(last);
    var n = state.counts[last] || 1;
    var rate = LR / Math.sqrt(n);
    state.values[last] = Math.max(-1, Math.min(1, v + rate * (outcome - v)));
    save();
  }

  // Called once per page view. Returning visitors are remembered.
  function recordVisit() {
    var now = Date.now();
    var gap = now - (state.lastVisit || 0);
    if (!state.lastVisit || gap > 30 * 60 * 1000) state.visits++;
    state.lastVisit = now;
    save();
    return state.visits;
  }

  window.RLBrain = {
    choose: choose,
    observe: observe,
    recordVisit: recordVisit,
    visits: function () { return state.visits; }
  };
})();
