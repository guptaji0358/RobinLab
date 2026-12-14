// M6 wiring (macros.js) and M7 reflection (reflection.js). Synthetic data only.
// Run: node --test scripts/tests/bot-m6m7-integration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const P = req('../root/js/bot/primitives.js');
const Macros = req('../root/js/bot/macros.js');
const Refl = req('../root/js/bot/reflection.js');
const R = req('../root/js/bot/reflect.js');

const ctx = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
const ep = (visit, t, option, score, repeats = 0) => ({ visit, exp: {
  v: 1, id: `${visit}-${t}`, t, context: ctx,
  action: { option, clipKind: 'clip' },
  outcome: { score, parts: { engagement: score, relief: 0, novelty: score > 0 ? 1 : 0 } },
  evidence: { engaged: score > 0, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats } } });
const confirmed = (option) => ({ key: `novel_success|${option}|x`, rule: 'novel_success', option,
  context: 'x', polarity: 1, status: 'confirmed', support: 5, visits: [], contradictions: [], confidence: 1 });

// ---------- M6 macros ----------
test('M6: a proposal from confirmed lessons is accepted; an active id is not re-trialled', () => {
  const book = Macros.createBook({ primitives: P });
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const lessons = [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')];
  const r1 = book.propose(rows, lessons, 1000);
  assert.equal(r1.accepted.length, 1);
  const id = r1.accepted[0];
  // Not active yet: it is a trial. Run 8 good trials to promote it.
  for (let i = 0; i < 8; i++) book.run(id, 0.5, 1000 + i);
  assert.ok(book.active(id));
  const r2 = book.propose(rows, lessons, 2000);
  assert.deepEqual(r2.skippedActive, [id]);
  assert.equal(r2.accepted.length, 0);
});

test('M6: no confirmed lessons means no proposals and the brain is unchanged', () => {
  const book = Macros.createBook({ primitives: P });
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const r = book.propose(rows, [], 1);
  assert.equal(r.candidates, 0);
  assert.equal(r.accepted.length, 0);
});

test('M6: invalid text from a proposer is rejected by the sandbox (negative)', () => {
  const book = Macros.createBook({ primitives: P });
  // Reuse the sandbox directly through propose's error path: an unknown primitive.
  const S = req('../root/js/bot/sandbox.js');
  const sb = S.create({ primitives: P });
  assert.equal(sb.propose(JSON.stringify({ id: 'bad', version: 1, steps: [{ primitive: 'EVAL_CODE' }] }), 0).ok, false);
  assert.equal(sb.propose('not json', 0).ok, false);
  assert.equal(book.active('bad'), null);
});

test('M6 plan: skips steps whose clip the viewer lacks, returns null when nothing is playable', () => {
  const book = Macros.createBook({ primitives: P });
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const id = book.propose(rows, [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')], 1).accepted[0];
  for (let i = 0; i < 8; i++) book.run(id, 0.5, i);
  const full = book.plan(id, ['EXPR_Happy', 'EXPR_Wink']);
  assert.equal(full.steps.length, 2);
  const partial = book.plan(id, ['EXPR_Happy']);
  assert.deepEqual(partial.skipped, ['EXPR_Wink']);
  assert.equal(book.plan(id, []), null);
  assert.equal(book.plan('unknown-id', ['EXPR_Happy']), null);
});

test('M6: a rejected trial never becomes active; rollback with no prior is refused', () => {
  const book = Macros.createBook({ primitives: P });
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const id = book.propose(rows, [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')], 1).accepted[0];
  for (let i = 0; i < 8; i++) book.run(id, -0.5, i);
  assert.equal(book.active(id), null);
  assert.equal(book.rollback(id).ok, false);
});

test('M6: preempted is true only for a strictly higher priority (failure recovery: stop on reaction)', () => {
  const book = Macros.createBook({ primitives: P });
  assert.equal(book.preempted(1, 2), true);
  assert.equal(book.preempted(3, 3), false);
  assert.equal(book.preempted(2, 1), false);
});

// ---------- M7 reflection ----------
const rowsFor = (n, option, score) => {
  const out = [];
  for (let v = 1; v <= n; v++) out.push(ep(v, 1, option, score, 3));
  return out;
};

test('M7: a candidate with five distinct visits is stored as a hypothesis', () => {
  const rows = rowsFor(5, 'wave', -0.5);
  const r = Refl.review(rows, []);
  assert.ok(r.store.length >= 1);
  assert.ok(r.store.every((d) => d.action === 'store'));
});

test('M7: fewer than five visits never produces a stored lesson (negative)', () => {
  const r = Refl.review(rowsFor(4, 'wave', -0.5), []);
  assert.equal(r.store.length, 0);
});

test('M7: an already-stored key is a duplicate, not stored again', () => {
  const rows = rowsFor(5, 'wave', -0.5);
  const first = Refl.review(rows, []).store[0];
  const stored = [Object.assign({}, first, { status: 'hypothesis' })];
  const r = Refl.review(rows, stored);
  assert.ok(!r.store.some((d) => d.key === first.key), 'stored key must not be stored again');
  assert.ok(r.decisions.some((d) => d.key === first.key && d.action === 'duplicate'));
});

test('M7: a refuted lesson is not re-stored', () => {
  const rows = rowsFor(5, 'wave', -0.5);
  const first = Refl.review(rows, []).store[0];
  const stored = [Object.assign({}, first, { status: 'refuted' })];
  const r = Refl.review(rows, stored);
  assert.ok(r.decisions.some((d) => d.action === 'refuted_before'));
});

test('M7: an opposite-polarity stored lesson makes the new one contested, not stored', () => {
  const rows = rowsFor(5, 'wave', -0.5);
  const opposite = { key: 'option_net|wave|unknown/unknown/return', rule: 'option_net', option: 'wave',
    context: 'unknown/unknown/return', polarity: 1, status: 'hypothesis' };
  // Net lesson from these rows has polarity -1 (negative outcomes), opposing the stored +1.
  const r = Refl.review(rows, [opposite]);
  // Signed (polarity -1) candidates for this option/context must not be stored. A polarity-0
  // label (relief) is not a signed claim and may still be stored.
  assert.ok(!r.store.some((d) => d.polarity === -1));
  assert.ok(r.decisions.some((d) => d.action === 'contested'));
});

test('M7 external proposals: claimed support is ignored, support is recounted from rows (negative)', () => {
  const rows = rowsFor(2, 'wave', -0.5);
  const claim = { rule: 'option_net', option: 'wave', context: 'unknown/unknown/return', polarity: -1, support: 500 };
  const r = Refl.reviewProposals([claim], rows, []);
  assert.equal(r.store.length, 0);
  assert.equal(r.decisions[0].action, 'unsupported');
  assert.equal(r.decisions[0].support, 2);
});

test('M7 external proposals: malformed input is invalid, never stored (negative)', () => {
  const r = Refl.reviewProposals([null, 'x', { rule: 'eval', option: 'wave', context: 'bad', polarity: 9 }], rowsFor(5, 'wave', -0.5), []);
  assert.equal(r.store.length, 0);
  assert.ok(r.decisions.every((d) => d.action === 'invalid'));
});

test('M7 evaluate: no lesson is confirmed with fewer than 30 samples per arm', () => {
  const lessons = [{ key: 'k', rule: 'option_net', option: 'wave', context: 'c', polarity: 1, status: 'hypothesis' }];
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push({ visit: i, arm: 'treatment', lessons: ['k'], outcome: 1 }, { visit: i + 100, arm: 'control', lessons: ['k'], outcome: 0 });
  const out = Refl.evaluate(rows, lessons);
  assert.equal(out[0].status, 'hypothesis');
});

test('M7: deterministic, and review does not mutate its inputs', () => {
  const rows = rowsFor(6, 'wave', -0.5);
  const stored = [];
  const before = JSON.stringify({ rows, stored });
  const a = JSON.stringify(Refl.review(rows, stored));
  const b = JSON.stringify(Refl.review(rows, stored));
  assert.equal(a, b);
  assert.equal(JSON.stringify({ rows, stored }), before);
  assert.equal(R.MIN_VISITS, 5);
});

// ---------- M6 executor (createRunner) ----------
function activeBook(id = 'happy-then-wink') {
  const book = Macros.createBook({ primitives: P });
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const got = book.propose(rows, [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')], 1).accepted[0];
  for (let i = 0; i < 8; i++) book.run(got, 0.5, i);
  return { book, id: got };
}
function fakeTimers() {
  const q = [];
  return {
    schedule: (fn, ms) => { const h = { fn, ms, dead: false }; q.push(h); return h; },
    cancel: (h) => { h.dead = true; },
    fire: () => { const h = q.shift(); if (h && !h.dead) h.fn(); return !!h; },
    pending: () => q.filter((h) => !h.dead).length,
  };
}

test('M6 runner: plays each step in order, then records a completed run', () => {
  const { book, id } = activeBook();
  const t = fakeTimers();
  const played = [];
  let done = null;
  const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel,
    play: (n, p, h) => { played.push([n, p, h]); return true; },
    onDone: (r) => { done = r; } });
  assert.equal(runner.start(id, ['EXPR_Happy', 'EXPR_Wink']), true);
  t.fire();
  t.fire();
  t.fire();
  assert.equal(done.reason, 'completed');
  assert.deepEqual(played.map((x) => x[0]), ['EXPR_Happy', 'EXPR_Wink']);
  assert.equal(played[0][1], 3);          // expression priority
  assert.equal(runner.running(), false);
});

test('M6 runner: a visitor interrupt stops the macro and counts as a negative run', () => {
  const { book, id } = activeBook();
  const t = fakeTimers();
  let touched = false;
  let done = null;
  const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel,
    play: () => true, interrupted: () => touched, onDone: (r) => { done = r; } });
  runner.start(id, ['EXPR_Happy', 'EXPR_Wink']);
  touched = true;
  t.fire();
  assert.equal(done.reason, 'interrupted');
  assert.equal(done.stepsRun, 1);
  assert.equal(book.log().filter((e) => e.kind === 'run' && e.status).length >= 1, true);
});

test('M6 runner: a blocked clip ends the run without recording a trial run', () => {
  const { book, id } = activeBook();
  const t = fakeTimers();
  let done = null;
  const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel,
    play: () => false, onDone: (r) => { done = r; } });
  assert.equal(runner.start(id, ['EXPR_Happy', 'EXPR_Wink']), true);
  assert.equal(done.reason, 'blocked');
  assert.equal(book.log().filter((e) => e.kind === 'run').length, 8);   // only the 8 setup runs
});

test('M6 runner: refuses inactive macros and a second start while running (negative)', () => {
  const book = Macros.createBook({ primitives: P });
  const t = fakeTimers();
  const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel, play: () => true });
  assert.equal(runner.start('no-such-macro', ['EXPR_Happy']), false);
  const { book: b2, id } = activeBook();
  const r2 = Macros.createRunner({ book: b2, schedule: t.schedule, cancel: t.cancel, play: () => true });
  assert.equal(r2.start(id, ['EXPR_Happy', 'EXPR_Wink']), true);
  assert.equal(r2.start(id, ['EXPR_Happy', 'EXPR_Wink']), false);
});

