// Bot M3: lessons from distinct visits only, status, contradictions, storage and the v2 upgrade.
// Run: node --test scripts/tests/bot-lessons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeIndexedDB } from './helpers/bot-brain-harness.mjs';

const req = createRequire(import.meta.url);
const E = req('../root/js/bot/experience.js');
const M = req('../root/js/bot/memory.js');
const R = req('../root/js/bot/reflect.js');

// A fatigue case: option 'blink' repeated, not engaged, fires repeat_fatigue.
function fatigueExp(over = {}) {
  return E.build({
    id: 'e1-1-x', t: 1,
    context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' },
    action: { option: 'blink', clipKind: 'clip' },
    outcome: { score: -0.3, parts: { engagement: -0.3, relief: 0, novelty: 0 } },
    evidence: { engaged: false, urgencyBefore: 0.4, urgencyAfter: 0.4, repeats: 3 },
    ...over,
  });
}
// A success case: engaged with novelty, fires novel_success.
function successExp() {
  return E.build({
    id: 'e2-1-y', t: 2,
    context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' },
    action: { option: 'blink', clipKind: 'clip' },
    outcome: { score: 0.6, parts: { engagement: 1, relief: 0.2, novelty: 0.5 } },
    evidence: { engaged: true, urgencyBefore: 0.7, urgencyAfter: 0.4, repeats: 0 },
  });
}
const row = (exp, visit) => ({ kind: 'activity', subject: 'blink', outcome: exp.outcome.score, t: exp.t, exp, visit });

// ---- labels (M2 rules) ----------------------------------------------------

test('each label fires on its own input and not on the others', () => {
  assert.deepEqual(R.label(fatigueExp()).map((l) => l.rule), ['repeat_fatigue']);
  assert.deepEqual(R.label(successExp()).map((l) => l.rule), ['novel_success']);
  const relief = E.build({
    id: 'e3-1-z', t: 3,
    context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'first' },
    action: { option: 'stay', clipKind: 'idle' },
    outcome: { score: 0, parts: { engagement: 0, relief: 0, novelty: 0 } },
    evidence: { engaged: false, urgencyBefore: 0.8, urgencyAfter: 0.5, repeats: 0 },
  });
  assert.deepEqual(R.label(relief).map((l) => l.rule), ['relief_without_engagement']);
  R.label(relief).forEach((l) => assert.equal(l.confidence, 'assumption'));
});

// ---- creation threshold ---------------------------------------------------

test('a single episode never creates a lesson', () => {
  assert.deepEqual(R.extract([row(fatigueExp(), 1)], []), []);
});

test('many events inside one visit still make no lesson', () => {
  const rows = Array.from({ length: 50 }, (_, i) => row(fatigueExp({ t: i }), 7));
  assert.deepEqual(R.extract(rows, []), []);
});

test('five distinct visits create a hypothesis', () => {
  const rows = [1, 2, 3, 4, 5].map((v) => row(fatigueExp({ t: v }), v));
  const out = R.extract(rows, []);
  // M7: an option-level net lesson (option_net) is created alongside the rule lesson.
  const fatigue = out.filter((l) => l.rule === 'repeat_fatigue');
  assert.equal(fatigue.length, 1);
  assert.equal(fatigue[0].status, 'hypothesis');
  const net = out.filter((l) => l.rule === 'option_net');
  assert.equal(net.length, 1);
  assert.equal(net[0].polarity, -1);
  assert.equal(out[0].support, 5);
  assert.equal(out[0].confidence, 1);
});

test('four distinct visits do not create a lesson', () => {
  const rows = [1, 2, 3, 4].map((v) => row(fatigueExp({ t: v }), v));
  assert.deepEqual(R.extract(rows, []), []);
});

test('property: 500 random sequences in at most 4 visits create no lessons', () => {
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let s = 0; s < 500; s++) {
    const rows = [];
    const n = 1 + Math.floor(rnd() * 40);
    for (let i = 0; i < n; i++) {
      const visit = 1 + Math.floor(rnd() * 4);
      const exp = rnd() < 0.5 ? fatigueExp({ t: i }) : successExp();
      rows.push(row(exp, visit));
    }
    assert.deepEqual(R.extract(rows, []), [], `sequence ${s} created a lesson`);
  }
});

// ---- contradictions -------------------------------------------------------

test('a contradicting visit is stored and lowers confidence', () => {
  const support = [1, 2, 3, 4, 5].map((v) => row(fatigueExp({ t: v }), v));
  // Same option and context, but this time it engaged positively in visit 6.
  const contra = row(successExp(), 6);
  const out = R.extract([...support, contra], []);
  const fatigue = out.find((l) => l.rule === 'repeat_fatigue');
  assert.ok(fatigue, 'lesson exists');
  assert.deepEqual(fatigue.contradictions, [6]);
  assert.equal(fatigue.confidence, Math.round((5 / 6) * 100) / 100);
  assert.equal(fatigue.status, 'hypothesis', 'contradiction does not delete or confirm');
});

