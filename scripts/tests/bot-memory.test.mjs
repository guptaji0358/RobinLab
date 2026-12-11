// Bot step 2: memory retention, semantic, procedural, migration. Run: node --test scripts/tests/bot-memory.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('../root/js/bot/memory.js');

const fresh = (cap) => M.create(M.memoryAdapter(), cap ? { episodeCap: cap } : undefined);

test('episodes are capped, and the least important oldest go first', async () => {
  const mem = fresh(5);
  for (let i = 0; i < 8; i++) {
    // i=0..2 are weak (importance 0.1), i=3..7 strong (0.9)
    await mem.record({ t: i, kind: 'look', outcome: 0, importance: i < 3 ? 0.1 : 0.9 });
  }
  const s = await mem.stats();
  assert.equal(s.episodes, 5);
  assert.equal(s.summarised, 3);
  const kept = (await mem.recentEpisodes(10)).map((e) => e.t).sort();
  assert.deepEqual(kept, [3, 4, 5, 6, 7], 'weak old events were folded, strong ones kept');
});

test('folded events survive as summary counts', async () => {
  const mem = fresh(2);
  await mem.record({ t: 1, kind: 'blink', outcome: 0.5, importance: 0 });
  await mem.record({ t: 2, kind: 'blink', outcome: -0.5, importance: 0 });
  await mem.record({ t: 3, kind: 'wave', outcome: 1, importance: 1 });
  const sum = await mem.summaries();
  // cap is 2: after the third record only the oldest weakest event (t=1) is folded
  assert.deepEqual(sum.blink, { n: 1, total: 0.5 });
});

test('semantic memory counts exposures and engagements per affordance', async () => {
  const mem = fresh();
  await mem.bumpSemantic('card:motiva', 0.6);
  const s = await mem.bumpSemantic('card:motiva', -0.2);
  assert.equal(s.exposures, 2);
  assert.equal(s.engagements, 1);
  assert.ok(s.lastSeen > 0);
});

test('macros are data: validated, versioned, and retired when they keep failing', async () => {
  const mem = fresh();
  await assert.rejects(mem.putMacro({ id: 'x', version: 1, steps: [] }), /invalid macro/);
  await assert.rejects(mem.putMacro({ id: 'x', version: 0, steps: [{ primitive: 'A' }] }), /invalid macro/);
  await mem.putMacro({ id: 'look-then-blink', version: 1, steps: [{ primitive: 'ANIM_Look_Left' }, { primitive: 'ANIM_Blink' }] });
  for (let i = 0; i < 7; i++) await mem.scoreMacro('look-then-blink', -0.5);
  let rec = await mem.scoreMacro('look-then-blink', -0.5);
  assert.equal(rec.retired, true);
  assert.equal((await mem.scoreMacro('look-then-blink', 1)), null, 'retired macros are not scored again');
});

test('a good macro is kept', async () => {
  const mem = fresh();
  await mem.putMacro({ id: 'wave', version: 1, steps: [{ primitive: 'EXPR_Happy' }] });
  let rec;
  for (let i = 0; i < 10; i++) rec = await mem.scoreMacro('wave', 0.4);
  assert.equal(rec.retired, false);
  assert.equal(rec.scores.length, 10);
});

test('migration copies the old localStorage brain once and keeps the old key', async () => {
  const mem = fresh();
  const store = new Map([['rl-bot-brain', JSON.stringify({ values: { ANIM_Blink: 0.3 }, counts: { ANIM_Blink: 4 }, visits: 2, lastVisit: 99 })]]);
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null) };
  assert.equal(await mem.migrateBrain(ls), true);
  const brain = await mem.summaries();
  assert.deepEqual(brain, {}, 'summaries untouched by migration');
  assert.equal(store.has('rl-bot-brain'), true, 'old key kept as backup');
  assert.equal(await mem.migrateBrain(ls), false, 'second run is a no-op');
});

test('migration tolerates corrupt or missing data', async () => {
  const mem = fresh();
  const bad = { getItem: () => '{not json' };
  assert.equal(await mem.migrateBrain(bad), true);
  const none = fresh();
  assert.equal(await none.migrateBrain({ getItem: () => null }), true);
});

test('reset empties every store', async () => {
  const mem = fresh();
  await mem.record({ kind: 'a', outcome: 1 });
  await mem.bumpSemantic('x', 1);
  await mem.putMacro({ id: 'm', version: 1, steps: [{ primitive: 'P' }] });
  await mem.reset();
  const s = await mem.stats();
  assert.deepEqual(s, { episodes: 0, summarised: 0, macros: 0, retiredMacros: 0 });
  assert.equal(await mem.semantic('x'), undefined);
});
