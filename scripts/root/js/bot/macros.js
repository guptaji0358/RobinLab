/* ------------------------------------------------------------------
   bot/macros.js — M6 wiring: macro proposal, trial, activation, planning. Pure state.

   Orchestrates the existing M6 pieces; it does not replace them:
     reflect.proposeMacros(rows, lessons)   candidate macros as JSON text (confirmed lessons only)
     sandbox.propose / recordRun / rollback  whitelist check, trial, promote or reject, rollback
     memory.putMacro / scoreMacro            persistence (done by the caller, in bot-brain.js)

   What this adds:
     propose(rows, lessons, now)   runs the proposer, skips macros that are already active,
                                   sends the rest through sandbox.propose. Returns a report.
     run(id, score, now)           records one trial run (sandbox.recordRun).
     plan(id, availableClips)      turns an ACTIVE macro into an ordered step list for an
                                   executor. Steps whose clip the viewer does not have are
                                   skipped and listed. Returns null when nothing is playable,
                                   so the caller falls back to normal behaviour.
     preempted(current, incoming)  true when a higher-priority action should stop the macro
                                   (primitives.js priorities: idle 1 < reaction 2 < expression 3).

   Nothing here runs a macro or changes a choice. Choice integration (macro ids as bandit
   options) changes live behaviour and is not part of this module (see 06 / m6-wiring-plan.md).

   API (module or window.RLBotMacros):
     createBook({ primitives }) -> book   (see the methods above, plus active, rollback,
                                           toJSON, fromJSON, log)
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var Reflect = typeof module !== 'undefined' && module.exports ? require('./reflect.js') : root.RLBotReflect;
  var Sandbox = typeof module !== 'undefined' && module.exports ? require('./sandbox.js') : root.RLBotSandbox;

  var LOG_MAX = 200;

  // M6 engagement: only a genuine browser event counts. Script-dispatched events
  // (isTrusted === false) and calls with no event (e.g. RLCompanion.react) do not.
  function isEngagement(e) { return !!e && e.isTrusted === true; }

  function createBook(opts) {
    if (!opts || !opts.primitives || typeof opts.primitives.get !== 'function') {
      throw new Error('createBook: opts.primitives is required');
    }
    var prims = opts.primitives;
    var sandbox = Sandbox.create({ primitives: prims });
    var log = [];
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
    function changed() { if (onChange) { try { onChange(); } catch (err) { /* persistence is best effort */ } } }

    function note(entry) {
      log.push(entry);
      if (log.length > LOG_MAX) log.shift();
    }

    // Rows and lessons come from the caller (memory.recentEpisodes / memory.lessons).
    function propose(rows, lessons, now) {
      var texts = Reflect.proposeMacros(rows, lessons, { primitives: prims });
      var report = { candidates: texts.length, accepted: [], rejected: [], skippedActive: [] };
      texts.forEach(function (text) {
        var id = null;
        try { id = JSON.parse(text).id; } catch (err) { /* proposer output is JSON; guard anyway */ }
        if (id && sandbox.active(id)) { report.skippedActive.push(id); return; }
        var r = sandbox.propose(text, now);
        if (r.ok) report.accepted.push(r.id);
        else report.rejected.push({ id: id, error: r.error });
      });
      note({ at: now, kind: 'propose', candidates: report.candidates,
        accepted: report.accepted.length, rejected: report.rejected.length });
      changed();
      return report;
    }

    function run(id, score, now) {
      var r = sandbox.recordRun(id, score, now);
      note({ at: now, kind: 'run', id: id, status: r.status });
      changed();
      return r;
    }

    // Plan for an ACTIVE macro only. availableClips: array of clip/expression names the viewer has.
    // opts.trial: plan a TRIAL macro (sandbox state 'trials'), for the trial flag only.
    // Default: ACTIVE macros only, which is what visitors may see.
    function plan(id, availableClips, opts) {
      var m = opts && opts.trial ? trialMacro(id) : sandbox.active(id);
      if (!m) return null;
      var have = Array.isArray(availableClips) ? availableClips : [];
      var steps = [];
      var skipped = [];
      m.steps.forEach(function (s) {
        var p = prims.get(s.primitive);
        if (!p) { skipped.push(s.primitive); return; }
        var needsClip = p.kind === 'clip' || p.kind === 'expression';
        if (needsClip && have.indexOf(p.name) < 0) { skipped.push(p.name); return; }
        steps.push({ name: p.name, kind: p.kind, priority: p.priority, durationMs: p.durationMs });
      });
      if (!steps.length) return null;
      return { id: id, version: m.version, steps: steps, skipped: skipped };
    }

    function trialMacro(id) {
      var st = sandbox.toJSON();
      var t = st.trials && st.trials[id];
      return t && t.macro ? t.macro : null;
    }

    function preempted(currentPriority, incomingPriority) {
      return Number(incomingPriority) > Number(currentPriority);
    }

    function rollback(id) {
      var r = sandbox.rollback(id);
      note({ kind: 'rollback', id: id, ok: r.ok });
      changed();
      return r;
    }

    return {
      propose: propose, run: run, plan: plan, preempted: preempted, rollback: rollback,
      active: sandbox.active, toJSON: sandbox.toJSON,
      fromJSON: function (obj) { return sandbox.fromJSON(obj); },
      log: function () { return log.slice(); }
    };
  }

  /* Executor (M6). Plays one active macro step by step through the caller's play().
     opts: { book, play(name, priority, holdMs) -> bool, schedule(fn, ms) -> handle,
             cancel(handle), interrupted() -> bool, score() -> number, onDone(result) }
     - A step whose play() returns false ends the run as 'blocked'.
     - interrupted() is checked before every step; true ends the run as 'interrupted'.
     - Completion or interruption records one trial run on the book (book.run), so trials
       only move when real runs happen. score() supplies the run's score (default 0).
     Nothing starts unless start() is called with an ACTIVE macro. */
  function createRunner(opts) {
    if (!opts || !opts.book || typeof opts.play !== 'function' || typeof opts.schedule !== 'function' ||
        typeof opts.cancel !== 'function') throw new Error('createRunner: book, play, schedule, cancel required');
    var state = null;
    var handle = null;
    var interrupted = typeof opts.interrupted === 'function' ? opts.interrupted : function () { return false; };
    var scoreOf = typeof opts.score === 'function' ? opts.score : function () { return 0; };

    function finish(reason) {
      var s = state;
      state = null;
      handle = null;
      var result = { id: s.plan.id, reason: reason, stepsRun: s.i, steps: s.plan.steps.length };
      if (reason !== 'blocked') opts.book.run(s.plan.id, reason === 'interrupted' ? -0.2 : scoreOf(result), Date.now());
      if (opts.onDone) opts.onDone(result);
      return result;
    }

    function step() {
      handle = null;
      if (!state) return null;
      if (state.i >= state.plan.steps.length) return finish('completed');
      if (interrupted()) return finish('interrupted');
      var s = state.plan.steps[state.i++];
      var ok = s.kind === 'wait' ? true : opts.play(s.name, s.priority, s.kind === 'expression' ? s.durationMs : 0);
      if (!ok) return finish('blocked');
      handle = opts.schedule(step, s.durationMs);
      return null;
    }

    function start(id, clips, planOpts) {
      if (state) return false;
      var plan = opts.book.plan(id, clips, planOpts);
      if (!plan) return false;
      state = { plan: plan, i: 0 };
      step();
      return true;
    }

    function cancel() {
      if (!state) return null;
      if (handle !== null) opts.cancel(handle);
      return finish('cancelled');
    }

    return { start: start, cancel: cancel, running: function () { return !!state; } };
  }

  var api = { createBook: createBook, createRunner: createRunner, isEngagement: isEngagement, LOG_MAX: LOG_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotMacros = api;
})(this);
