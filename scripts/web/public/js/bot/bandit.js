/* ------------------------------------------------------------------
   bot/bandit.js — contextual learner. Pure JS, no DOM, no storage.

   Each (context, option) pair has a Beta(alpha, beta) belief about how
   likely that option is to be followed by engagement. An outcome in
   [-1, 1] is mapped to a success share p = (outcome + 1) / 2 and added
   as fractional evidence: alpha += p, beta += 1 - p.

   choose() draws one sample from every option's belief in the current
   context and takes the largest (Thompson sampling). Uncertain options
   get explored naturally; well-known good options win more often.

   Beliefs decay slightly on every update (DISCOUNT), so the learner can
   adapt when a visitor's habits change instead of freezing on old data.

   Habituation: an option repeated recently is penalised in the draw, so
   the robot does not loop one clip forever.

   The context is any plain object. It is turned into a key from its
   discrete fields only, so continuous values must be binned by the caller.

   API:
     create({ rng?, discount?, habit? }) -> learner
     learner.choose(options, context, bias?, priors?) -> option name, or null
                                             priors (M4): { option: delta }, bounded nudge
     learner.observe(outcome)            -> credits the last choice, [-1, 1]
     learner.belief(option, context)     -> { alpha, beta, mean, n }
     learner.toJSON() / learner.fromJSON(obj)
   Exports as module.exports, or window.RLBotBandit in the browser.
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var DISCOUNT = 0.995;   // per update: slow forgetting
  var HABIT = 0.9;        // penalty multiplier per recent repeat (0.7 swamped learning)
  var RECENT_MAX = 20;
  var PRIOR = 1;          // Beta(1, 1): no opinion yet
  var PENDING_MAX = 32;   // choices still waiting for an outcome; older ones are dropped

  function defaultRng() { return Math.random(); }

  // Gamma(shape k, scale 1) via Marsaglia–Tsang; enough for Beta draws.
  function gammaSample(k, rng) {
    if (k < 1) return gammaSample(k + 1, rng) * Math.pow(rng(), 1 / k);
    var d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      var x, v;
      do {
        // Box–Muller normal from the injected uniform source
        var u1 = Math.max(rng(), 1e-12), u2 = rng();
        x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      var u = rng();
      if (u < 1 - 0.0331 * x * x * x * x) return d * v;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
  }

  function betaSample(a, b, rng) {
    var x = gammaSample(a, rng), y = gammaSample(b, rng);
    return x / (x + y);
  }

  function contextKey(ctx) {
    if (!ctx || typeof ctx !== 'object') return '';
    return Object.keys(ctx).sort().map(function (k) { return k + '=' + String(ctx[k]); }).join('|');
  }

  function create(opts) {
    opts = opts || {};
    var rng = opts.rng || defaultRng;
    var discount = typeof opts.discount === 'number' ? opts.discount : DISCOUNT;
    var habit = typeof opts.habit === 'number' ? opts.habit : HABIT;

    var beliefs = {};   // key: ctxKey + '#' + option -> { a, b, n }
    var recent = [];    // { key, option } most recent last
    var pending = {};   // choice id -> belief key, awaiting an outcome
    var pendingIds = []; // insertion order, so the oldest pending choice is dropped first
    var nextId = 1;
    var lastId = null;  // id of the most recent choice

    function slot(key) {
      return beliefs[key] || (beliefs[key] = { a: PRIOR, b: PRIOR, n: 0 });
    }

    function repeats(option) {
      var n = 0;
      for (var i = recent.length - 1; i >= 0; i--) if (recent[i].option === option) n++;
      return n;
    }

    // bias (optional): { option: multiplier }, applied to the draw. Traits use it
    // to nudge choices without splitting the beliefs into more contexts.
    // priors (optional, M4): { option: delta }, added to the sampled success probability and
    // clamped to [0, 1]. So a prior moves a draw by at most |delta|; stored beliefs are untouched.
    function choose(options, context, bias, priors) {
      if (!options || !options.length) return null;
      var ck = contextKey(context);
      var best = null, bestScore = -Infinity;
      for (var i = 0; i < options.length; i++) {
        var opt = options[i];
        var s = slot(ck + '#' + opt);
        var w = bias && typeof bias[opt] === 'number' && bias[opt] > 0 ? bias[opt] : 1;
        var p = betaSample(s.a, s.b, rng);
        // Tie fix v2 (new-feature/reports/tie-fix-v2-result.md): no lower clamp, so a prior can
        // push an option below zero and it ranks below others instead of tying at 0.
        if (priors && typeof priors[opt] === 'number') p = Math.min(1, p + priors[opt]);
        var draw = p * w * Math.pow(habit, repeats(opt));
        if (draw > bestScore) { bestScore = draw; best = opt; }
      }
      recent.push({ option: best, key: ck + '#' + best });
      if (recent.length > RECENT_MAX) recent.shift();
      // Each choice gets its own id, so an outcome credits the choice it followed,
      // even when other choices were made in between (idle clips, wander moves).
      lastId = nextId++;
      pending[lastId] = ck + '#' + best;
      pendingIds.push(lastId);
      if (pendingIds.length > PENDING_MAX) delete pending[pendingIds.shift()];
      return best;
    }

    function lastChoiceId() { return lastId; }

    // observe(outcome, id?): credits choice `id`, or the most recent choice if no id.
    function observe(outcome, id) {
      var target = id === undefined || id === null ? lastId : id;
      if (target === null || !(target in pending)) return false;
      if (typeof outcome !== 'number' || !isFinite(outcome)) return false;
      var p = Math.min(1, Math.max(0, (outcome + 1) / 2));
      var s = slot(pending[target]);
      // Decay this belief a little, then add the new evidence.
      s.a = s.a * discount + p;
      s.b = s.b * discount + (1 - p);
      s.n += 1;
      delete pending[target];
      pendingIds = pendingIds.filter(function (x) { return x !== target; });
      return true;
    }

    function belief(option, context) {
      var s = slot(contextKey(context) + '#' + option);
      return { alpha: s.a, beta: s.b, mean: s.a / (s.a + s.b), n: s.n };
    }

    function toJSON() {
      return { beliefs: beliefs, recent: recent };
    }

    function fromJSON(obj) {
      if (!obj || typeof obj !== 'object' || !obj.beliefs) return false;
      beliefs = obj.beliefs;
      recent = Array.isArray(obj.recent) ? obj.recent.slice(-RECENT_MAX) : [];
      pending = {};
      pendingIds = [];
      lastId = null;
      return true;
    }

    // How many of the last `window` choices were this option (any context).
    function recentRepeats(option, window) {
      var n = typeof window === 'number' ? window : RECENT_MAX;
      var c = 0;
      for (var i = recent.length - 1, seen = 0; i >= 0 && seen < n; i--, seen++) {
        if (recent[i].option === option) c++;
      }
      return c;
    }

    return { choose: choose, observe: observe, belief: belief, lastChoiceId: lastChoiceId,
      recentRepeats: recentRepeats, toJSON: toJSON, fromJSON: fromJSON };
  }

  var api = { create: create, betaSample: betaSample, contextKey: contextKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotBandit = api;
})(this);
