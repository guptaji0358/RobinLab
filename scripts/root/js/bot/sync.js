/* ------------------------------------------------------------------
   bot/sync.js — merge rules for the opt-in cloud copy of the robot's memory.
   Design: scripts/docs/COMPANION-SYNC.md. Pure functions: no DOM, no network,
   no storage. Nothing loads this on the site yet.

   Document: { epoch, brain, episodes: [row], semantic: {id: rec},
               procedural: {id: rec}, meta: {summary, macroBook, brain, migrated},
               lessons: {key: lesson} }
   `brain` is the 'rl-bot-bandit' state; the rest is memory.exportAll().

   merge(a, b) gives the same result in either order, and merging the same copy
   again changes nothing. Counts take the higher value, never the sum.
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var EPISODE_CAP = 300;   // same as memory.js

  // JSON with sorted keys: a tie-break that does not depend on argument order.
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
        .map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    }
    return v === undefined ? 'null' : JSON.stringify(v);
  }

  function num(x) { return Number(x) || 0; }
  function obj(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }

  // The higher of two values by a list of numeric ranks, then by content.
  function best(a, b, ranks) {
    if (a === undefined || a === null) return b;
    if (b === undefined || b === null) return a;
    var ra = ranks ? ranks(a) : [], rb = ranks ? ranks(b) : [];
    for (var i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i] ? a : b;
    return stable(a) >= stable(b) ? a : b;
  }

  function union(a, b, pick) {
    var out = {};
    a = obj(a); b = obj(b);
    Object.keys(a).concat(Object.keys(b)).sort().forEach(function (k) { out[k] = pick(a[k], b[k]); });
    return out;
  }

  function mergeEpisodes(a, b, cap) {
    var byId = {};
    (a || []).concat(b || []).forEach(function (row) {
      var id = row.uid || stable(row);
      byId[id] = best(byId[id], row);
    });
    var rows = Object.keys(byId).map(function (id) { return { id: id, row: byId[id] }; });
    function age(x, y) { return num(x.row.t) - num(y.row.t) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0); }
    // Drop the least important, oldest first (memory.js retention), without summarising:
    // the other copy may already have counted these rows.
    rows.sort(function (x, y) { return num(x.row.importance) - num(y.row.importance) || age(x, y); });
    return rows.slice(Math.max(0, rows.length - cap)).sort(age).map(function (x) { return x.row; });
  }

  function mergeSemantic(a, b) {
    if (!a || !b) return a || b;
    return {
      exposures: Math.max(num(a.exposures), num(b.exposures)),
      engagements: Math.max(num(a.engagements), num(b.engagements)),
      lastSeen: Math.max(num(a.lastSeen), num(b.lastSeen))
    };
  }

  function lessonRank(l) {
    var judged = l.status === 'confirmed' || l.status === 'refuted' ? 1 : 0;
    return [judged, (l.visits || []).length + (l.contradictions || []).length];
  }

  // `newer` and `older` are whole brain states, already ordered.
  function mergeBrain(newer, older) {
    if (!newer || !older) return newer || older || null;
    var out = {};
    Object.keys(older).forEach(function (k) { out[k] = older[k]; });
    Object.keys(newer).forEach(function (k) {
      if (newer[k] !== null && newer[k] !== undefined) out[k] = newer[k];
    });
    ['visits', 'lastVisit', 'savedAt'].forEach(function (k) {
      if (k in out) out[k] = Math.max(num(newer[k]), num(older[k]));
    });
    if (newer.bandit || older.bandit) {
      var nb = obj(newer.bandit), ob = obj(older.bandit);
      out.bandit = {
        beliefs: union(nb.beliefs, ob.beliefs, function (x, y) {
          return best(x, y, function (belief) { return [num(belief.n)]; });
        }),
        recent: nb.recent || ob.recent || []
      };
    }
    return out;
  }

  function savedAt(doc) {
    var brain = obj(doc.brain);
    return num(brain.savedAt) || num(brain.drivesAt);
  }

  function merge(a, b, opts) {
    var cap = (opts && opts.episodeCap) || EPISODE_CAP;
    a = obj(a); b = obj(b);
    // A reset raises the epoch: the older copy is discarded, so deleted memory stays deleted.
    if (num(a.epoch) !== num(b.epoch)) {
      var kept = num(a.epoch) > num(b.epoch) ? a : b;
      return merge(kept, kept, opts);
    }
    var newer = best(a, b, function (d) { return [savedAt(d)]; });
    var older = newer === a ? b : a;
    var nm = obj(newer.meta), om = obj(older.meta);

    var meta = {};
    var summary = union(nm.summary, om.summary, function (x, y) {
      return best(x, y, function (s) { return [num(s.n)]; });
    });
    if (Object.keys(summary).length) meta.summary = summary;
    var book = nm.macroBook || om.macroBook;
    if (book) meta.macroBook = book;
    var legacy = nm.brain || om.brain;
    if (legacy) meta.brain = legacy;
    if (nm.migrated || om.migrated) meta.migrated = true;

    return {
      epoch: num(a.epoch),
      brain: mergeBrain(newer.brain, older.brain),
      episodes: mergeEpisodes(a.episodes, b.episodes, cap),
      semantic: union(a.semantic, b.semantic, mergeSemantic),
      // Macros: the copy saved last wins per id.
      procedural: union(newer.procedural, older.procedural, function (x, y) { return x || y; }),
      meta: meta,
      lessons: union(a.lessons, b.lessons, function (x, y) { return best(x, y, lessonRank); })
    };
  }

  // Put the two halves of a device's memory into one document.
  function toDocument(brain, stores) {
    var s = obj(stores);
    return {
      epoch: num(obj(brain).epoch), brain: brain || null,
      episodes: s.episodes || [], semantic: s.semantic || {}, procedural: s.procedural || {},
      meta: s.meta || {}, lessons: s.lessons || {}
    };
  }

  var api = { merge: merge, toDocument: toDocument, stable: stable, EPISODE_CAP: EPISODE_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotSync = api;
})(this);
