// Bot step 6: candidate sandbox. Run: node --test scripts/tests/bot-sandbox.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const P = req('../root/js/bot/primitives.js');
const S = req('../root/js/bot/sandbox.js');

const good = (over = {}) => JSON.stringify({ id: 'wave-wink', version: 1,
  steps: [{ primitive: 'EXPR_Happy' }, { primitive: 'WAIT' }, { primitive: 'EXPR_Wink' }], ...over });
const sb = () => S.create({ primitives: P });

test('valid JSON candidates open a trial', () => {
  const s = sb();
  assert.deepEqual(s.propose(good(), 0), { ok: true, id: 'wave-wink' });
});

test('code and non-data input are rejected before any parsing side effects', () => {
  const s = sb();
  assert.equal(s.propose('alert(1)', 0).ok, false);
  assert.equal(s.propose('[1,2]', 0).ok, false, 'arrays are not candidates');
  assert.equal(s.propose('', 0).ok, false);
  assert.equal(s.propose('x'.repeat(5000), 0).ok, false, 'size cap');
  assert.equal(s.propose(42, 0).ok, false, 'non-string');
});

test('shape is checked: id, version, steps and known primitives', () => {
  const s = sb();
  assert.match(s.propose(good({ id: 'Bad Id!' }), 0).error, /bad id/);
  assert.match(s.propose(good({ version: 0 }), 0).error, /version/);
  assert.match(s.propose(good({ version: 1.5 }), 0).error, /version/);
  assert.match(s.propose(good({ steps: [] }), 0).error, /steps/);
  assert.match(s.propose(good({ steps: Array(7).fill({ primitive: 'WAIT' }) }), 0).error, /steps/);
  assert.match(s.propose(good({ steps: [{ primitive: 'SPIN_360' }] }), 0).error, /unknown primitive/);
});

test('trial promotes a macro that scores well and keeps the previous version', () => {
  const s = sb();
  s.propose(good(), 0);
  let r;
  for (let i = 0; i < S.TRIAL_RUNS; i++) r = s.recordRun('wave-wink', 0.5, i);
  assert.equal(r.status, 'promoted');
  assert.equal(s.active('wave-wink').version, 1);
  s.propose(good({ version: 2 }), 0);
  for (let i = 0; i < S.TRIAL_RUNS; i++) s.recordRun('wave-wink', 0.4, i);
  assert.equal(s.active('wave-wink').version, 2);
  assert.deepEqual(s.rollback('wave-wink'), { ok: true, version: 1 });
  assert.equal(s.active('wave-wink').version, 1);
});

test('a macro that scores poorly is rejected and never becomes active', () => {
  const s = sb();
  s.propose(good(), 0);
  let r;
  for (let i = 0; i < S.TRIAL_RUNS; i++) r = s.recordRun('wave-wink', -0.6, i);
  assert.equal(r.status, 'rejected');
  assert.equal(s.active('wave-wink'), null);
});

test('rollback needs a previous version', () => {
  const s = sb();
  assert.equal(s.rollback('nothing').ok, false);
});

test('trial count is capped and duplicate trials are refused', () => {
  const s = sb();
  assert.equal(s.propose(good({ id: 'a1' }), 0).ok, true);
  assert.equal(s.propose(good({ id: 'a1' }), 0).ok, false, 'duplicate');
  s.propose(good({ id: 'a2' }), 0);
  s.propose(good({ id: 'a3' }), 0);
  const r = s.propose(good({ id: 'a4' }), 0);
  assert.equal(r.ok, false);
  assert.match(r.error, /too many trials/);
});

test('a stale trial expires instead of being scored', () => {
  const s = sb();
  s.propose(good(), 1000);
  const r = s.recordRun('wave-wink', 1, 1000 + 25 * 60 * 60 * 1000);
  assert.equal(r.status, 'expired');
  assert.equal(s.recordRun('wave-wink', 1, 1).status, 'none');
});

test('state survives a JSON round trip', () => {
  const s = sb();
  s.propose(good(), 0);
  for (let i = 0; i < S.TRIAL_RUNS; i++) s.recordRun('wave-wink', 0.9, i);
  const saved = JSON.parse(JSON.stringify(s.toJSON()));
  const t = sb();
  assert.equal(t.fromJSON(saved), true);
  assert.equal(t.active('wave-wink').version, 1);
  assert.equal(t.fromJSON(null), false);
});
