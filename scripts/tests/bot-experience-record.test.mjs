// Bot M1: experience record shape, validation, old-row reads, the 300 cap, persistence, and a
// 200-activity headless run. Run: node --test scripts/tests/bot-experience-record.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loadBrain, fakeIndexedDB } from './helpers/bot-brain-harness.mjs';

const req = createRequire(import.meta.url);
const E = req('../root/js/bot/experience.js');
const M = req('../root/js/bot/memory.js');

function input(over = {}) {
  return {
    id: 'e1-1-abc',
    t: 1_700_000_000_000,
    context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'first' },
    action: { option: 'blink', clipKind: 'clip' },
    outcome: { score: 0.5, parts: { engagement: 1, relief: 0.2, novelty: 0.4 } },
    evidence: { engaged: true, urgencyBefore: 0.7, urgencyAfter: 0.5, repeats: 0 },
    ...over,
  };
}
const valid = () => E.build(input());

// ---- shape ----------------------------------------------------------------

test('build returns the v1 shape with exactly the documented keys', () => {
  const rec = valid();
  assert.deepEqual(Object.keys(rec).sort(), ['action', 'context', 'evidence', 'id', 'outcome', 't', 'v']);
  assert.equal(rec.v, 1);
  assert.deepEqual(Object.keys(rec.context).sort(), ['idleBand', 'scrollBand', 'visitBand']);
  assert.deepEqual(Object.keys(rec.action).sort(), ['clipKind', 'option']);
  assert.deepEqual(Object.keys(rec.outcome.parts).sort(), ['engagement', 'novelty', 'relief']);
  assert.deepEqual(Object.keys(rec.evidence).sort(), ['engaged', 'repeats', 'urgencyAfter', 'urgencyBefore']);
  assert.deepEqual(E.validate(rec), { ok: true, errors: [] });
});

test('build does not clamp: an out-of-range input is an error, not a silent fix', () => {
  assert.throws(() => E.build(input({ outcome: { score: 1.5, parts: { engagement: 1, relief: 0, novelty: 0 } } })), /score/);
});

// ---- validation -------------------------------------------------------------

test('validate rejects NaN and infinite numbers', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const rec = valid();
    rec.outcome.score = bad;
    assert.equal(E.validate(rec).ok, false, `score ${bad}`);
    const rec2 = valid();
    rec2.evidence.urgencyBefore = bad;
    assert.equal(E.validate(rec2).ok, false, `urgencyBefore ${bad}`);
  }
});

test('validate rejects out-of-range values', () => {
  const cases = [
    (r) => { r.outcome.score = 1.01; },
    (r) => { r.outcome.score = -1.01; },
    (r) => { r.outcome.parts.relief = 2; },
    (r) => { r.evidence.urgencyAfter = 1.2; },
    (r) => { r.evidence.urgencyBefore = -0.1; },
    (r) => { r.evidence.repeats = -1; },
    (r) => { r.evidence.repeats = 1.5; },
    (r) => { r.t = -5; },
    (r) => { r.t = 1.5; },
  ];
  cases.forEach((mutate, i) => {
    const rec = valid();
    mutate(rec);
    assert.equal(E.validate(rec).ok, false, `case ${i}`);
  });
});

test('validate rejects unknown keys at every level and missing keys', () => {
  const top = valid(); top.extra = 1;
  assert.match(E.validate(top).errors.join(), /record\.extra/);
  const ctx = valid(); ctx.context.mood = 'calm';
  assert.match(E.validate(ctx).errors.join(), /context\.mood/);
  const parts = valid(); parts.outcome.parts.bonus = 0;
  assert.match(E.validate(parts).errors.join(), /outcome\.parts\.bonus/);
  const missing = valid(); delete missing.evidence.engaged;
  assert.match(E.validate(missing).errors.join(), /evidence\.engaged is missing/);
});

test('validate rejects unknown enumerations and wrong types', () => {
  const band = valid(); band.context.scrollBand = 'middle';
  assert.equal(E.validate(band).ok, false);
  const kind = valid(); kind.action.clipKind = 'song';
  assert.equal(E.validate(kind).ok, false);
  const eng = valid(); eng.evidence.engaged = 1;
  assert.equal(E.validate(eng).ok, false, 'engaged must be a boolean');
  const id = valid(); id.id = '';
  assert.equal(E.validate(id).ok, false);
  const ver = valid(); ver.v = 2;
  assert.equal(E.validate(ver).ok, false);
  assert.equal(E.validate(null).ok, false);
});

