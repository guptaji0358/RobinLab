/* ------------------------------------------------------------------
   bot/validate.js — M5: confirm or refute lessons by controlled use. Pure.

   A lesson is only a hypothesis until it has been TESTED. For each visit where a
   lesson applies (its option and context match the choice), the visit is put in
   one of two arms, decided once, at choice time:

     treatment  the lesson's prior is used in the draw (the normal case)
     control    the prior is skipped for that draw (a random HOLDOUT share)

   The arm is stored on the episode row (row.arm, row.lessons = lesson keys that
   applied). validate() compares the mean outcome of the two arms per lesson:

     treatment - control >= MIN_EFFECT and both arms >= MIN_SAMPLES  -> 'confirmed'
     treatment - control <= EQUAL_BAND (0.05) and both arms >= MIN_SAMPLES -> 'refuted'
     otherwise (too few samples, or a small difference)              -> 'hypothesis'

   Only 'hypothesis' lessons are judged. 'confirmed' and 'refuted' are left as they
   are, so a later noisy window cannot undo a decision.

   Attribution (M7, visit-level, owner decision 2026-12-14): a row counts for a lesson when
   the lesson is the sole lesson that applied to that decision. Its outcome is the visit's
   outcome under the arm it was assigned to (intention-to-treat per applicable visit). Multi-
   lesson visits are confounded and excluded. The chosen option is NOT used to filter rows:
   conditioning on it compared post-treatment selections and mis-judged lessons (Look_Left).
   Each lesson reports the excluded count in `excluded.confounded`.

   API (module or window.RLBotValidate):
     validate(rows, lessons) -> lessons (updated copies)
     decide(treatmentScores, controlScores) -> 'confirmed' | 'refuted' | 'hypothesis'
     HOLDOUT, MIN_SAMPLES, MIN_EFFECT
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var HOLDOUT = 0.2;       // share of applicable visits that do not use the lesson
  var MIN_SAMPLES = 30;    // per arm, before any decision
  var MIN_EFFECT = 0.1;    // treatment mean must beat control by this much to confirm
  var EQUAL_BAND = 0.05;   // treatment within this of control (or below) counts as equal: refuted

  function mean(xs) {
    return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
  }

  // Pure decision from two arrays of outcome scores.
  function decide(treatment, control) {
    if (!treatment || !control) return 'hypothesis';
    if (treatment.length < MIN_SAMPLES || control.length < MIN_SAMPLES) return 'hypothesis';
    var t = mean(treatment);
    var c = mean(control);
    if (t - c >= MIN_EFFECT) return 'confirmed';
    // "Equal or better" for control: within EQUAL_BAND counts as equal, so noise in a null
    // effect does not decide on which arm happened to be ahead.
    if (t - c <= EQUAL_BAND) return 'refuted';
    return 'hypothesis';
  }

  // Per-lesson attribution (M7). A row counts for lesson L only when:
  //   - it has an arm (treatment or control) and a finite outcome;
  //   - L is its ONLY applicable lesson. If several lessons applied to one decision, the
  //     observation is confounded: no lesson is confirmed or refuted by it.
  // The chosen option is not checked (visit-level judgment). Rows that fail are counted as
  // confounded and otherwise ignored.
  function armScores(rows, lesson) {
    var out = { treatment: [], control: [], confounded: 0 };
    (rows || []).forEach(function (r) {
      if (!r || (r.arm !== 'treatment' && r.arm !== 'control')) return;
      if (!Array.isArray(r.lessons) || r.lessons.indexOf(lesson.key) < 0) return;
      var s = Number(r.outcome);
      if (!isFinite(s)) return;
      if (r.lessons.length !== 1) { out.confounded++; return; }
      out[r.arm].push(s);
    });
    return out;
  }

  // Returns the lessons with status updated where the evidence decides. Input is not mutated.
  function validate(rows, lessons) {
    return (lessons || []).map(function (l) {
      if (!l || l.status !== 'hypothesis') return l;
      var arms = armScores(rows, l);
      var status = decide(arms.treatment, arms.control);
      var copy = Object.assign({}, l);
      copy.status = status;
      copy.trial = { treatment: arms.treatment.length, control: arms.control.length };
      copy.excluded = { confounded: arms.confounded };
      return copy;
    });
  }

  // Holdout draw for one applicable visit. rng returns a number in [0, 1).
  function assignArm(rng) {
    return (rng ? rng() : Math.random()) < HOLDOUT ? 'control' : 'treatment';
  }

  var api = { validate: validate, decide: decide, assignArm: assignArm,
    HOLDOUT: HOLDOUT, MIN_SAMPLES: MIN_SAMPLES, MIN_EFFECT: MIN_EFFECT, EQUAL_BAND: EQUAL_BAND };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotValidate = api;
})(this);
