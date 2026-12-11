/* ------------------------------------------------------------------
   bot-brain.js — the robot's learning, now run by js/bot/bandit.js.

   Same public API as before, so js/bot-companion.js is unchanged:
     choose(options, context?) -> option name
     observe(outcome)          -> outcome in [-1, 1], credits the last choice
     recordVisit()             -> counts a return visit (30 min gap)
     visits()                  -> visit count

   Engine: a contextual Thompson-sampling bandit (js/bot/bandit.js) with
   decay and habituation. Memory lives in this browser only (localStorage).
   Nothing is sent anywhere. Clearing site data resets the robot to a newborn.

   Storage: 'rl-bot-bandit' holds { v: 2, bandit, visits, lastVisit }.
   The old 'rl-bot-brain' blob (v1: values and counts) is migrated once,
   on first load, into Beta beliefs, and then left in place as a backup.

   If js/bot/bandit.js did not load, RLBrain is not defined and the
   companion falls back to random choices.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var Bandit = window.RLBotBandit;
  if (!Bandit) return;

  var KEY = 'rl-bot-bandit';
  var OLD_KEY = 'rl-bot-brain';
  var MIGRATE_CAP = 20;   // old counts are capped so old habits do not outweigh new ones
  var GAP_MS = 30 * 60 * 1000;

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (err) { return null; }
  }

  // Convert v1 (values in [-1,1], counts) into Beta beliefs with the bandit's key format.
  function migrateOld(old) {
    var beliefs = {};
    var values = old.values || {};
    var counts = old.counts || {};
    Object.keys(values).forEach(function (name) {
      var v = typeof values[name] === 'number' ? values[name] : 0;
      var n = Math.min(MIGRATE_CAP, Math.max(1, Number(counts[name]) || 1));
      var p = Math.min(1, Math.max(0, (v + 1) / 2));
      beliefs['#' + name] = { a: 1 + p * n, b: 1 + (1 - p) * n, n: Number(counts[name]) || 0 };
    });
    return { beliefs: beliefs, recent: [] };
  }

  function load() {
    var s = readJSON(KEY);
    if (s && s.v === 2 && s.bandit) return s;
    var old = readJSON(OLD_KEY);
    return {
      v: 2,
      bandit: old && typeof old === 'object' && old.values ? migrateOld(old) : null,
      visits: old && Number(old.visits) || 0,
      lastVisit: old && Number(old.lastVisit) || 0
    };
  }

  var state = load();
  var learner = Bandit.create();
  if (state.bandit) learner.fromJSON(state.bandit);

  function save() {
    state.bandit = learner.toJSON();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) {}
  }

  function choose(options, context) {
    var pick = learner.choose(options, context || {});
    save();
    return pick;
  }

  function observe(outcome) {
    var ok = learner.observe(outcome);
    if (ok) save();
    return ok;
  }

  function recordVisit() {
    var now = Date.now();
    if (!state.lastVisit || now - state.lastVisit > GAP_MS) state.visits++;
    state.lastVisit = now;
    save();
    return state.visits;
  }

  // Persist the migrated state straight away, so the migration runs once.
  save();

  window.RLBrain = {
    choose: choose,
    observe: observe,
    recordVisit: recordVisit,
    visits: function () { return state.visits; }
  };
})();
