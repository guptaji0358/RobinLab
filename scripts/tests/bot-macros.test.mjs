// Bot M6: skill extraction into macros. Proposals come only from confirmed lessons and
// repeated successful pairs; the sandbox gates every proposal and the trial promotes it.
// Run: node --test scripts/tests/bot-macros.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const P = req('../root/js/bot/primitives.js');
const S = req('../root/js/bot/sandbox.js');
const R = req('../root/js/bot/reflect.js');

const ctx = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
const ep = (visit, t, option, score) => ({ visit, exp: {
  v: 1, id: `${visit}-${t}`, t, context: ctx,
  action: { option, clipKind: 'clip' },
  outcome: { score, parts: { engagement: score, relief: 0, novelty: 0 } },
  evidence: { engaged: score > 0, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 } } });

const confirmed = (option) => ({ key: `novel_success|${option}|x`, rule: 'novel_success', option,
  context: 'x', polarity: 1, status: 'confirmed', support: 5, visits: [], contradictions: [], confidence: 1 });

// N visits, each doing EXPR_Happy then EXPR_Wink, both successful.
function pairRows(n, a = 'EXPR_Happy', b = 'EXPR_Wink', score = 0.5) {
  const rows = [];
  for (let v = 1; v <= n; v++) rows.push(ep(v, 1, a, score), ep(v, 2, b, score));
  return rows;
}

const LESSONS = [confirmed('EXPR_Happy'), confirmed('EXPR_Wink')];
const propose = (rows, lessons = LESSONS, minVisits) =>
  R.proposeMacros(rows, lessons, { primitives: P, minVisits }).map((t) => JSON.parse(t));

test('a pair seen in MIN_VISITS distinct visits becomes one candidate', () => {
  const out = propose(pairRows(R.MIN_VISITS));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].steps, [{ primitive: 'EXPR_Happy' }, { primitive: 'EXPR_Wink' }]);
  assert.equal(out[0].version, 1);
  assert.match(out[0].id, /^[a-z0-9][a-z0-9-]{0,39}$/);
});

test('fewer than MIN_VISITS distinct visits proposes nothing', () => {
  assert.deepEqual(propose(pairRows(R.MIN_VISITS - 1)), []);
});

test('repeats inside one visit count once', () => {
  const rows = [];
  for (let i = 0; i < 20; i++) rows.push(ep(1, 2 * i, 'EXPR_Happy', 0.5), ep(1, 2 * i + 1, 'EXPR_Wink', 0.5));
  assert.deepEqual(propose(rows), []);
});

test('only confirmed lessons produce macros (hypothesis is not enough)', () => {
  const hyp = [{ ...confirmed('EXPR_Happy'), status: 'hypothesis' }, confirmed('EXPR_Wink')];
  assert.deepEqual(propose(pairRows(10), hyp), []);
  assert.deepEqual(propose(pairRows(10), []), []);
});

test('unsuccessful episodes do not form a macro', () => {
  assert.deepEqual(propose(pairRows(10, 'EXPR_Happy', 'EXPR_Wink', -0.3)), []);
});

test('whitelist: a sequence with an unknown primitive is never proposed', () => {
  const lessons = [confirmed('SPIN_360'), confirmed('EXPR_Wink')];
  assert.deepEqual(propose(pairRows(10, 'SPIN_360', 'EXPR_Wink'), lessons), []);
});

test('every proposal passes the sandbox; a hand-made unknown primitive does not', () => {
  const sb = S.create({ primitives: P });
  const texts = R.proposeMacros(pairRows(10), LESSONS, { primitives: P });
  assert.ok(texts.length > 0);
  texts.forEach((t) => assert.equal(sb.propose(t, 0).ok, true));
  const bad = JSON.stringify({ id: 'evil', version: 1, steps: [{ primitive: 'EVAL_CODE' }] });
  assert.match(sb.propose(bad, 0).error, /unknown primitive/);
});

test('proposals are deterministic and do not mutate their inputs', () => {
  const rows = pairRows(8);
  const snap = JSON.stringify(rows);
  const a = R.proposeMacros(rows, LESSONS, { primitives: P });
  const b = R.proposeMacros(rows, LESSONS, { primitives: P });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(rows), snap);
});

test('a good macro is promoted only after the full trial; rollback restores the prior version', () => {
  const sb = S.create({ primitives: P });
  const id = JSON.parse(R.proposeMacros(pairRows(10), LESSONS, { primitives: P })[0]).id;
  sb.propose(JSON.stringify({ id, version: 1, steps: [{ primitive: 'EXPR_Happy' }, { primitive: 'EXPR_Wink' }] }), 0);
  for (let i = 0; i < S.TRIAL_RUNS - 1; i++) sb.recordRun(id, 0.5, i);
  assert.equal(sb.active(id), null, 'not active before the trial ends');
  assert.equal(sb.recordRun(id, 0.5, S.TRIAL_RUNS).status, 'promoted');
  assert.equal(sb.active(id).version, 1);

  sb.propose(JSON.stringify({ id, version: 2, steps: [{ primitive: 'EXPR_Happy' }] }), 0);
  for (let i = 0; i < S.TRIAL_RUNS; i++) sb.recordRun(id, 0.4, i);
  assert.equal(sb.active(id).version, 2);
  assert.deepEqual(sb.rollback(id), { ok: true, version: 1 });
  assert.equal(sb.active(id).version, 1);
});

test('a macro that fails its trial never becomes active', () => {
  const sb = S.create({ primitives: P });
  const text = R.proposeMacros(pairRows(10), LESSONS, { primitives: P })[0];
  const id = JSON.parse(text).id;
  sb.propose(text, 0);
  let r;
  for (let i = 0; i < S.TRIAL_RUNS; i++) r = sb.recordRun(id, -0.5, i);
  assert.equal(r.status, 'rejected');
  assert.equal(sb.active(id), null);
});

test('primitives option is required', () => {
  assert.throws(() => R.proposeMacros(pairRows(5), LESSONS, {}), /primitives/);
});
