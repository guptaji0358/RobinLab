/* ------------------------------------------------------------------
   bot/reflection.js — M7: reflection workflow over completed visits. Pure.

   Reflection is a PROPOSER and an AUDITOR. It never writes a trusted rule:
     - candidate lessons come from the deterministic rules in reflect.js (no model call);
     - every candidate, from any source, passes the same evidence gate;
     - a lesson is trusted only after validate.js (M5) confirms it on a holdout.
   The stored lesson store (memory.updateLessons + reflect.extract) is unchanged, so M3–M5
   behaviour and historical experiment results are preserved.

   Workflow (roadmap M7 objective, numbered as in the task):
     1 examine      rows: distinct-visit episode rows (usable only; see reflect.js)
     2 observe      rule labels per episode (reflect.label), counted over distinct visits
     3 propose      candidate lessons, structured: { key, rule, option, context, polarity,
                    support, contradictions, confidence }
     4 evidence     gate: support >= MIN_VISITS, confidence >= MIN_CONFIDENCE. Support is
                    RECOUNTED from rows, never taken from the proposer's claim.
     5 store        'store' decisions are new hypotheses the caller may write
     6 retrieve     handled by retrieve.js (M4), unchanged
     7 evaluate     evaluate(): validate.js holdout decision per lesson, with arm sizes
     8 de-duplicate  a key already stored is 'duplicate'; a key the visitor refuted is
                    'refuted_before'; an opposite-polarity lesson on the same option and
                    context is 'contested' and is NOT stored as a new lesson

   Decision actions: store | duplicate | contested | refuted_before | unsupported | invalid

   API (module or window.RLBotReflection):
     review(rows, stored)                 -> { candidates, decisions, store[] }
     reviewProposals(proposals, rows, stored) -> same shape, for an external proposer
     evaluate(rows, lessons)              -> lessons with validate.js status and arm sizes
     MIN_VISITS, MIN_CONFIDENCE, ACTIONS
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var Reflect = typeof module !== 'undefined' && module.exports ? require('./reflect.js') : root.RLBotReflect;
  var Validate = typeof module !== 'undefined' && module.exports ? require('./validate.js') : root.RLBotValidate;

  var MIN_VISITS = Reflect.MIN_VISITS;   // same bar as M3: never from fewer than 5 distinct visits
  var MIN_CONFIDENCE = 0.6;              // support / (support + contradictions)
  var ACTIONS = { STORE: 'store', DUPLICATE: 'duplicate', CONTESTED: 'contested',
    REFUTED: 'refuted_before', UNSUPPORTED: 'unsupported', INVALID: 'invalid' };
  var CONTEXT_RE = /^[a-z]+\/[a-z]+\/[a-z]+$/;   // contextKey: scrollBand/idleBand/visitBand
  var NET_RULE = 'option_net';

  function ruleNames() { return Object.keys(Reflect.RULES).concat([NET_RULE]); }

  function shapeOk(c) {
    return !!c && typeof c.option === 'string' && c.option.length > 0 &&
      typeof c.context === 'string' && CONTEXT_RE.test(c.context) &&
      ruleNames().indexOf(c.rule) >= 0 &&
      (c.polarity === -1 || c.polarity === 0 || c.polarity === 1);
  }

  // Distinct visits that independently support a candidate, counted from the rows.
  // Rule lessons: visits where the rule fires. Net lessons: visits whose outcome has the
  // lesson's sign. The proposer's own support figure is not used.
  function recount(rows, c) {
    var visits = {};
    (rows || []).forEach(function (row) {
      if (!row || !row.exp || !Number.isInteger(row.visit)) return;
      var exp = row.exp;
      if (exp.action.option !== c.option || Reflect.contextKey(exp.context) !== c.context) return;
      if (c.rule === NET_RULE) {
        var s = exp.outcome.score;
        if ((c.polarity > 0 && s > 0) || (c.polarity < 0 && s < 0)) visits[row.visit] = true;
      } else {
        var fired = Reflect.label(exp).some(function (l) { return l.rule === c.rule; });
        if (fired) visits[row.visit] = true;
      }
    });
    return Object.keys(visits).map(Number).sort(function (a, b) { return a - b; });
  }

  // Opposite-polarity evidence in the same option and context, counted from the rows.
  function recountAgainst(rows, c) {
    if (!c.polarity) return [];
    var against = {};
    (rows || []).forEach(function (row) {
      if (!row || !row.exp || !Number.isInteger(row.visit)) return;
      var exp = row.exp;
      if (exp.action.option !== c.option || Reflect.contextKey(exp.context) !== c.context) return;
      var s = exp.outcome.score;
      if ((c.polarity > 0 && s < 0) || (c.polarity < 0 && s > 0)) against[row.visit] = true;
    });
    return Object.keys(against).map(Number).sort(function (a, b) { return a - b; });
  }

  // Gate + de-duplication for one candidate. Returns a decision record.
  function decide(c, rows, storedByKey, stored) {
    var base = { key: c.key, rule: c.rule, option: c.option, context: c.context, polarity: c.polarity };
    if (!shapeOk(c)) return Object.assign(base, { action: ACTIONS.INVALID, reason: 'malformed candidate' });

    var visits = recount(rows, c);
    var against = recountAgainst(rows, c);
    var support = visits.length;
    var confidence = support + against.length === 0 ? 0
      : Math.round((support / (support + against.length)) * 100) / 100;
    Object.assign(base, { support: support, contradictions: against.length, confidence: confidence });

    var prior = storedByKey[c.key];
    if (prior && prior.status === 'refuted') return Object.assign(base, { action: ACTIONS.REFUTED, reason: 'refuted by validation' });
    if (prior && prior.polarity === c.polarity) return Object.assign(base, { action: ACTIONS.DUPLICATE, reason: 'already stored' });
    if (prior) return Object.assign(base, { action: ACTIONS.CONTESTED,
      reason: 'same key, opposite polarity to stored lesson ' + prior.key, against: prior.key });

    if (support < MIN_VISITS) return Object.assign(base, { action: ACTIONS.UNSUPPORTED,
      reason: 'fewer than ' + MIN_VISITS + ' distinct visits (' + support + ')' });
    if (confidence < MIN_CONFIDENCE) return Object.assign(base, { action: ACTIONS.UNSUPPORTED,
      reason: 'confidence ' + confidence + ' below ' + MIN_CONFIDENCE });

    var opposing = (stored || []).filter(function (l) {
      return l && l.option === c.option && l.context === c.context && l.status !== 'refuted' &&
        l.polarity === -c.polarity && c.polarity !== 0;
    });
    if (opposing.length) return Object.assign(base, { action: ACTIONS.CONTESTED,
      reason: 'opposes stored lesson ' + opposing[0].key, against: opposing[0].key });

    return Object.assign(base, { action: ACTIONS.STORE, visits: visits, contradictionVisits: against });
  }

  function indexByKey(stored) {
    var m = {};
    (stored || []).forEach(function (l) { if (l && l.key) m[l.key] = l; });
    return m;
  }

  function summarise(decisions) {
    var out = {};
    Object.keys(ACTIONS).forEach(function (k) { out[ACTIONS[k]] = 0; });
    decisions.forEach(function (d) { out[d.action] = (out[d.action] || 0) + 1; });
    return out;
  }

  // Steps 1–8 over rows (episodes) and the stored lessons. Pure; writes nothing.
  function review(rows, stored) {
    var storedByKey = indexByKey(stored);
    var candidates = Reflect.extract(rows || [], []);
    var decisions = candidates.map(function (c) { return decide(c, rows, storedByKey, stored); });
    return {
      candidates: candidates,
      decisions: decisions,
      store: decisions.filter(function (d) { return d.action === ACTIONS.STORE; }),
      summary: summarise(decisions)
    };
  }

  // An external proposer (for example a future model adapter) supplies structured candidates.
  // They are checked by the same gate, and their claimed support is ignored.
  function reviewProposals(proposals, rows, stored) {
    var storedByKey = indexByKey(stored);
    var decisions = (proposals || []).map(function (p) {
      var c = p && typeof p === 'object' ? {
        key: Reflect.lessonKey(p.rule, p.option, p.context), rule: p.rule, option: p.option,
        context: p.context, polarity: p.polarity
      } : null;
      return c ? decide(c, rows, storedByKey, stored)
        : { action: ACTIONS.INVALID, reason: 'not an object' };
    });
    return {
      candidates: (proposals || []).length,
      decisions: decisions,
      store: decisions.filter(function (d) { return d.action === ACTIONS.STORE; }),
      summary: summarise(decisions)
    };
  }

  // Step 7: lessons with their validation decision (validate.js). Input is not mutated.
  function evaluate(rows, lessons) {
    return Validate.validate(rows || [], lessons || []).map(function (l) {
      return { key: l.key, status: l.status, trial: l.trial || null };
    });
  }

  var api = { review: review, reviewProposals: reviewProposals, evaluate: evaluate,
    MIN_VISITS: MIN_VISITS, MIN_CONFIDENCE: MIN_CONFIDENCE, ACTIONS: ACTIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotReflection = api;
})(this);
