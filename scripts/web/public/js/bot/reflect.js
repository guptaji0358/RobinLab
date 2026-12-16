/* ------------------------------------------------------------------
   bot/reflect.js — rule-based reflection over experience records. Pure.

   M2 (labels): label(exp) -> [{ rule, confidence: 'assumption' }]
     repeat_fatigue            repeats >= 2 and not engaged
     novel_success             engaged, score > 0, and novelty part > 0
     relief_without_engagement not engaged, and urgency went down

   M3 (lessons): extract(rows, existing) -> lessons (created or updated)
     rows     episode rows: { visit: integer, exp: v1 record, ... }. Rows without a
              visit number or a valid exp are ignored.
     existing lessons already stored (merged by key, never deleted here).

     A lesson is keyed by rule + option + context. It counts DISTINCT VISITS in
     which the rule fired (support). It is created only once support >= MIN_VISITS
     (5), and then starts as status 'hypothesis'. Never from a single episode,
     and never from repeated events inside one visit.

     Contradiction: for a rule with a polarity (+1 or -1), a later visit where the
     same option and context produced an outcome of the opposite sign is recorded
     in `contradictions` (visit ids). It lowers `confidence`; it is not deleted.
     confidence = support / (support + contradictions), rounded to 2 places.

   Lesson shape: { key, rule, option, context, polarity, status, support,
     visits[], contradictions[], confidence }

   Lessons never reach 'confirmed' here; that is M5 (validate.js).

   M6 (macros): proposeMacros(rows, lessons, { primitives, minVisits }) -> JSON text[]
     candidate macros from repeated successful pairs whose options are confirmed.
     Gated by sandbox.propose(); see the comment at proposeMacros.

   API (module or window.RLBotReflect): label, extract, proposeMacros, RULES, MIN_VISITS, STATUS
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  // experience.js: a require in Node, the window global in the browser (loaded first).
  var Exp = typeof module !== 'undefined' && module.exports ? require('./experience.js') : root.RLBotExperience;

  var MIN_VISITS = 5;
  var STATUS = { HYPOTHESIS: 'hypothesis' };
  // M7 (Option A): one lesson per option and context, polarity = sign of the option's net
  // outcome over all visits there. Used for priors (retrieve.js); rule lessons are labels only.
  var NET_RULE = 'option_net';

  var RULES = {
    repeat_fatigue: {
      polarity: -1,
      fires: function (x) { return x.evidence.repeats >= 2 && !x.evidence.engaged; }
    },
    novel_success: {
      polarity: 1,
      fires: function (x) { return x.evidence.engaged && x.outcome.score > 0 && x.outcome.parts.novelty > 0; }
    },
    relief_without_engagement: {
      polarity: 0,
      fires: function (x) { return !x.evidence.engaged && x.evidence.urgencyAfter < x.evidence.urgencyBefore; }
    }
  };
  var RULE_NAMES = Object.keys(RULES);

  function label(exp) {
    var out = [];
    if (!exp || exp.v !== 1) return out;
    RULE_NAMES.forEach(function (name) {
      if (RULES[name].fires(exp)) out.push({ rule: name, confidence: 'assumption' });
    });
    return out;
  }

  function contextKey(ctx) { return [ctx.scrollBand, ctx.idleBand, ctx.visitBand].join('/'); }
  function lessonKey(rule, option, ctxKey) { return rule + '|' + option + '|' + ctxKey; }

  // A row counts only with a whole, valid v1 record (experience.validate) and a visit number.
  function usable(row) {
    return !!row && !!row.exp && Number.isInteger(row.visit) && row.visit >= 0 &&
      Exp.validate(row.exp).ok;
  }

  function sortedUnique(xs) {
    return Array.from(new Set(xs)).sort(function (a, b) { return a - b; });
  }

  function extract(rows, existing) {
    var groups = {};
    function group(rule, option, ctxKey) {
      var k = lessonKey(rule, option, ctxKey);
      if (!groups[k]) {
        groups[k] = { key: k, rule: rule, option: option, context: ctxKey,
          polarity: RULES[rule].polarity, status: STATUS.HYPOTHESIS, visits: [], contradictions: [] };
      }
      return groups[k];
    }

    // Seed with stored lessons so their visit sets carry over.
    (existing || []).forEach(function (l) {
      if (!l || !RULES[l.rule]) return;
      var g = group(l.rule, l.option, l.context);
      // M5: a stored status (confirmed / refuted) is kept, not reset to hypothesis.
      if (l.status) g.status = l.status;
      g.visits = sortedUnique((l.visits || []).concat(g.visits));
      g.contradictions = sortedUnique((l.contradictions || []).concat(g.contradictions));
    });

    var valid = (rows || []).filter(usable);

    // Support: distinct visits in which the rule fired.
    valid.forEach(function (row) {
      var exp = row.exp;
      var ctxKey = contextKey(exp.context);
      label(exp).forEach(function (l) {
        var g = group(l.rule, exp.action.option, ctxKey);
        g.visits = sortedUnique(g.visits.concat([row.visit]));
      });
    });

    // Contradictions: for signed rules, an opposite-sign outcome for the same option and
    // context in a visit where the rule did not fire. Only for lessons that exist.
    valid.forEach(function (row) {
      var exp = row.exp;
      var ctxKey = contextKey(exp.context);
      var fired = {};
      label(exp).forEach(function (l) { fired[l.rule] = true; });
      RULE_NAMES.forEach(function (name) {
        var p = RULES[name].polarity;
        if (p === 0 || fired[name]) return;
        var opposite = p > 0 ? exp.outcome.score < 0 : exp.outcome.score > 0;
        if (!opposite) return;
        var g = groups[lessonKey(name, exp.action.option, ctxKey)];
        if (g) g.contradictions = sortedUnique(g.contradictions.concat([row.visit]));
      });
    });

    var out = [];
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var isStored = (existing || []).some(function (l) { return l && lessonKey(l.rule, l.option, l.context) === k; });
      if (!isStored && g.visits.length < MIN_VISITS) return;   // no lesson from fewer than 5 visits
      var support = g.visits.length;
      var contra = g.contradictions.length;
      out.push({
        key: g.key, rule: g.rule, option: g.option, context: g.context, polarity: g.polarity,
        status: g.status, support: support, visits: g.visits, contradictions: g.contradictions,
        confidence: support + contra === 0 ? 0 : Math.round((support / (support + contra)) * 100) / 100
      });
    });

    // M7 (Option A): option-level net lessons. Every valid visit counts, whichever rule fired.
    var nets = {};
    valid.forEach(function (row) {
      var exp = row.exp, s = exp.outcome.score;
      if (!s) return;
      var ctxKey = contextKey(exp.context);
      var k = lessonKey(NET_RULE, exp.action.option, ctxKey);
      var g = nets[k] || (nets[k] = { option: exp.action.option, context: ctxKey, pos: [], neg: [] });
      (s > 0 ? g.pos : g.neg).push(row.visit);
    });
    Object.keys(nets).forEach(function (k) {
      var g = nets[k];
      var pos = sortedUnique(g.pos), neg = sortedUnique(g.neg);
      var polarity = pos.length > neg.length ? 1 : (neg.length > pos.length ? -1 : 0);
      if (polarity === 0) return;                       // no net direction, no lesson
      var agree = polarity > 0 ? pos : neg, against = polarity > 0 ? neg : pos;
      var prior = (existing || []).filter(function (l) { return l && l.key === k; })[0];
      var status = prior && prior.status ? prior.status : STATUS.HYPOTHESIS;
      if (!prior && agree.length < MIN_VISITS) return;  // no lesson from fewer than 5 visits
      out.push({
        key: k, rule: NET_RULE, option: g.option, context: g.context, polarity: polarity,
        status: status, support: agree.length, visits: agree, contradictions: against,
        confidence: Math.round((agree.length / (agree.length + against.length)) * 100) / 100
      });
    });
    return out;
  }

  /* M6: candidate macros from repeated successful sequences. Pure: returns JSON TEXT only.
   The caller passes each text to sandbox.propose(), which parses it, checks it against the
   primitive table and runs the trial. Nothing here reaches 'active' on its own.

   A pair of consecutive episodes (A then B, same visit, both score > 0) is a candidate when:
     - both options are primitives in opts.primitives (whitelist), and
     - both options have a CONFIRMED lesson with positive polarity (M5 decides, not M2-M3), and
     - the pair occurs in at least opts.minVisits distinct visits (default MIN_VISITS).
   Output is deterministic: sorted by support, then by id. */
  var MACRO_ID_OK = /^[a-z0-9][a-z0-9-]{0,39}$/;

  function proposeMacros(rows, lessons, opts) {
    var prims = opts && opts.primitives;
    if (!prims || typeof prims.get !== 'function') throw new Error('proposeMacros: opts.primitives is required');
    var minVisits = opts.minVisits || MIN_VISITS;
    var confirmed = {};
    (lessons || []).forEach(function (l) {
      if (l && l.status === 'confirmed' && l.polarity > 0) confirmed[l.option] = true;
    });

    // Group valid episode rows by visit, in time order.
    var byVisit = {};
    (rows || []).filter(usable).forEach(function (row) {
      (byVisit[row.visit] = byVisit[row.visit] || []).push(row.exp);
    });

    // Count distinct visits per ordered pair.
    var pairs = {};
    Object.keys(byVisit).forEach(function (visit) {
      var eps = byVisit[visit].slice().sort(function (a, b) { return a.t - b.t; });
      var seenHere = {};
      for (var i = 0; i + 1 < eps.length; i++) {
        var a = eps[i], b = eps[i + 1];
        var A = a.action.option, B = b.action.option;
        if (!(a.outcome.score > 0 && b.outcome.score > 0)) continue;
        if (!confirmed[A] || !confirmed[B] || !prims.get(A) || !prims.get(B)) continue;
        var k = A + '\u0000' + B;
        if (seenHere[k]) continue;
        seenHere[k] = true;
        pairs[k] = pairs[k] || { steps: [A, B], visits: 0 };
        pairs[k].visits += 1;
      }
    });

    var out = [];
    var ids = {};
    Object.keys(pairs).map(function (k) { return pairs[k]; })
      .filter(function (p) { return p.visits >= minVisits; })
      .sort(function (x, y) { return y.visits - x.visits || (x.steps.join('>') < y.steps.join('>') ? -1 : 1); })
      .forEach(function (p) {
        var id = p.steps.map(function (s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-'); }).join('-then-');
        id = id.replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
        if (!MACRO_ID_OK.test(id) || ids[id]) return;
        ids[id] = true;
        out.push(JSON.stringify({ id: id, version: 1,
          steps: p.steps.map(function (s) { return { primitive: s }; }) }));
      });
    return out;
  }

  var api = { label: label, extract: extract, proposeMacros: proposeMacros, RULES: RULES, MIN_VISITS: MIN_VISITS,
    STATUS: STATUS, lessonKey: lessonKey, contextKey: contextKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotReflect = api;
})(this);
