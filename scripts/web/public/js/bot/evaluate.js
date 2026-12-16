/* ------------------------------------------------------------------
   bot/evaluate.js — self-evaluation. Turns what happened after an activity
   into one outcome in [-1, 1] for the bandit and the episode log.

   Three parts, each in [-1, 1]:
     engagement  visitor moved, clicked or scrolled (+1), or nothing (-1)
     relief      how much the most urgent drive fell (+) or rose (-)
     novelty     the activity was new to this context (+), repeated (-)

   score = wEngage*engagement + wRelief*relief + wNovel*novelty, divided by the
   sum of the weights and clamped. Weights are config, not learned: they are
   the robot's values and are tuned by the evaluation harness, not by feel.

   Pure maths. Takes already-computed inputs; reads nothing from the page.

   API (module or window.RLBotEvaluate):
     evaluate(input, weights?) -> { score, parts }
       input: { engaged: boolean, urgencyBefore, urgencyAfter, repeats }
         urgencyBefore/After: the highest drive value before/after (0–1)
         repeats: how many times this activity ran in the recent window (≥ 0)
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var DEFAULT_WEIGHTS = { engage: 1, relief: 0.6, novel: 0.4 };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  function evaluate(input, weights) {
    var w = Object.assign({}, DEFAULT_WEIGHTS, weights || {});
    var engagement = input.engaged ? 1 : -1;
    // Urgency fell: relief. Urgency rose: the activity made things worse.
    var before = clamp(Number(input.urgencyBefore) || 0, 0, 1);
    var after = clamp(Number(input.urgencyAfter) || 0, 0, 1);
    var relief = clamp((before - after) * 2, -1, 1);
    // Novelty falls with repeats: 0 repeats is +1, 1 is 0, 2 or more goes negative.
    var repeats = Math.max(0, Number(input.repeats) || 0);
    var novelty = clamp(1 - repeats, -1, 1);

    var total = w.engage + w.relief + w.novel;
    var score = (w.engage * engagement + w.relief * relief + w.novel * novelty) / total;
    return {
      score: clamp(score, -1, 1),
      parts: { engagement: engagement, relief: relief, novelty: novelty }
    };
  }

  var api = { evaluate: evaluate, DEFAULT_WEIGHTS: DEFAULT_WEIGHTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotEvaluate = api;
})(this);
