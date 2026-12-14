// Headless loader for js/bot-brain.js. Test helper only; nothing here ships to the site.
// Provides a stubbed window, localStorage, a minimal in-memory IndexedDB shim (enough for
// js/bot/memory.js idbAdapter), a fixed clock, and an injectable seeded RNG for the bandit.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BOT_DIR = path.resolve(here, '../../root/js/bot');
const BRAIN_SRC = readFileSync(path.resolve(here, '../../root/js/bot-brain.js'), 'utf8');
const req = createRequire(import.meta.url);

// Mulberry32: small, seedable, good enough for a uniform source.
export function seededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A tiny IndexedDB: databases -> object stores -> Map. Requests fire on microtasks and the
// transaction completes on a macrotask, which is the ordering idbAdapter relies on.
export function fakeIndexedDB(initial = {}) {
  const dbs = {};
  for (const [name, stores] of Object.entries(initial)) {
    dbs[name] = {};
    for (const [s, rows] of Object.entries(stores)) dbs[name][s] = new Map(Object.entries(rows));
  }
  return {
    _dbs: dbs,
    open(name) {
      const req = { result: null, onsuccess: null, onupgradeneeded: null, onerror: null, error: null };
      setTimeout(() => {
        dbs[name] = dbs[name] || {};
        const db = {
          objectStoreNames: { contains: (s) => !!dbs[name][s] },
          createObjectStore: (s) => { dbs[name][s] = dbs[name][s] || new Map(); },
          transaction(store) {
            const map = dbs[name][store];
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null, pending: [] };
            tx.objectStore = () => ({
              get(k) { return shimReq(() => map.get(k)); },
              put(v, k) { return shimReq(() => { map.set(k, v); return k; }); },
              delete(k) { return shimReq(() => { map.delete(k); }); },
              clear() { return shimReq(() => { map.clear(); }); },
              getAll() { return shimReq(() => Array.from(map.values())); },
              getAllKeys() { return shimReq(() => Array.from(map.keys())); },
            });
            const shimReq = (fn) => {
              const r = { result: undefined, onsuccess: undefined };
              queueMicrotask(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); });
              return r;
            };
            setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
            return tx;
          },
        };
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
  };
}

function fakeLocalStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    _map: m,
  };
}

// Load the bot modules into a fresh window, then run bot-brain.js against it.
// opts: { seed, familiarity (bool), semantic: { option: {exposures, engagements, lastSeen} } }
// Returns { RLBrain, window, flush } where flush() waits for the async semantic warm-up.
export async function loadBrain(opts = {}) {
  const window = {};
  const rng = seededRng(opts.seed ?? 1);
  window.RLBotBandit = req(path.join(BOT_DIR, 'bandit.js'));
  window.RLBotDrives = req(path.join(BOT_DIR, 'drives.js'));
  window.RLBotPersonality = req(path.join(BOT_DIR, 'personality.js'));
  window.RLBotEvaluate = req(path.join(BOT_DIR, 'evaluate.js'));
  window.RLBotMemory = req(path.join(BOT_DIR, 'memory.js'));
  window.RLBotExperience = req(path.join(BOT_DIR, 'experience.js'));
  window.RLBotReflect = req(path.join(BOT_DIR, 'reflect.js'));
  window.RLBotRetrieve = req(path.join(BOT_DIR, 'retrieve.js'));

  const semRows = {};
  for (const [k, v] of Object.entries(opts.semantic || {})) semRows[k] = { ...v };
  window.indexedDB = fakeIndexedDB({ 'rl-bot': { semantic: semRows, episodes: {}, procedural: {}, meta: {} } });
  window.RLBotConfig = { rng, familiarity: opts.familiarity !== false };
  // Only read by the dev snapshot (?botdebug=1). Absent unless a test asks for it.
  if (opts.search !== undefined) window.location = { search: opts.search };

  const localStorage = fakeLocalStorage();
  const clock = { now: opts.now ?? 1_700_000_000_000 };
  const FakeDate = { now: () => clock.now };

  // Same source as production; the only globals it sees are the stubs above.
  const fn = new Function('window', 'localStorage', 'indexedDB', 'Date', BRAIN_SRC);
  fn(window, localStorage, window.indexedDB, FakeDate);

  const flush = () => new Promise((r) => setTimeout(r, 5));
  await flush();
  return { RLBrain: window.RLBrain, window, localStorage, clock, flush };
}
