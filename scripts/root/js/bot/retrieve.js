/* ------------------------------------------------------------------
   bot/retrieve.js — keyed lookup of lessons as priors. Pure.

   M4: a lesson says something about one option in one experience context
   (reflect.js: lesson.option, lesson.context, lesson.polarity, lesson.confidence).
   priorsFor() turns the lessons that match the current context into a small
   per-option nudge for the bandit's draw:

     delta(option) = clamp( sum over matching lessons of polarity * confidence * STEP,
                            -MAX_PRIOR, +MAX_PRIOR )

   A lesson whose rule has no polarity (relief_without_engagement) gives no nudge.
   Only 'hypothesis' and 'confirmed' lessons count; 'refuted' ones never do.
   Retrieval is exact on (context key, option). No fuzzy or embedding match (M7).

   API (module or window.RLBotRetrieve):
     priorsFor(lessons, expContext, options) -> { option: delta }  (only non-zero entries)
     MAX_PRIOR, STEP
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var Reflection = typeof module !== 'undefined' && module.exports ? require('./reflect.js') : root.RLBotReflect;

  var MAX_PRIOR = 0.2;   // bound on the nudge to the sampled belief
  var STEP = 0.1;        // nudge per unit of (polarity * confidence)
  var USABLE = { hypothesis: true, confirmed: true };

  function priorsFor(lessons, expContext, options) {
    var out = {};
    if (!Array.isArray(lessons) || !lessons.length || !expContext || !options) return out;
    var ctxKey = Reflection.contextKey(expContext);
    options.forEach(function (opt) {
      var sum = 0;
      lessons.forEach(function (l) {
        // M7 (Option A): only option-level net lessons give priors; rule lessons are labels.
        if (!l || l.rule !== 'option_net' || !USABLE[l.status] || l.option !== opt || l.context !== ctxKey) return;
        sum += (l.polarity || 0) * (Number(l.confidence) || 0) * STEP;
      });
      var d = Math.max(-MAX_PRIOR, Math.min(MAX_PRIOR, sum));
      if (d !== 0) out[opt] = d;
    });
    return out;
  }

  // M5: the keys of usable lessons whose context matches and whose option is one of the
  // choices. These are the lessons a visit "applies" to, for the holdout and for validation.
  function appliedLessons(lessons, expContext, options) {
    if (!Array.isArray(lessons) || !lessons.length || !expContext || !options) return [];
    var ctxKey = Reflection.contextKey(expContext);
    return lessons.filter(function (l) {
      return l && USABLE[l.status] && l.context === ctxKey && options.indexOf(l.option) >= 0;
    }).map(function (l) { return l.key; });
  }

  var api = { priorsFor: priorsFor, appliedLessons: appliedLessons, MAX_PRIOR: MAX_PRIOR, STEP: STEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotRetrieve = api;
})(this);
