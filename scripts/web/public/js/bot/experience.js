/* ------------------------------------------------------------------
   bot/experience.js — the experience record (shape v1). Pure.

   One record per scored activity, written by bot-brain.js observe():
     { v: 1, id, t,
       context: { scrollBand, idleBand, visitBand },
       action:  { option, clipKind },
       outcome: { score, parts: { engagement, relief, novelty } },
       evidence: { engaged, urgencyBefore, urgencyAfter, repeats } }

   build(input) -> record. Takes the explicit fields and returns a valid record,
     or throws if they are not valid. Never clamps: a bad value is an error.
   validate(record) -> { ok, errors[] }. Rejects NaN/Infinity, out-of-range
     numbers, wrong types, missing keys and unknown keys, at every level.
   readRow(row) -> a view of any stored episode row. A v1 record is returned as
     is. An old row (no `exp` field, written before M1) comes back as
     { v: 0, legacy: true, t, kind, subject, outcome }.

   Enumerations are the only strings the record may hold. The brain does not
   see scroll or idle state, so those bands are 'unknown' until perception is
   wired in (not in M1).

   API (module or window.RLBotExperience): build, validate, readRow, VERSION
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var VERSION = 1;
  var SCROLL_BANDS = ['top', 'mid', 'bottom', 'unknown'];
  var IDLE_BANDS = ['short', 'long', 'unknown'];
  var VISIT_BANDS = ['first', 'return', 'unknown'];
  var CLIP_KINDS = ['idle', 'clip'];
  var MAX_ID = 64;
  var MAX_OPTION = 64;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function inRange(x, lo, hi) { return isNum(x) && x >= lo && x <= hi; }
  function isPlainObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  // Checks that obj has exactly the keys in `keys` (no missing, no unknown).
  function exactKeys(obj, keys, path, errors) {
    if (!isPlainObject(obj)) { errors.push(path + ' must be an object'); return false; }
    Object.keys(obj).forEach(function (k) {
      if (keys.indexOf(k) < 0) errors.push(path + '.' + k + ' is not a known key');
    });
    keys.forEach(function (k) {
      if (!(k in obj)) errors.push(path + '.' + k + ' is missing');
    });
    return true;
  }

  function oneOf(x, list) { return typeof x === 'string' && list.indexOf(x) >= 0; }

  function validate(rec) {
    var errors = [];
    if (!exactKeys(rec, ['v', 'id', 't', 'context', 'action', 'outcome', 'evidence'], 'record', errors)) {
      return { ok: false, errors: errors };
    }
    if (rec.v !== VERSION) errors.push('v must be ' + VERSION);
    if (typeof rec.id !== 'string' || rec.id.length === 0 || rec.id.length > MAX_ID) {
      errors.push('id must be a non-empty string up to ' + MAX_ID + ' chars');
    }
    if (!(isNum(rec.t) && rec.t >= 0 && Math.floor(rec.t) === rec.t)) errors.push('t must be a non-negative integer');

    if (exactKeys(rec.context, ['scrollBand', 'idleBand', 'visitBand'], 'context', errors)) {
      if (!oneOf(rec.context.scrollBand, SCROLL_BANDS)) errors.push('context.scrollBand is not a known band');
      if (!oneOf(rec.context.idleBand, IDLE_BANDS)) errors.push('context.idleBand is not a known band');
      if (!oneOf(rec.context.visitBand, VISIT_BANDS)) errors.push('context.visitBand is not a known band');
    }

    if (exactKeys(rec.action, ['option', 'clipKind'], 'action', errors)) {
      if (typeof rec.action.option !== 'string' || rec.action.option.length === 0 || rec.action.option.length > MAX_OPTION) {
        errors.push('action.option must be a non-empty string up to ' + MAX_OPTION + ' chars');
      }
      if (!oneOf(rec.action.clipKind, CLIP_KINDS)) errors.push('action.clipKind is not a known kind');
    }

    if (exactKeys(rec.outcome, ['score', 'parts'], 'outcome', errors)) {
      if (!inRange(rec.outcome.score, -1, 1)) errors.push('outcome.score must be a number in [-1, 1]');
      if (exactKeys(rec.outcome.parts, ['engagement', 'relief', 'novelty'], 'outcome.parts', errors)) {
        ['engagement', 'relief', 'novelty'].forEach(function (k) {
          if (!inRange(rec.outcome.parts[k], -1, 1)) errors.push('outcome.parts.' + k + ' must be a number in [-1, 1]');
        });
      }
    }

    if (exactKeys(rec.evidence, ['engaged', 'urgencyBefore', 'urgencyAfter', 'repeats'], 'evidence', errors)) {
      if (typeof rec.evidence.engaged !== 'boolean') errors.push('evidence.engaged must be a boolean');
      if (!inRange(rec.evidence.urgencyBefore, 0, 1)) errors.push('evidence.urgencyBefore must be a number in [0, 1]');
      if (!inRange(rec.evidence.urgencyAfter, 0, 1)) errors.push('evidence.urgencyAfter must be a number in [0, 1]');
      if (!(isNum(rec.evidence.repeats) && rec.evidence.repeats >= 0 && Math.floor(rec.evidence.repeats) === rec.evidence.repeats)) {
        errors.push('evidence.repeats must be a non-negative integer');
      }
    }

    return { ok: errors.length === 0, errors: errors };
  }

  // input: { id, t, context: {scrollBand, idleBand, visitBand}, action: {option, clipKind},
  //          outcome: {score, parts}, evidence: {engaged, urgencyBefore, urgencyAfter, repeats} }
  function build(input) {
    if (!isPlainObject(input)) throw new Error('experience.build: input must be an object');
    var ctx = input.context || {};
    var act = input.action || {};
    var out = input.outcome || {};
    var ev = input.evidence || {};
    var rec = {
      v: VERSION,
      id: input.id,
      t: input.t,
      context: { scrollBand: ctx.scrollBand, idleBand: ctx.idleBand, visitBand: ctx.visitBand },
      action: { option: act.option, clipKind: act.clipKind },
      outcome: {
        score: out.score,
        parts: out.parts ? { engagement: out.parts.engagement, relief: out.parts.relief, novelty: out.parts.novelty } : out.parts
      },
      evidence: {
        engaged: ev.engaged, urgencyBefore: ev.urgencyBefore, urgencyAfter: ev.urgencyAfter, repeats: ev.repeats
      }
    };
    var res = validate(rec);
    if (!res.ok) throw new Error('experience.build: ' + res.errors.join('; '));
    return rec;
  }

  function readRow(row) {
    if (row && row.exp && validate(row.exp).ok) return row.exp;
    return {
      v: 0, legacy: true,
      t: row ? row.t : undefined,
      kind: row ? row.kind : undefined,
      subject: row ? row.subject : undefined,
      outcome: row ? row.outcome : undefined
    };
  }

  var api = { build: build, validate: validate, readRow: readRow, VERSION: VERSION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotExperience = api;
})(this);
