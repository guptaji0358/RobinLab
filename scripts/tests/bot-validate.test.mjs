// Bot M5: validation loop. Holdout assignment, confirm / refute / stay-hypothesis decisions,
// and a 200-scenario synthetic acceptance run with known effect sizes.
// Run: node --test scripts/tests/bot-validate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const V = req('../root/js/bot/validate.js');
const R = req('../root/js/bot/reflect.js');

// Deterministic PRNG (mulberry32) so the acceptance number is reproducible.
function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const clampS = (x) => Math.max(-1, Math.min(1, x));

const KEY = 'novel_success|blink|unknown/unknown/return';
const lesson = { key: KEY, rule: 'novel_success', option: 'blink', context: 'unknown/unknown/return',
  polarity: 1, status: 'hypothesis', support: 5, visits: [1, 2, 3, 4, 5], contradictions: [], confidence: 1 };

// Build episode rows for one lesson: nT treatment and nC control applicable visits.
function rowsFor(nT, meanT, nC, meanC, rnd, sd = 0.15) {
  const rows = [];
  for (let i = 0; i < nT; i++) rows.push({ arm: 'treatment', lessons: [KEY], outcome: clampS(meanT + sd * gauss(rnd)) });
  for (let i = 0; i < nC; i++) rows.push({ arm: 'control', lessons: [KEY], outcome: clampS(meanC + sd * gauss(rnd)) });
  return rows;
}

// ---- decide() -------------------------------------------------------------

test('treatment beats control by >= 0.1 with 30+ each: confirmed', () => {
  const t = Array(30).fill(0.5), c = Array(30).fill(0.3);
  assert.equal(V.decide(t, c), 'confirmed');
});

test('exactly the threshold difference confirms', () => {
  const t = Array(30).fill(0.4), c = Array(30).fill(0.3);
  assert.equal(V.decide(t, c), 'confirmed');
});

test('a gap of 0.09 does not confirm', () => {
  const t = Array(40).fill(0.39), c = Array(40).fill(0.30);
  assert.equal(V.decide(t, c), 'hypothesis');
});

test('control better than treatment over 30+ each: refuted', () => {
  const t = Array(30).fill(0.1), c = Array(30).fill(0.4);
  assert.equal(V.decide(t, c), 'refuted');
});

test('equal arms: refuted', () => {
  assert.equal(V.decide(Array(30).fill(0.2), Array(30).fill(0.2)), 'refuted');
});

test('below 30 in either arm stays hypothesis, whatever the means', () => {
  assert.equal(V.decide(Array(29).fill(0.9), Array(40).fill(0)), 'hypothesis');
  assert.equal(V.decide(Array(40).fill(0.9), Array(29).fill(0)), 'hypothesis');
  assert.equal(V.decide(Array(40).fill(0), Array(29).fill(0.9)), 'hypothesis');
});

// ---- validate() on lessons ------------------------------------------------

test('validate promotes a hypothesis with a real effect', () => {
  const rnd = rngFrom(1);
  const rows = rowsFor(60, 0.6, 60, 0.2, rnd);
  const [out] = V.validate(rows, [lesson]);
  assert.equal(out.status, 'confirmed');
  assert.deepEqual(out.trial, { treatment: 60, control: 60 });
});

test('validate demotes a hypothesis with a null effect', () => {
  // Noise-free equal arms check the rule itself. Noisy nulls are in the acceptance test below.
  const rows = [
    ...Array.from({ length: 60 }, () => ({ arm: 'treatment', lessons: [KEY], outcome: 0.3 })),
    ...Array.from({ length: 60 }, () => ({ arm: 'control', lessons: [KEY], outcome: 0.3 })),
  ];
  const [out] = V.validate(rows, [lesson]);
  assert.equal(out.status, 'refuted');
});

test('validate leaves a small sample as hypothesis', () => {
  const rnd = rngFrom(3);
  const [out] = V.validate(rowsFor(10, 0.6, 10, 0.2, rnd), [lesson]);
  assert.equal(out.status, 'hypothesis');
});

test('validate never changes an already confirmed or refuted lesson', () => {
  const rnd = rngFrom(4);
  const rows = rowsFor(60, 0.0, 60, 0.6, rnd);
  const confirmed = { ...lesson, status: 'confirmed' };
  const refuted = { ...lesson, key: 'x', status: 'refuted' };
  const out = V.validate(rows, [confirmed, refuted]);
  assert.equal(out[0].status, 'confirmed');
  assert.equal(out[1].status, 'refuted');
});