test('build throws on invalid input, so a bad record never reaches memory', () => {
  assert.throws(() => E.build(input({ action: { option: '', clipKind: 'clip' } })), /option/);
  assert.throws(() => E.build(input({ evidence: { engaged: true, urgencyBefore: NaN, urgencyAfter: 0, repeats: 0 } })), /urgencyBefore/);
});

// ---- old rows ---------------------------------------------------------------

test('an old episode row (written before M1) reads back as a legacy view, not an error', () => {
  const oldRow = { t: 1_600_000_000_000, kind: 'activity', subject: 'wave', outcome: -0.2, importance: 0.2 };
  const view = E.readRow(oldRow);
  assert.equal(view.v, 0);
  assert.equal(view.legacy, true);
  assert.equal(view.kind, 'activity');
  assert.equal(view.subject, 'wave');
  assert.equal(view.outcome, -0.2);
});

test('a row with a valid experience record reads back as that record', () => {
  const rec = valid();
  assert.deepEqual(E.readRow({ t: rec.t, kind: 'activity', subject: 'blink', outcome: 0.5, importance: 0.5, exp: rec }), rec);
});

test('a row with a corrupt experience record falls back to the legacy view', () => {
  const view = E.readRow({ kind: 'activity', subject: 'x', outcome: 0, importance: 0, exp: { v: 1 } });
  assert.equal(view.legacy, true);
});

// ---- cap and persistence ----------------------------------------------------

test('episodes with records stay capped at 300', async () => {
  const mem = M.create(M.memoryAdapter());
  for (let i = 0; i < 305; i++) {
    const rec = E.build(input({ id: 'e' + i, t: 1_700_000_000_000 + i }));
    await mem.record({ kind: 'activity', subject: 'blink', outcome: 0.5, t: rec.t, exp: rec });
  }
  const s = await mem.stats();
  assert.equal(M.EPISODE_CAP, 300);
  assert.equal(s.episodes, 300);
  assert.equal(s.summarised, 5);
  const newest = (await mem.recentEpisodes(1))[0];
  assert.equal(E.validate(newest.exp).ok, true);
});

test('experience records survive a reload over the same IndexedDB', async () => {
  const idb = fakeIndexedDB();
  const first = M.create(M.idbAdapter(idb));
  const rec = valid();
  await first.record({ kind: 'activity', subject: 'blink', outcome: 0.5, t: rec.t, exp: rec });
  // "Reload": a new memory over the same database, as a new page would open it.
  const after = M.create(M.idbAdapter(idb));
  const [row] = await after.recentEpisodes(5);
  assert.equal(row.subject, 'blink');
  assert.deepEqual(E.readRow(row), rec);
});

// ---- headless run through the real brain -----------------------------------

test('200 simulated activities: every observed outcome writes one valid record', async () => {
  const env = await loadBrain({ seed: 7, familiarity: false });
  const options = ['blink', 'wave', 'stay', 'look'];
  let observed = 0;
  for (let i = 0; i < 200; i++) {
    env.clock.now += 5000;
    env.RLBrain.choose(options);
    const outcome = i % 3 === 0 ? 1 : -0.2;   // engaged, and not engaged
    if (env.RLBrain.observe(outcome, env.RLBrain.lastId())) observed++;
    await env.flush();
  }
  assert.equal(observed, 200);
  const rows = Array.from(env.window.indexedDB._dbs['rl-bot'].episodes.values());
  assert.equal(rows.length, 200);
  const outcomes = new Set();
  for (const row of rows) {
    assert.equal(E.validate(row.exp).ok, true, JSON.stringify(E.validate(row.exp).errors));
    outcomes.add(row.exp.evidence.engaged);
  }
  assert.deepEqual([...outcomes].sort(), [false, true], 'both engaged and unengaged outcomes are covered');
});

test('dev snapshot is absent without ?botdebug=1', async () => {
  const env = await loadBrain({ seed: 7, familiarity: false });
  assert.equal(env.window.RLBotDebug, undefined);
});

test('dev snapshot with ?botdebug=1 reports counts and the last 20 records', async () => {
  const env = await loadBrain({ seed: 7, familiarity: false, search: '?botdebug=1' });
  for (let i = 0; i < 30; i++) {
    env.clock.now += 5000;
    env.RLBrain.choose(['blink', 'wave']);
    env.RLBrain.observe(i % 2 ? -0.2 : 1, env.RLBrain.lastId());
    await env.flush();
  }
  const snap = await env.window.RLBotDebug.snapshot();
  assert.equal(snap.counts.episodes, 30);
  assert.equal(snap.recent.length, 20);
  assert.equal(snap.written, 30);
  assert.equal(snap.rejected, 0);
  assert.ok(snap.recent.every((r) => r.v === 1 && E.validate(r).ok));
});
