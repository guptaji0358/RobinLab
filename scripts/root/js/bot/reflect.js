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

   API (module or window.RLBotReflect): label, extract, RULES, MIN_VISITS, STATUS
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  // experience.js: a require in Node, the window global in the browser (loaded first).
  var Exp = typeof module !== 'undefined' && module.exports ? require('./experience.js') : root.RLBotExperience;

  var MIN_VISITS = 5;
  var STATUS = { HYPOTHESIS: 'hypothesis' };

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
    return out;
  }

  var api = { label: label, extract: extract, RULES: RULES, MIN_VISITS: MIN_VISITS, STATUS: STATUS, lessonKey: lessonKey, contextKey: contextKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotReflect = api;
})(this);
