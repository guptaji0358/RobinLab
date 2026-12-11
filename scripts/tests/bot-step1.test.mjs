// Bot step 1: drives, world registry, perception. Run: node --test scripts/tests/bot-step1.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const D = req('../root/js/bot/drives.js');
const W = req('../root/js/bot/world.js');
const P = req('../root/js/bot/perception.js');
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('drives start in range and stay in [0, 1] for any input', () => {
  const d = D.create({ curiosity: 7, comfort: -3 });
  assert.equal(d.curiosity, 1);
  assert.equal(d.comfort, 0);
  for (const dt of [0, 1, 1e6, -5, NaN]) {
    const t = D.tick(D.create(), dt);
    for (const n of D.NAMES) assert.ok(t[n] >= 0 && t[n] <= 1, `${n}=${t[n]} at dt=${dt}`);
  }
});

test('ticking is step-size invariant (return-visit reconciliation)', () => {
  const s = D.create();
  const once = D.tick(s, 3600);
  const twice = D.tick(D.tick(s, 1800), 1800);
  for (const n of D.NAMES) near(once[n], twice[n]);
});

test('needs rise over time and never reach exactly 1', () => {
  const s = D.create({ comfort: 0 });
  const later = D.tick(s, 60 * 60 * 24 * 365);
  assert.ok(later.comfort > 0.99 && later.comfort <= 1);
  assert.ok(D.tick(s, 10).comfort > s.comfort);
});

test('satisfy lowers only the named drive, multiplicatively', () => {
  const s = D.create({ sociability: 0.8, curiosity: 0.4 });
  const r = D.satisfy(s, 'sociability', 0.5);
  near(r.sociability, 0.4);
  near(r.curiosity, 0.4);
  assert.equal(s.sociability, 0.8, 'input must not be mutated');
  assert.throws(() => D.satisfy(s, 'nope', 0.1), /unknown drive/);
});

test('dominant picks the most urgent drive', () => {
  assert.equal(D.dominant(D.create({ comfort: 0.9, curiosity: 0.2 })), 'comfort');
});

const aff = (over = {}) => ({ id: 'card:a', kind: 'card', selector: '#a',
  primitives: ['ANIM_Blink'], tags: ['project'], ...over });

test('world registers, copies and filters affordances', () => {
  W.clear();
  const a = aff();
  W.register(a);
  a.primitives.push('MUTATED');
  assert.deepEqual(W.get('card:a').primitives, ['ANIM_Blink'], 'stored copy is isolated');
  W.register(aff({ id: 'sec:b', kind: 'section' }));
  assert.deepEqual(W.list('card').map((x) => x.id), ['card:a']);
  assert.equal(W.list().length, 2);
  assert.equal(W.unregister('card:a'), true);
  assert.equal(W.get('card:a'), null);
});

test('world rejects invalid or duplicate affordances', () => {
  W.clear();
  assert.throws(() => W.register(aff({ id: '' })), /string id/);
  assert.throws(() => W.register(aff({ kind: 'spaceship' })), /unknown kind/);
  assert.throws(() => W.register(aff({ primitives: [] })), /at least one primitive/);
  assert.throws(() => W.register(aff({ primitives: [42] })), /must be strings/);
  W.register(aff());
  assert.throws(() => W.register(aff()), /duplicate/);
});

test('perception reports scroll, visibility, idle and visit gaps', () => {
  W.clear();
  W.register(aff({ id: 'card:top', selector: '#t' }));
  W.register(aff({ id: 'card:low', selector: '#l' }));
  const now = 100000;
  const env = {
    now: () => now, scrollY: 300, innerHeight: 700, docHeight: 1300, hidden: false,
    lastActivityAt: now - 1000, lastVisitAt: now - 5000, hour: 14,
    elementsFor: (a) => (a.id === 'card:top' ? { top: 50, bottom: 200 } : { top: 900, bottom: 1000 }),
  };
  const o = P.snapshot(env, W);
  assert.equal(o.scrollFrac, 0.5);
  assert.deepEqual(o.inView, ['card:top']);
  assert.equal(o.idleMs, 1000);
  assert.equal(o.sinceVisitMs, 5000);
  assert.equal(o.visitorActive, true);
  assert.equal(o.hour, 14);
});

test('perception with no activity or visits uses Infinity, not a fake time', () => {
  W.clear();
  const env = { now: () => 1, scrollY: 0, innerHeight: 800, docHeight: 800, hidden: true,
    lastActivityAt: 0, lastVisitAt: 0, hour: 3, elementsFor: () => null };
  const o = P.snapshot(env, W);
  assert.equal(o.idleMs, Infinity);
  assert.equal(o.sinceVisitMs, Infinity);
  assert.equal(o.visitorActive, false);
  assert.equal(o.scrollFrac, 0);
});