test('M6 runner: cancel stops the pending timer and records the cancel', () => {
  const { book, id } = activeBook();
  const t = fakeTimers();
  let done = null;
  const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel,
    play: () => true, onDone: (r) => { done = r; } });
  runner.start(id, ['EXPR_Happy', 'EXPR_Wink']);
  runner.cancel();
  assert.equal(done.reason, 'cancelled');
  assert.equal(t.pending(), 0);
});

test('M6 signal: engagement scores drive trial promotion; no-engagement scores reject', () => {
  const rows = [];
  for (let v = 1; v <= 5; v++) rows.push(ep(v, 1, 'EXPR_Happy', 0.5), ep(v, 2, 'EXPR_Wink', 0.5));
  const lessons = [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')];
  const run8 = (score) => {
    const book = Macros.createBook({ primitives: P });
    const id = book.propose(rows, lessons, Date.now()).accepted[0];
    const t = fakeTimers();
    let n = 0;
    const runner = Macros.createRunner({ book, schedule: t.schedule, cancel: t.cancel,
      play: () => true, score: () => score });
    for (let i = 0; i < 8; i++) { runner.start(id, ['EXPR_Happy', 'EXPR_Wink'], { trial: true }); t.fire(); t.fire(); t.fire(); n++; }
    return { book, id, n };
  };
  const good = run8(1);
  assert.ok(good.book.active(good.id), 'engaged runs promote');
  const bad = run8(-0.2);
  assert.equal(bad.book.active(bad.id), null, 'non-engaged runs do not promote');
});
