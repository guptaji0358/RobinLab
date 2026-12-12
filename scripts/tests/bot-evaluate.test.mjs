// Bot step 5: self-evaluation and personality. Run: node --test scripts/tests/bot-evaluate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const E = req('../root/js/bot/evaluate.js');
const P = req('../root/js/bot/personality.js');

test('engagement dominates a neutral outcome', () => {
  const good = E.evaluate({ engaged: true, urgencyBefore: 0.5, urgencyAfter: 0.5, repeats: 1 });
  const bad = E.evaluate({ engaged: false, urgencyBefore: 0.5, urgencyAfter: 0.5, repeats: 1 });
  assert.ok(good.score > bad.score);
  assert.equal(good.parts.engagement, 1);
  assert.equal(bad.parts.engagement, -1);
});

test('relief rewards a fall in urgency and punishes a rise', () => {
  const fell = E.evaluate({ engaged: false, urgencyBefore: 0.9, urgencyAfter: 0.2, repeats: 1 });
  const rose = E.evaluate({ engaged: false, urgencyBefore: 0.2, urgencyAfter: 0.9, repeats: 1 });
  assert.ok(fell.parts.relief > 0 && rose.parts.relief < 0);
  assert.ok(fell.score > rose.score);
});

test('repeats reduce novelty, and scores stay in [-1, 1]', () => {
  const fresh = E.evaluate({ engaged: true, urgencyBefore: 0, urgencyAfter: 0, repeats: 0 });
  const stale = E.evaluate({ engaged: true, urgencyBefore: 0, urgencyAfter: 0, repeats: 5 });
  assert.equal(fresh.parts.novelty, 1);
  assert.equal(stale.parts.novelty, -1);
  for (const x of [fresh, stale]) assert.ok(x.score >= -1 && x.score <= 1);
});

test('weights are config: zeroing one part removes its effect', () => {
  const only = E.evaluate({ engaged: true, urgencyBefore: 0, urgencyAfter: 0.9, repeats: 9 },
    { engage: 1, relief: 0, novel: 0 });
  assert.equal(only.score, 1);
});

test('personality starts neutral and does not change without evidence', () => {
  const p = P.create();
  assert.deepEqual(P.traits(p), { playful: 0.5, calm: 0.5, curious: 0.5, shy: 0.5 });
  assert.deepEqual(P.traits(P.update(p, [])), P.traits(p));
  assert.equal(P.dominant(p), null);
});

test('a single event barely moves a trait', () => {
  const p = P.create();
  const q = P.update(p, [{ tags: ['expressive'], outcome: 1 }]);
  assert.ok(Math.abs(q.playful - 0.5) < 0.02, `moved ${q.playful - 0.5}`);
  assert.equal(q.calm, 0.5, 'untagged traits do not move');
});

test('a consistent pattern develops a pronounced trait', () => {
  let p = P.create();
  const events = Array.from({ length: 200 }, () => ({ tags: ['expressive'], outcome: 0.9 }));
  p = P.update(p, events);
  assert.ok(p.playful > 0.9, `playful ${p.playful}`);
  assert.equal(P.dominant(p), 'playful');
  assert.ok(p.calm === 0.5);
});

test('negative responses pull a trait down, and traits stay in [0, 1]', () => {
  let p = P.create();
  p = P.update(p, Array.from({ length: 500 }, () => ({ tags: ['withdrawn'], outcome: -1 })));
  assert.ok(p.shy < 0.05 && p.shy >= 0);
  assert.equal(P.dominant(p), 'shy');
});

test('an event with several tags moves each linked trait', () => {
  const q = P.update(P.create(), [{ tags: ['still', 'looking'], outcome: 1 }]);
  assert.ok(q.calm > 0.5 && q.curious > 0.5);
  assert.equal(q.playful, 0.5);
});