// ---- merging with stored lessons -----------------------------------------

test('re-running extract on stored lessons does not double count visits', () => {
  const rows = [1, 2, 3, 4, 5].map((v) => row(fatigueExp({ t: v }), v));
  const first = R.extract(rows, []);
  const again = R.extract(rows, first);
  assert.equal(again[0].support, 5);
  assert.deepEqual(again[0].visits, [1, 2, 3, 4, 5]);
});

test('a stored lesson keeps its visits after its episodes leave the window', () => {
  const rows = [1, 2, 3, 4, 5].map((v) => row(fatigueExp({ t: v }), v));
  const stored = R.extract(rows, []);
  const later = R.extract([row(fatigueExp({ t: 9 }), 6)], stored);
  assert.equal(later[0].support, 6);
});

test('rows without a visit number or with a bad exp are ignored', () => {
  const noVisit = { exp: fatigueExp(), outcome: -0.3, t: 1 };
  const badExp = { exp: { v: 1, nonsense: true }, visit: 2 };
  const rows = [noVisit, badExp, row(fatigueExp(), 1), row(fatigueExp(), 2)];
  assert.deepEqual(R.extract(rows, []), []);
});

// ---- storage --------------------------------------------------------------

test('updateLessons writes lessons and they read back', async () => {
  const mem = M.create(M.memoryAdapter());
  for (let v = 1; v <= 5; v++) await mem.record({ kind: 'activity', subject: 'blink', outcome: -0.3, t: v, exp: fatigueExp({ t: v }), visit: v });
  const written = await mem.updateLessons(R.extract);
  assert.equal(written.filter((l) => l.rule === 'repeat_fatigue').length, 1);
  const back = await mem.lessons();
  assert.equal(back.length, written.length);
  assert.ok(back.every((l) => l.status === 'hypothesis'));
});

test('updateLessons does not lose visits when two reflections run together', async () => {
  const mem = M.create(M.memoryAdapter());
  for (let v = 1; v <= 5; v++) await mem.record({ kind: 'activity', subject: 'blink', outcome: -0.3, t: v, exp: fatigueExp({ t: v }), visit: v });
  await Promise.all([mem.updateLessons(R.extract), mem.updateLessons(R.extract)]);
  const [lesson] = await mem.lessons();
  assert.equal(lesson.support, 5);
});

test('the v2 upgrade keeps episodes that were stored before the lessons store existed', async () => {
  // A v1 database: episodes and meta, no lessons store.
  const idb = fakeIndexedDB({
    'rl-bot': {
      episodes: { 0: { t: 1, kind: 'activity', subject: 'old', outcome: 0.2, importance: 0.2 } },
      semantic: {}, procedural: {}, meta: {},
    },
  });
  const mem = M.create(M.idbAdapter(idb));
  await new Promise((r) => setTimeout(r, 10));
  const eps = await mem.recentEpisodes(10);
  assert.equal(eps.length, 1);
  assert.equal(eps[0].subject, 'old');
  await mem.updateLessons(R.extract);   // must not throw on the new store
  assert.deepEqual(await mem.lessons(), []);
});

// ---- through the real brain ------------------------------------------------

test('brain: repeated fatigue over six visits makes a hypothesis, scoped to its visit band', async () => {
  const { loadBrain } = await import('./helpers/bot-brain-harness.mjs');
  const env = await loadBrain({ seed: 3, familiarity: false });
  const GAP = 60 * 60 * 1000;   // longer than the 30 min visit gap
  for (let v = 0; v < 6; v++) {
    env.clock.now += GAP;
    env.RLBrain.recordVisit();
    for (let i = 0; i < 4; i++) {     // only 'blink' on offer, never engaged
      env.clock.now += 5000;
      env.RLBrain.choose(['blink']);
      env.RLBrain.observe(-0.2, env.RLBrain.lastId());
      await env.flush();
    }
  }
  await env.flush();
  const mem = M.create(M.idbAdapter(env.window.indexedDB));
  const lessons = (await mem.lessons()).filter((l) => l.rule === 'repeat_fatigue' && l.option === 'blink');
  // Visit 1 is context '.../first' and visits 2-6 are '.../return'. Only the return context reaches 5.
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].context.endsWith('/return'), true);
  assert.equal(lessons[0].support, 5);
  assert.equal(lessons[0].status, 'hypothesis');
});