test('validate does not mutate its input', () => {
  const rnd = rngFrom(5);
  const input = [lesson];
  V.validate(rowsFor(60, 0.6, 60, 0.2, rnd), input);
  assert.equal(input[0].status, 'hypothesis');
  assert.equal(input[0].trial, undefined);
});

test('rows without an arm or for another lesson are not counted', () => {
  const rows = [
    { arm: 'treatment', lessons: ['other'], outcome: 1 },
    { lessons: [KEY], outcome: 1 },
    { arm: 'treatment', lessons: [KEY], outcome: NaN },
  ];
  const [out] = V.validate(rows, [lesson]);
  assert.equal(out.status, 'hypothesis');
  assert.deepEqual(out.trial, { treatment: 0, control: 0 });
});

// ---- holdout --------------------------------------------------------------

test('holdout share is 20% over many draws, and deterministic for a given rng', () => {
  const rnd = rngFrom(7);
  let control = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) if (V.assignArm(rnd) === 'control') control++;
  assert.ok(Math.abs(control / N - 0.2) < 0.01, `control share ${control / N}`);
  assert.equal(V.assignArm(rngFrom(9)), V.assignArm(rngFrom(9)));
});

test('assignArm returns only the two arm names', () => {
  const rnd = rngFrom(11);
  for (let i = 0; i < 100; i++) assert.ok(['treatment', 'control'].includes(V.assignArm(rnd)));
});

// ---- reflect: stored status survives re-extraction -------------------------

test('reflect.extract keeps a stored confirmed status', () => {
  const stored = [{ key: KEY, rule: 'novel_success', option: 'blink', context: 'unknown/unknown/return',
    polarity: 1, status: 'confirmed', visits: [1, 2, 3, 4, 5], contradictions: [] }];
  const out = R.extract([], stored);
  assert.equal(out[0].status, 'confirmed');
});

// ---- acceptance: 200 synthetic scenarios with known effects ----------------

test('acceptance: correct decision on at least 95% of 200 synthetic scenarios', () => {
  const rnd = rngFrom(20260612);
  const scenarios = [];
  // 70 real effects: treatment truly better by 0.2 to 0.4, 30 to 80 visits per arm -> confirmed.
  for (let i = 0; i < 70; i++) {
    const base = -0.2 + rnd() * 0.4;
    const effect = 0.2 + rnd() * 0.2;
    scenarios.push({ want: 'confirmed', rows: rowsFor(30 + Math.floor(rnd() * 51), base + effect, 30 + Math.floor(rnd() * 51), base, rnd) });
  }
  // 70 null effects: same true mean in both arms, 30 to 80 per arm -> refuted.
  for (let i = 0; i < 70; i++) {
    const m = -0.2 + rnd() * 0.4;
    scenarios.push({ want: 'refuted', rows: rowsFor(30 + Math.floor(rnd() * 51), m, 30 + Math.floor(rnd() * 51), m, rnd) });
  }
  // 60 below threshold: real effect, but 5 to 29 visits in one arm -> hypothesis.
  for (let i = 0; i < 60; i++) {
    const base = -0.2 + rnd() * 0.4;
    const small = 5 + Math.floor(rnd() * 25);
    const big = 30 + Math.floor(rnd() * 51);
    const cut = rnd() < 0.5;
    scenarios.push({ want: 'hypothesis', rows: cut ? rowsFor(small, base + 0.4, big, base, rnd) : rowsFor(big, base + 0.4, small, base, rnd) });
  }
  assert.equal(scenarios.length, 200);
  let correct = 0;
  const misses = [];
  scenarios.forEach((s, i) => {
    const [out] = V.validate(s.rows, [lesson]);
    if (out.status === s.want) correct++;
    else misses.push({ i, want: s.want, got: out.status, trial: out.trial });
  });
  const rate = correct / scenarios.length;
  console.log(`M5 acceptance: ${correct}/200 correct (${(rate * 100).toFixed(1)}%)`);
  if (misses.length) console.log('misses:', JSON.stringify(misses.slice(0, 10)));
  assert.ok(rate >= 0.95, `accuracy ${(rate * 100).toFixed(1)}%`);
});
