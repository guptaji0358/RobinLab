// M6 persistence, engagement gate and failure recovery. Synthetic data only.
// Run: node --test scripts/tests/bot-m6-persistence.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const P = req('../root/js/bot/primitives.js');
const Macros = req('../root/js/bot/macros.js');
const Memory = req('../root/js/bot/memory.js');

const ctx = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
const ep = (visit, t, option, score) => ({ visit, exp: {
  v: 1, id: `${visit}-${t}`, t, context: ctx,
  action: { option, clipKind: 'clip' },
  outcome: { score, parts: { engagement: score, relief: 0, novelty: score > 0 ? 1 : 0 } },
  evidence: { engaged: score > 0, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 } } });
const confirmed = (option) => ({ key: `novel_success|${option}|x`, rule: 'novel_success', option,
  context: 'x', polarity: 1, status: 'confirmed', support: 5, visits: [], contradictions: [], confidence: 1 });

function history() {
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  return { rows, lessons: [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')] };
}

// A failing store, for failure recovery.
function brokenAdapter() {
  const ok = Memory.memoryAdapter();
  return { ...ok, put: async () => { throw new Error('quota exceeded'); } };
}

test('M6 persistence: a promoted macro survives a reload and is retrieved and planned afterwards', async () => {
  const mem = Memory.create(Memory.memoryAdapter());
  const { rows, lessons } = history();
  // Session 1: propose, then 8 engaged trial runs promote it. Every change is saved.
  const book1 = Macros.createBook({ primitives: P, onChange: () => mem.putMacroBook(book1.toJSON()) });
  const id = book1.propose(rows, lessons, 1000).accepted[0];
  for (let i = 0; i < 8; i++) book1.run(id, 1, 1000 + i);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(book1.active(id), 'promoted in session 1');

  // Session 2 (reload): a new book starts empty, then reads the stored state.
  const book2 = Macros.createBook({ primitives: P });
  assert.equal(book2.active(id), null, 'a new book starts empty');
  const stored = await mem.getMacroBook();
  assert.ok(stored, 'the book was stored');
  assert.equal(book2.fromJSON(stored), true);
  assert.ok(book2.active(id), 'promoted macro is retrieved after reload');
  const plan = book2.plan(id, ['EXPR_Happy', 'EXPR_Wink']);
  assert.ok(plan && plan.steps.length > 0, 'and it is still playable (evaluated) after reload');
});

test('M6 persistence: a trial that has not promoted keeps its run count across reload', async () => {
  const mem = Memory.create(Memory.memoryAdapter());
  const { rows, lessons } = history();
  const book1 = Macros.createBook({ primitives: P });
  const id = book1.propose(rows, lessons, 1000).accepted[0];
  for (let i = 0; i < 3; i++) book1.run(id, 1, 1000 + i);
  await mem.putMacroBook(book1.toJSON());
  const book2 = Macros.createBook({ primitives: P });
  book2.fromJSON(await mem.getMacroBook());
  assert.equal(book2.active(id), null);
  const trials = book2.toJSON().trials[id];
  assert.ok(trials, 'trial still present');
  assert.equal(trials.scores.length, 3, 'runs recorded before reload are kept');
});

test('M6 persistence: a stored book with an invalid shape is refused, not loaded (negative)', () => {
  const book = Macros.createBook({ primitives: P });
  assert.equal(book.fromJSON({ nope: true }), false);
  assert.equal(book.fromJSON(null), false);
  assert.equal(book.fromJSON('garbage'), false);
});

test('M6 persistence: a failing store does not break proposal or trial runs (failure recovery)', async () => {
  const mem = Memory.create(brokenAdapter());
  const { rows, lessons } = history();
  let saves = 0;
  const book = Macros.createBook({ primitives: P, onChange: () => { saves++; mem.putMacroBook(book.toJSON()).catch(() => {}); } });
  const id = book.propose(rows, lessons, 1000).accepted[0];
  assert.ok(id, 'proposal still works');
  for (let i = 0; i < 8; i++) book.run(id, 1, 1000 + i);
  assert.ok(book.active(id), 'trial still promotes in memory');
  assert.ok(saves > 0, 'saves were attempted');
});

test('M6 persistence: an onChange that throws does not break the book', () => {
  const { rows, lessons } = history();
  const book = Macros.createBook({ primitives: P, onChange: () => { throw new Error('boom'); } });
  const r = book.propose(rows, lessons, 1000);
  assert.equal(r.accepted.length, 1);
});

test('M6 engagement: only genuine browser events count (isTrusted === true)', () => {
  assert.equal(Macros.isEngagement({ isTrusted: true }), true, 'genuine input counts');
  assert.equal(Macros.isEngagement({ isTrusted: false }), false, 'script-dispatched event does not (negative)');
  assert.equal(Macros.isEngagement(undefined), false, 'no event, e.g. RLCompanion.react, does not (negative)');
  assert.equal(Macros.isEngagement({}), false, 'an event without isTrusted does not count');
});

// ---------- M7 retrieval of the stored lesson (unit level; the live page is not covered here) ----------
const Retrieve = req('../root/js/bot/retrieve.js');
const storedSad = { key: 'option_net|EXPR_Sad|unknown/unknown/return', rule: 'option_net', option: 'EXPR_Sad',
  context: 'unknown/unknown/return', polarity: -1, status: 'hypothesis', support: 5, confidence: 0.8 };

test('M7 retrieval: the stored EXPR_Sad lesson applies to an eligible return-visit choice', () => {
  const expCtx = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
  const opts = ['EXPR_Sad', 'EXPR_Happy'];
  assert.deepEqual(Retrieve.appliedLessons([storedSad], expCtx, opts), [storedSad.key]);
  const priors = Retrieve.priorsFor([storedSad], expCtx, opts);
  assert.ok(priors.EXPR_Sad < 0, 'a negative prior on the disfavoured option');
  assert.equal(priors.EXPR_Happy, undefined, 'no prior on the other option');
});

test('M7 retrieval: a lesson does not apply to a different context or an absent option (negative)', () => {
  const firstVisit = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'first' };
  assert.deepEqual(Retrieve.appliedLessons([storedSad], firstVisit, ['EXPR_Sad']), []);
  assert.deepEqual(Retrieve.appliedLessons([storedSad], { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' }, ['EXPR_Happy']), []);
});

test('M7 retrieval: a refuted lesson is never applied (negative)', () => {
  const expCtx = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
  const refuted = { ...storedSad, status: 'refuted' };
  assert.deepEqual(Retrieve.appliedLessons([refuted], expCtx, ['EXPR_Sad']), []);
  assert.deepEqual(Retrieve.priorsFor([refuted], expCtx, ['EXPR_Sad']), {});
});
