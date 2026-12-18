/* ------------------------------------------------------------------
   bot/memory.js — the robot's persistent memory. Local only.

   Five stores, all behind a small async adapter:
     episodes    bounded log of recent events, each with an importance
     semantic    per-affordance counters (exposures, engagements, last seen)
     procedural  learned macros (data only), each with a score history
     meta        small key/value: the migrated brain, reset markers
     lessons     M3: rule-based lessons with status, support, contradictions (see reflect.js)

   Episode rows may carry `exp`, a full experience record (experience.js, v1).
   Rows without it are older rows and stay valid.

   Retention: when episodes exceed EPISODE_CAP, the least important
   OLDEST events are folded into per-kind summary counts in meta, then
   deleted. Summaries are small and kept indefinitely; raw events are not.

   Adapter (async):
     get(store, key) put(store, key, value) del(store, key)
     all(store) -> [{key, value}]   clear(store)
   Two adapters are provided: memoryAdapter() for tests and idbAdapter(indexedDB)
   for the browser. Nothing here touches the DOM.

   Migration: migrateBrain(storageLike) copies the old localStorage
   'rl-bot-brain' blob into meta once. The old key is left in place as a backup.

   API (module or window.RLBotMemory): create(adapter, opts) -> memory
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var STORES = ['episodes', 'semantic', 'procedural', 'meta', 'lessons'];
  var DB_VERSION = 2;          // v2 adds the 'lessons' store (M3). Upgrade keeps existing stores.
  var EPISODE_CAP = 300;       // raw events kept
  var SCORE_HISTORY = 20;      // scores kept per macro
  var MACRO_MIN_RUNS = 8;      // a macro is judged only after this many runs
  var MACRO_FLOOR = -0.2;      // below this mean after MIN_RUNS, it is pruned
  var BRAIN_KEY = 'rl-bot-brain';
  var KEYED_STORES = ['semantic', 'procedural', 'meta', 'lessons'];
  var SYNCED_META = ['summary', 'macroBook', 'brain', 'migrated'];

  // Identifies an episode across devices; the local integer key does not.
  function newUid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  function memoryAdapter() {
    var data = {};
    STORES.forEach(function (s) { data[s] = new Map(); });
    return {
      get: async function (s, k) { return data[s].has(k) ? data[s].get(k) : undefined; },
      put: async function (s, k, v) { data[s].set(k, v); },
      del: async function (s, k) { data[s].delete(k); },
      all: async function (s) { return Array.from(data[s].entries()).map(function (e) { return { key: e[0], value: e[1] }; }); },
      clear: async function (s) { data[s].clear(); }
    };
  }

  function idbAdapter(idb, name) {
    name = name || 'rl-bot';
    var dbp = new Promise(function (resolve, reject) {
      var req = idb.open(name, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        STORES.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    function run(s, mode, fn) {
      return dbp.then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(s, mode);
          var store = tx.objectStore(s);
          var out;
          var r = fn(store);
          if (r && r.onsuccess !== undefined) {
            r.onsuccess = function () { out = r.result; };
          }
          tx.oncomplete = function () { resolve(out); };
          tx.onerror = function () { reject(tx.error); };
          tx.onabort = function () { reject(tx.error); };
        });
      });
    }
    return {
      get: function (s, k) { return run(s, 'readonly', function (st) { return st.get(k); }); },
      put: function (s, k, v) { return run(s, 'readwrite', function (st) { st.put(v, k); }); },
      del: function (s, k) { return run(s, 'readwrite', function (st) { st.delete(k); }); },
      all: function (s) {
        return dbp.then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(s, 'readonly');
            var st = tx.objectStore(s);
            var keys = st.getAllKeys();
            var vals = st.getAll();
            tx.oncomplete = function () {
              resolve(keys.result.map(function (k, i) { return { key: k, value: vals.result[i] }; }));
            };
            tx.onerror = function () { reject(tx.error); };
          });
        });
      },
      clear: function (s) { return run(s, 'readwrite', function (st) { st.clear(); }); }
    };
  }

  function create(adapter, opts) {
    var cap = (opts && opts.episodeCap) || EPISODE_CAP;
    var nextId = 0;
    var ready = adapter.all('episodes').then(function (rows) {
      rows.forEach(function (r) { if (r.key >= nextId) nextId = r.key + 1; });
    });

    async function summaries() {
      return (await adapter.get('meta', 'summary')) || {};
    }

    // Record one event. importance defaults to the size of the outcome.
    async function record(ev) {
      await ready;
      var outcome = clamp(Number(ev.outcome) || 0, -1, 1);
      var importance = clamp(typeof ev.importance === 'number' ? ev.importance : Math.abs(outcome), 0, 1);
      var id = nextId++;
      var row = {
        uid: newUid(),
        t: Number(ev.t) || Date.now(),
        kind: String(ev.kind || 'event'),
        subject: String(ev.subject || ''),
        outcome: outcome,
        importance: importance
      };
      // Optional full experience record (see experience.js). Rows written before it existed have none.
      if (ev.exp && typeof ev.exp === 'object') row.exp = ev.exp;
      // Visit number (M3): lessons count distinct visits, not repeated events.
      if (Number.isInteger(ev.visit) && ev.visit >= 0) row.visit = ev.visit;
      // Holdout (M5): the arm this visit was in and the lessons that applied. Without these the
      // validator never sees a treatment/control split, so no live lesson can be judged.
      if (ev.arm === 'treatment' || ev.arm === 'control') row.arm = ev.arm;
      if (Array.isArray(ev.lessons) && ev.lessons.length) {
        row.lessons = ev.lessons.filter(function (k) { return typeof k === 'string'; });
      }
      await adapter.put('episodes', id, row);
      await enforceCap();
      return id;
    }

    // Fold the least important, oldest events into summary counts.
    async function enforceCap() {
      var rows = await adapter.all('episodes');
      if (rows.length <= cap) return 0;
      rows.sort(function (a, b) {
        return (a.value.importance - b.value.importance) || (a.key - b.key);
      });
      var excess = rows.slice(0, rows.length - cap);
      var sum = await summaries();
      excess.forEach(function (r) {
        var e = r.value;
        var bucket = sum[e.kind] || (sum[e.kind] = { n: 0, total: 0 });
        bucket.n += 1;
        bucket.total += e.outcome;
      });
      await adapter.put('meta', 'summary', sum);
      for (var i = 0; i < excess.length; i++) await adapter.del('episodes', excess[i].key);
      return excess.length;
    }

    async function recentEpisodes(limit) {
      await ready;
      var rows = await adapter.all('episodes');
      rows.sort(function (a, b) { return b.key - a.key; });
      return rows.slice(0, limit || 50).map(function (r) { return r.value; });
    }

    // Semantic memory: what the robot has seen and how it responded.
    // Writes are queued: a read-modify-write must not interleave with another one
    // for the same affordance, or increments are lost.
    var semQueue = Promise.resolve();
    function bumpSemantic(id, outcome) {
      var job = semQueue.then(async function () {
        var s = (await adapter.get('semantic', id)) || { exposures: 0, engagements: 0, lastSeen: 0 };
        s.exposures += 1;
        if (typeof outcome === 'number' && outcome > 0) s.engagements += 1;
        s.lastSeen = Date.now();
        await adapter.put('semantic', id, s);
        return s;
      });
      semQueue = job.catch(function () {});
      return job;
    }
    function semantic(id) { return adapter.get('semantic', id); }
    // Every affordance's counts, as { id: record }. Used to warm a synchronous cache.
    async function semanticAll() {
      var rows = await adapter.all('semantic');
      var out = {};
      rows.forEach(function (r) { out[r.key] = r.value; });
      return out;
    }

    // Procedural memory: macros are plain data, scored by outcome.
    function validMacro(m) {
      return m && typeof m.id === 'string' && m.id &&
        Number.isInteger(m.version) && m.version >= 1 &&
        Array.isArray(m.steps) && m.steps.length > 0 && m.steps.length <= 12 &&
        m.steps.every(function (s) { return s && typeof s.primitive === 'string' && s.primitive; });
    }

    async function putMacro(m) {
      if (!validMacro(m)) throw new Error('invalid macro');
      var prev = await adapter.get('procedural', m.id);
      var rec = prev && prev.version === m.version ? prev
        : { id: m.id, version: m.version, steps: m.steps.map(function (s) { return { primitive: s.primitive }; }),
            scores: [], retired: false };
      await adapter.put('procedural', m.id, rec);
      return rec;
    }

    async function scoreMacro(id, score) {
      var rec = await adapter.get('procedural', id);
      if (!rec || rec.retired) return null;
      rec.scores.push(clamp(Number(score) || 0, -1, 1));
      if (rec.scores.length > SCORE_HISTORY) rec.scores.shift();
      if (rec.scores.length >= MACRO_MIN_RUNS && mean(rec.scores) < MACRO_FLOOR) rec.retired = true;
      await adapter.put('procedural', id, rec);
      return rec;
    }

    function mean(xs) { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; }

    // Lessons (M3). update(episodes, storedLessons) -> lessons to write, e.g. reflect.extract.
    // Queued like semantic writes, so two reflections cannot overwrite each other's visits.
    var lessonQueue = Promise.resolve();
    function updateLessons(update) {
      var job = lessonQueue.then(async function () {
        await ready;
        var episodes = (await recentEpisodes(EPISODE_CAP)) || [];
        var stored = (await adapter.all('lessons')).map(function (r) { return r.value; });
        var next = update(episodes, stored) || [];
        for (var i = 0; i < next.length; i++) await adapter.put('lessons', next[i].key, next[i]);
        return next;
      });
      lessonQueue = job.catch(function () {});
      return job;
    }
    // M6 persistence: the macro book (active macros, trials, previous versions) is one JSON
    // blob in meta. Written by bot-brain.js after each change; read once at startup.
    async function putMacroBook(state) {
      await ready;
      await adapter.put('meta', 'macroBook', JSON.parse(JSON.stringify(state)));
      return true;
    }
    async function getMacroBook() {
      await ready;
      var v = await adapter.get('meta', 'macroBook');
      return v === undefined ? null : v;
    }
    async function lessons() {
      return (await adapter.all('lessons')).map(function (r) { return r.value; });
    }

    // Cloud sync (sync.js): every synced store as plain data. Episodes written
    // before uids existed get one here, once, so later exports agree.
    async function exportAll() {
      await ready;
      var out = { episodes: [] };
      var eps = await adapter.all('episodes');
      eps.sort(function (a, b) { return a.key - b.key; });
      for (var i = 0; i < eps.length; i++) {
        if (!eps[i].value.uid) {
          eps[i].value.uid = newUid();
          await adapter.put('episodes', eps[i].key, eps[i].value);
        }
        out.episodes.push(eps[i].value);
      }
      for (var s = 0; s < KEYED_STORES.length; s++) {
        var store = KEYED_STORES[s], map = out[store] = {};
        (await adapter.all(store)).forEach(function (r) {
          if (store !== 'meta' || SYNCED_META.indexOf(r.key) !== -1) map[r.key] = r.value;
        });
      }
      return JSON.parse(JSON.stringify(out));
    }

    // Replace the synced stores with `data` (the shape exportAll returns). New rows are
    // written before old ones are removed, so an interrupted import loses nothing.
    function importAll(data) {
      var job = Promise.all([semQueue, lessonQueue]).then(async function () {
        await ready;
        var old = await adapter.all('episodes');
        var rows = (data.episodes || []).slice().sort(function (a, b) { return a.t - b.t; });
        for (var i = 0; i < rows.length; i++) await adapter.put('episodes', nextId++, rows[i]);
        for (var j = 0; j < old.length; j++) await adapter.del('episodes', old[j].key);
        for (var s = 0; s < KEYED_STORES.length; s++) {
          var store = KEYED_STORES[s], next = data[store] || {};
          var keys = Object.keys(next);
          for (var k = 0; k < keys.length; k++) await adapter.put(store, keys[k], next[keys[k]]);
          var have = await adapter.all(store);
          for (var h = 0; h < have.length; h++) {
            var key = have[h].key;
            // 'migrated' is kept, so the old localStorage brain is never imported again.
            var local = store === 'meta' && (SYNCED_META.indexOf(key) === -1 || key === 'migrated');
            if (!local && !Object.prototype.hasOwnProperty.call(next, key)) await adapter.del(store, key);
          }
        }
        return true;
      });
      semQueue = lessonQueue = job.catch(function () {});
      return job;
    }

    // Migrate the old localStorage bot brain once. storageLike needs getItem.
    async function migrateBrain(storageLike) {
      if (await adapter.get('meta', 'migrated')) return false;
      var raw = null;
      try { raw = storageLike.getItem(BRAIN_KEY); } catch (err) { raw = null; }
      if (raw) {
        var old = null;
        try { old = JSON.parse(raw); } catch (err) { old = null; }
        if (old && typeof old === 'object') {
          await adapter.put('meta', 'brain', {
            values: old.values || {}, counts: old.counts || {},
            visits: Number(old.visits) || 0, lastVisit: Number(old.lastVisit) || 0
          });
        }
      }
      await adapter.put('meta', 'migrated', true);
      return true;
    }

    async function reset() {
      for (var i = 0; i < STORES.length; i++) await adapter.clear(STORES[i]);
      nextId = 0;
    }

    // Rows per store, for the dev snapshot. Counts only; no row contents.
    async function counts() {
      var out = {};
      for (var i = 0; i < STORES.length; i++) out[STORES[i]] = (await adapter.all(STORES[i])).length;
      return out;
    }

    async function stats() {
      var eps = await adapter.all('episodes');
      var macros = await adapter.all('procedural');
      var sum = await summaries();
      var folded = Object.keys(sum).reduce(function (n, k) { return n + sum[k].n; }, 0);
      return {
        episodes: eps.length,
        summarised: folded,
        macros: macros.length,
        retiredMacros: macros.filter(function (m) { return m.value.retired; }).length
      };
    }

    return {
      record: record, recentEpisodes: recentEpisodes, enforceCap: enforceCap,
      bumpSemantic: bumpSemantic, semantic: semantic, semanticAll: semanticAll,
      putMacro: putMacro, scoreMacro: scoreMacro,
      putMacroBook: putMacroBook, getMacroBook: getMacroBook,
      updateLessons: updateLessons, lessons: lessons,
      exportAll: exportAll, importAll: importAll,
      migrateBrain: migrateBrain, reset: reset, summaries: summaries, stats: stats, counts: counts
    };
  }

  var api = { create: create, memoryAdapter: memoryAdapter, idbAdapter: idbAdapter,
    EPISODE_CAP: EPISODE_CAP, MACRO_MIN_RUNS: MACRO_MIN_RUNS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotMemory = api;
})(this);
