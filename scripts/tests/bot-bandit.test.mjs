// Bot step 3: contextual bandit and decision-change harness. Run: node --test scripts/tests/bot-bandit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const B = createRequire(import.meta.url)('../root/js/bot/bandit.js');

// Seeded uniform RNG (mulberry32) so every run is repeatable.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Harness: run n decisions. reward(option, ctx) gives the outcome in [-1, 1].
// Returns the chosen options in order.
function run(learner, options, ctx, n, reward) {
  const picks = [];
  for (let i = 0; i < n; i++) {
    const pick = learner.choose(options, ctx);
    picks.push(pick);
    learner.observe(reward(pick, ctx));
  }
  return picks;
}
const share = (picks, opt) => picks.filter((p) => p === opt).length / picks.length;

test('empty options return null and observe with no choice is ignored', () => {
  const l = B.create({ rng: rng(1) });
  assert.equal(l.choose([], {}), null);
  assert.equal(l.observe(1), false);
});

test('learns the preferred option: choices shift toward it with experience', () => {
  const l = B.create({ rng: rng(7) });
  const reward = (o) => (o === 'ANIM_Look_Left' ? 0.8 : -0.6);
  const picks = run(l, ['ANIM_Look_Left', 'ANIM_Blink'], {}, 400, reward);
  const early = share(picks.slice(0, 100), 'ANIM_Look_Left');
  const late = share(picks.slice(-100), 'ANIM_Look_Left');
  // Measured (seeds 7–11): early ≈ 0.75, late ≈ 0.79–0.81. Habituation caps the
  // share near 80% on purpose, so the robot keeps varying its clips.
  assert.ok(late >= early - 0.05, `late ${late} should not fall below early ${early}`);
  assert.ok(late >= 0.75, `late share ${late} should favour the better option`);
});

test('control: random rewards produce no sustained preference', () => {
  const l = B.create({ rng: rng(11) });
  const r = rng(99);
  const picks = run(l, ['A', 'B'], {}, 400, () => (r() * 2 - 1));
  const s = share(picks, 'A');
  assert.ok(s > 0.3 && s < 0.7, `share of A ${s} should stay near 0.5`);
});

test('preferences are learned per context, not globally', () => {
  const l = B.create({ rng: rng(23) });
  const top = { zone: 'top' };
  const bottom = { zone: 'bottom' };
  const reward = (o, ctx) => ((ctx.zone === 'top') === (o === 'EXPR_Happy') ? 0.8 : -0.6);
  // Interleave both contexts so one cannot simply inherit the other's evidence.
  const picksTop = [];
  const picksBottom = [];
  for (let i = 0; i < 400; i++) {
    const pt = l.choose(['EXPR_Happy', 'EXPR_Sleepy'], top);
    l.observe(reward(pt, top));
    picksTop.push(pt);
    const pb = l.choose(['EXPR_Happy', 'EXPR_Sleepy'], bottom);
    l.observe(reward(pb, bottom));
    picksBottom.push(pb);
  }
  assert.ok(share(picksTop.slice(-100), 'EXPR_Happy') > 0.8, 'top prefers Happy');
  assert.ok(share(picksBottom.slice(-100), 'EXPR_Sleepy') > 0.8, 'bottom prefers Sleepy');
});

test('belief means move toward the observed success share', () => {
  const l = B.create({ rng: rng(3) });
  const before = l.belief('A', {}).mean;
  l.choose(['A'], {});
  l.observe(1);
  l.choose(['A'], {});
  l.observe(1);
  const after = l.belief('A', {});
  assert.ok(after.mean > before);
  assert.equal(after.n, 2);
});

test('habituation: one option is not picked in a long unbroken run when a peer is equal', () => {
  const l = B.create({ rng: rng(5) });
  const picks = run(l, ['A', 'B'], {}, 200, () => 0);
  let longest = 1, cur = 1;
  for (let i = 1; i < picks.length; i++) {
    cur = picks[i] === picks[i - 1] ? cur + 1 : 1;
    longest = Math.max(longest, cur);
  }
  assert.ok(longest < 10, `longest run ${longest}`);
});

test('state round-trips through JSON and keeps the learned values', () => {
  const a = B.create({ rng: rng(41) });
  run(a, ['A', 'B'], { z: 1 }, 100, (o) => (o === 'A' ? 0.9 : -0.9));
  const saved = JSON.parse(JSON.stringify(a.toJSON()));
  const b = B.create({ rng: rng(41) });
  assert.equal(b.fromJSON(saved), true);
  assert.deepEqual(b.belief('A', { z: 1 }), a.belief('A', { z: 1 }));
  assert.equal(b.fromJSON(null), false);
});

test('Beta sampler stays in (0,1) and its mean tracks alpha/(alpha+beta)', () => {
  const r = rng(77);
  let sum = 0;
  for (let i = 0; i < 4000; i++) {
    const x = B.betaSample(8, 2, r);
    assert.ok(x > 0 && x < 1);
    sum += x;
  }
  assert.ok(Math.abs(sum / 4000 - 0.8) < 0.02);
});
