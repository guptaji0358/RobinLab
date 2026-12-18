// Cloud sync merge and memory export/import. Run: node --test scripts/tests/bot-sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../root/js/bot/memory.js');
const S = require('../root/js/bot/sync.js');

const ep = (uid, t, importance = 0.5) => ({ uid, t, kind: 'activity', subject: 'look', outcome: importance, importance });

const laptop = {
  epoch: 0,
  brain: {
    v: 2, visits: 4, lastVisit: 100, savedAt: 100, drives: { curiosity: 0.1 }, drivesAt: 100,
    bandit: { beliefs: { x: { a: 3, b: 1, n: 4 }, y: { a: 1, b: 1, n: 1 } }, recent: ['x'] },
  },
  episodes: [ep('l1', 10), ep('shared', 20)],
  semantic: { look: { exposures: 5, engagements: 1, lastSeen: 90 } },
  procedural: { m1: { id: 'm1', version: 1, scores: [0.1] } },
  meta: { summary: { blink: { n: 3, total: 1 } }, macroBook: { from: 'laptop' } },
  lessons: { k: { key: 'k', status: 'confirmed', visits: [1, 2], contradictions: [] } },
};
const phone = {
  epoch: 0,
  brain: {
    v: 2, visits: 2, lastVisit: 200, savedAt: 200, drives: { curiosity: 0.9 }, drivesAt: 200,
    bandit: { beliefs: { y: { a: 5, b: 1, n: 6 }, z: { a: 1, b: 2, n: 1 } }, recent: ['z'] },
  },
  episodes: [ep('shared', 20), ep('p1', 30)],
  semantic: { look: { exposures: 2, engagements: 2, lastSeen: 190 }, wave: { exposures: 1, engagements: 0, lastSeen: 150 } },
  procedural: {},
  meta: { summary: { blink: { n: 1, total: 1 } }, macroBook: { from: 'phone' }, migrated: true },
  lessons: { k: { key: 'k', status: 'hypothesis', visits: [1, 2, 3, 4], contradictions: [] } },
};

const same = (a, b) => assert.equal(S.stable(a), S.stable(b));

test('the result does not depend on argument order', () => {
  same(S.merge(laptop, phone), S.merge(phone, laptop));
});

test('merging again changes nothing', () => {
  const once = S.merge(laptop, phone);
  same(S.merge(once, once), once);
  same(S.merge(once, laptop), once);
  same(S.merge(once, phone), once);
  same(S.merge(laptop, laptop), S.merge(S.merge(laptop, laptop), laptop));
});

test('inputs are left untouched', () => {
  const before = S.stable([laptop, phone]);
  S.merge(laptop, phone);
  assert.equal(S.stable([laptop, phone]), before);
});

test('each kind of data follows its rule', () => {
  const m = S.merge(laptop, phone);
  assert.deepEqual(m.episodes.map((e) => e.uid), ['l1', 'shared', 'p1']);
  assert.deepEqual(m.semantic.look, { exposures: 5, engagements: 2, lastSeen: 190 });
  assert.ok(m.semantic.wave);
  assert.deepEqual(Object.keys(m.brain.bandit.beliefs), ['x', 'y', 'z']);
  assert.equal(m.brain.bandit.beliefs.y.n, 6);
  assert.deepEqual(m.brain.drives, { curiosity: 0.9 }, 'needs come from the copy saved last');
  assert.equal(m.brain.visits, 4, 'visits take the higher value, not the sum');
  assert.equal(m.meta.summary.blink.n, 3);
  assert.equal(m.meta.macroBook.from, 'phone');
  assert.ok(m.procedural.m1, 'a macro only one device has is kept');
  assert.equal(m.lessons.k.status, 'confirmed', 'a judged lesson is not undone by a hypothesis');
});

test('the episode cap drops the least important, oldest first', () => {
  const a = { episodes: [ep('a', 1, 0.1), ep('b', 2, 0.9)] };
  const b = { episodes: [ep('c', 3, 0.1), ep('d', 4, 0.9)] };
  assert.deepEqual(S.merge(a, b, { episodeCap: 3 }).episodes.map((e) => e.uid), ['b', 'c', 'd']);
});

test('a reset discards the older copy in either order', () => {
  const reset = { epoch: 1, brain: { savedAt: 1, visits: 0 }, episodes: [] };
  for (const m of [S.merge(reset, phone), S.merge(phone, reset)]) {
    assert.equal(m.epoch, 1);
    assert.deepEqual(m.episodes, []);
    assert.deepEqual(m.semantic, {});
    assert.equal(m.brain.visits, 0);
  }
});

async function device(events) {
  const adapter = M.memoryAdapter();
  const mem = M.create(adapter);
  for (const [t, subject] of events) {
    await mem.record({ t, kind: 'activity', subject, outcome: 0.5 });
    await mem.bumpSemantic(subject, 0.5);
  }
  return { adapter, mem };
}

