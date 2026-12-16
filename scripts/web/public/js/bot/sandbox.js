/* ------------------------------------------------------------------
   bot/sandbox.js — the only route by which a new behaviour can enter the robot.

   A candidate macro arrives as TEXT (JSON). The sandbox:
     1. parses it with JSON.parse. It never evaluates code, never loads
        scripts, and rejects anything that is not a plain object of data.
     2. checks its shape: id, integer version ≥ 1, 1–MAX_STEPS steps, each
        step naming a primitive that exists in primitives.js.
     3. runs it as a TRIAL for TRIAL_RUNS activations, recording each run's
        score (from evaluate.js).
     4. PROMOTES it if the mean score reaches PROMOTE_AT, or REJECTS it.
        A promoted macro becomes the active version; the previous active
        version is kept, so rollback() can restore it.

   Resource limits: at most MAX_TRIALS trials open at once, and a trial
   that is not finished within TRIAL_TIMEOUT_MS of its last run is dropped.

   Pure state. The caller passes time in and stores the returned state.

   API (module or window.RLBotSandbox):
     create({ primitives })                    -> sandbox
     propose(text, now)                        -> { ok, id?, error? }
     recordRun(id, score)                      -> { status, mean? }
     rollback(id)                              -> { ok, version? }
     active(id)                                -> active macro or null
     toJSON() / fromJSON(obj)
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var MAX_STEPS = 6;
  var MAX_TRIALS = 3;
  var TRIAL_RUNS = 8;
  var PROMOTE_AT = 0.1;          // mean score needed to promote
  var TRIAL_TIMEOUT_MS = 24 * 60 * 60 * 1000;
  var MAX_TEXT = 4096;

  function create(opts) {
    var prims = opts.primitives;
    var st = { trials: {}, active: {}, previous: {} };

    function propose(text, now) {
      if (typeof text !== 'string' || text.length === 0) return fail('empty candidate');
      if (text.length > MAX_TEXT) return fail('candidate too large');
      var data;
      try { data = JSON.parse(text); } catch (err) { return fail('not valid JSON'); }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('candidate must be an object');
      if (typeof data.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(data.id)) return fail('bad id');
      if (!Number.isInteger(data.version) || data.version < 1) return fail('version must be an integer ≥ 1');
      if (!Array.isArray(data.steps) || data.steps.length < 1 || data.steps.length > MAX_STEPS) {
        return fail('steps must be 1–' + MAX_STEPS);
      }
      for (var i = 0; i < data.steps.length; i++) {
        var s = data.steps[i];
        if (!s || typeof s !== 'object' || typeof s.primitive !== 'string' || !prims.get(s.primitive)) {
          return fail('unknown primitive at step ' + i);
        }
      }
      if (st.trials[data.id]) return fail('trial already running for ' + data.id);
      if (Object.keys(st.trials).length >= MAX_TRIALS) return fail('too many trials open');
      var macro = { id: data.id, version: data.version,
        steps: data.steps.map(function (x) { return { primitive: x.primitive }; }) };
      st.trials[data.id] = { macro: macro, scores: [], lastAt: Number(now) || 0 };
      return { ok: true, id: data.id };
    }

    function fail(msg) { return { ok: false, error: msg }; }

    function mean(xs) { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; }

    function recordRun(id, score, now) {
      var t = st.trials[id];
      if (!t) return { status: 'none' };
      if (t.lastAt && Number(now) && Number(now) - t.lastAt > TRIAL_TIMEOUT_MS) {
        delete st.trials[id];
        return { status: 'expired' };
      }
      t.scores.push(Math.max(-1, Math.min(1, Number(score) || 0)));
      t.lastAt = Number(now) || t.lastAt;
      if (t.scores.length < TRIAL_RUNS) return { status: 'running', runs: t.scores.length };
      var m = mean(t.scores);
      delete st.trials[id];
      if (m >= PROMOTE_AT) {
        if (st.active[id]) st.previous[id] = st.active[id];
        st.active[id] = t.macro;
        return { status: 'promoted', mean: m, version: t.macro.version };
      }
      return { status: 'rejected', mean: m };
    }

    function rollback(id) {
      var prev = st.previous[id];
      if (!prev) return { ok: false, error: 'nothing to roll back to' };
      st.active[id] = prev;
      delete st.previous[id];
      return { ok: true, version: prev.version };
    }

    function active(id) { return st.active[id] || null; }

    function toJSON() { return JSON.parse(JSON.stringify(st)); }
    function fromJSON(obj) {
      if (!obj || typeof obj !== 'object' || !obj.trials || !obj.active || !obj.previous) return false;
      st = JSON.parse(JSON.stringify(obj));
      return true;
    }

    return { propose: propose, recordRun: recordRun, rollback: rollback, active: active,
      toJSON: toJSON, fromJSON: fromJSON };
  }

  var api = { create: create, MAX_STEPS: MAX_STEPS, MAX_TRIALS: MAX_TRIALS, TRIAL_RUNS: TRIAL_RUNS,
    PROMOTE_AT: PROMOTE_AT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotSandbox = api;
})(this);