test('two devices export, merge and import to the same memory', async () => {
  const one = await device([[1, 'look'], [3, 'look']]);
  const two = await device([[2, 'wave']]);
  await two.adapter.put('meta', 'localOnly', 'stays');
  const merged = S.merge(
    S.toDocument({ savedAt: 1 }, await one.mem.exportAll()),
    S.toDocument({ savedAt: 2 }, await two.mem.exportAll()),
  );
  await one.mem.importAll(merged);
  await two.mem.importAll(merged);
  same(await one.mem.exportAll(), await two.mem.exportAll());
  assert.deepEqual((await one.mem.recentEpisodes(10)).map((e) => e.t), [3, 2, 1]);
  assert.equal((await one.mem.semantic('look')).exposures, 2);
  assert.equal(await two.adapter.get('meta', 'localOnly'), 'stays');

  // New events after an import keep working and do not overwrite imported rows.
  await one.mem.record({ t: 4, kind: 'activity', subject: 'look', outcome: 0.5 });
  assert.equal((await one.mem.recentEpisodes(10)).length, 4);
});

test('episodes from before uids get one, and keep it', async () => {
  const adapter = M.memoryAdapter();
  await adapter.put('episodes', 0, { t: 1, kind: 'look', subject: '', outcome: 0, importance: 0 });
  const mem = M.create(adapter);
  const first = (await mem.exportAll()).episodes[0].uid;
  assert.ok(first);
  assert.equal((await mem.exportAll()).episodes[0].uid, first);
});

test('a full memory fits within the server limit', async () => {
  const mem = M.create(M.memoryAdapter());
  for (let i = 0; i < 300; i++) {
    await mem.record({
      t: 1.8e12 + i, kind: 'activity', subject: 'lookAround', outcome: 0.123456789, visit: i,
      arm: 'treatment', lessons: ['rule|lookAround|context-key'],
      exp: {
        v: 1, id: 'exp-' + i, t: 1.8e12 + i,
        context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' },
        action: { option: 'lookAround', clipKind: 'gesture' },
        outcome: { score: 0.123456789, parts: { engagement: 0.123456789, relief: 0.123456789, novelty: 0.123456789 } },
        evidence: { engaged: true, urgencyBefore: 0.123456789, urgencyAfter: 0.123456789, repeats: 2 },
      },
    });
  }
  const bytes = Buffer.byteLength(JSON.stringify(S.toDocument({}, await mem.exportAll())));
  console.log('full episode log:', bytes, 'bytes');
  assert.ok(bytes < 384 * 1024, 'leaves room under the 512 KB request limit');
});

const C = require('../root/js/bot/sync-client.js');

// Behaves like /api/companion: versioned writes, 404 and 409.
function fakeServer() {
  const rows = new Map();
  const calls = [];
  const reply = (status, json) => ({ status, ok: status < 300, json: async () => JSON.parse(JSON.stringify(json)) });
  return {
    rows, calls,
    fetch: async (url, init) => {
      const key = init.headers.Authorization;
      calls.push({ url, method: init.method });
      const row = rows.get(key);
      if (init.method === 'GET') return row ? reply(200, row) : reply(404);
      if (init.method === 'DELETE') { rows.delete(key); return reply(204); }
      const body = JSON.parse(init.body);
      if (body.version === 0 ? row : !row) return reply(row ? 409 : 404);
      if (row && row.version !== body.version) return reply(409);
      rows.set(key, { ...body, version: body.version + 1 });
      return reply(200, { version: body.version + 1 });
    },
  };
}

function client(server, doc) {
  const items = new Map();
  const box = { doc: S.merge(doc, doc) };
  const c = C.create({
    fetch: server.fetch, sync: S, crypto: globalThis.crypto,
    storage: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) },
    brain: { read: async () => structuredClone(box.doc), apply: async (d) => { box.doc = structuredClone(d); } },
  });
  return { c, box };
}

test('codes are 128 random bits and accept the grouped form', () => {
  const code = C.newCode(globalThis.crypto);
  assert.match(code, /^[A-Z2-7]{26}$/);
  assert.equal(C.cleanCode(code.toLowerCase().match(/.{1,4}/g).join('-')), code);
  assert.equal(C.cleanCode('abc'), null);
});

test('nothing is sent until sync is turned on', async () => {
  const server = fakeServer();
  const a = client(server, laptop);
  assert.equal(await a.c.syncNow(), false);
  assert.equal(server.calls.length, 0);
});

test('a second device links, both stay in step, and deletion turns sync off', async () => {
  const server = fakeServer();
  const a = client(server, laptop);
  const b = client(server, phone);
  const code = await a.c.turnOn();
  assert.ok(!server.calls.some((x) => x.url.includes(C.cleanCode(code))), 'the code is never in a URL');

  await b.c.link(code, 'combine');
  await a.c.syncNow();
  same(a.box.doc, b.box.doc);
  assert.equal(a.box.doc.episodes.length, 3);

  const before = server.calls.length;
  await a.c.syncNow();
  assert.deepEqual(server.calls.slice(before).map((x) => x.method), ['GET'], 'no upload when nothing changed');

  await b.c.remove();
  assert.equal(await a.c.syncNow(), false);
  assert.equal(a.c.enabled(), false);
  assert.equal(server.rows.size, 0, 'the other device did not re-create the copy');
});

test('"use saved robot" replaces local memory, and a wrong code changes nothing', async () => {
  const server = fakeServer();
  const a = client(server, laptop);
  const b = client(server, phone);
  const code = await a.c.turnOn();
  await assert.rejects(b.c.link('A'.repeat(26), 'cloud'), { reason: 'not-found' });
  assert.equal(b.c.enabled(), false);
  await b.c.link(code, 'cloud');
  same(b.box.doc, a.box.doc);
});
