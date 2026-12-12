// Bot M4: keyed retrieval of lessons, bounded priors in the bandit, and a primed-vs-fresh run.
// Run: node --test scripts/tests/bot-retrieval.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { seededRng } from './helpers/bot-brain-harness.mjs';

const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const R = req('../root/js/bot/reflect.js');
const T = req('../root/js/bot/retrieve.js');

const CTX = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };
const KEY = R.contextKey(CTX);

function lesson(over = {}) {
  return { key: 'k', rule: 'option_net', option: 'wave', context: KEY, polarity: 1,
    status: 'hypothesis', support: 5, visits: [1, 2, 3, 4, 5], contradictions: [], confidence: 1, ...over };
}

// ---- retrieval -------------------------------------------------------------

test('no lessons, or no match, gives no priors', () => {
  assert.deepEqual(T.priorsFor([], CTX, ['wave', 'blink']), {});
  assert.deepEqual(T.priorsFor([lesson({ option: 'blink' })], CTX, ['wave']), {}, 'other option');
  assert.deepEqual(T.priorsFor([lesson({ context: 'unknown/unknown/first' })], CTX, ['wave']), {}, 'other context');
});

test('a refuted lesson never nudges anything', () => {
  assert.deepEqual(T.priorsFor([lesson({ status: 'refuted' })], CTX, ['wave']), {});
});

test('a positive lesson nudges up, a negative one down, and both are bounded to 0.2', () => {
  const up = T.priorsFor([lesson({ confidence: 1 })], CTX, ['wave']);
  assert.equal(up.wave, T.STEP);
  const many = Array.from({ length: 10 }, (_, i) => lesson({ key: 'k' + i, confidence: 1 }));
  assert.equal(T.priorsFor(many, CTX, ['wave']).wave, T.MAX_PRIOR);
  const down = T.priorsFor([lesson({ polarity: -1, confidence: 1 })], CTX, ['wave']);
  assert.equal(down.wave, -T.STEP);
});

test('rule lessons (labels) never give priors; only option_net lessons do (M7, Option A)', () => {
  assert.deepEqual(T.priorsFor([lesson({ rule: 'novel_success', confidence: 1 })], CTX, ['wave']), {});
  assert.deepEqual(T.priorsFor([lesson({ rule: 'repeat_fatigue', polarity: -1, confidence: 1 })], CTX, ['wave']), {});
});

test('contradictions reduce the nudge through confidence', () => {
  const weak = T.priorsFor([lesson({ confidence: 0.5 })], CTX, ['wave']).wave;
  assert.ok(Math.abs(weak) < T.STEP);
});

test('a polarity-0 lesson gives no nudge', () => {
  assert.deepEqual(T.priorsFor([lesson({ polarity: 0, rule: 'relief_without_engagement' })], CTX, ['wave']), {});
});

// ---- bandit ----------------------------------------------------------------

test('empty priors leave the choices exactly as they were', () => {
  const a = B.create({ rng: seededRng(11) });
  const b = B.create({ rng: seededRng(11) });
  const ctx = { returning: 'no' };
  for (let i = 0; i < 200; i++) {
    const pa = a.choose(['wave', 'blink', 'look'], ctx);
    const pb = b.choose(['wave', 'blink', 'look'], ctx, null, {});
    assert.equal(pa, pb);
    a.observe(i % 3 ? -0.2 : 1); b.observe(i % 3 ? -0.2 : 1);
  }
});

test('a prior changes the draw, and it is not stored in the beliefs', () => {
  const learner = B.create({ rng: seededRng(5) });
  const before = learner.belief('wave', { returning: 'no' }).mean;
  learner.choose(['wave', 'blink'], { returning: 'no' }, null, { wave: 0.2 });
  assert.equal(learner.belief('wave', { returning: 'no' }).mean, before, 'belief unchanged by a prior');
});

// ---- primed vs fresh -------------------------------------------------------

// Two options. 'wave' engages 80% of the time, 'blink' 20%. Outcome +1 on engage, -1 otherwise.
function runLearner(seed, priors) {
  const rng = seededRng(seed);
  const env = B.create({ rng: seededRng(seed * 7 + 1) });
  const ctx = { returning: 'no' };
  let good = 0, total = 0;
  for (let i = 0; i < 50; i++) {
    const pick = env.choose(['wave', 'blink'], ctx, null, priors);
    const p = pick === 'wave' ? 0.8 : 0.2;
    const outcome = rng() < p ? 1 : -1;
    if (pick === 'wave') good++;
    total += outcome;
    env.observe(outcome);
  }
  return { goodShare: good / 50, meanOutcome: total / 50 };
}

test('primed learner (hypothesis on the good option) vs fresh, first 50 choices, 20 seeds', () => {
  const primed = { wave: T.STEP * 2 };      // what a confidence-1 positive lesson would give (capped)
  let pGood = 0, fGood = 0, pMean = 0, fMean = 0;
  for (let s = 1; s <= 20; s++) {
    const p = runLearner(s, primed), f = runLearner(s, undefined);
    pGood += p.goodShare; fGood += f.goodShare; pMean += p.meanOutcome; fMean += f.meanOutcome;
  }
  const n = 20;
  const gap = pMean / n - fMean / n;
  // Reported, not tuned: the M4 spec asks for "faster convergence". Compare the numbers below.
  console.log(`M4 primed good-share ${(pGood / n).toFixed(3)} fresh ${(fGood / n).toFixed(3)}; mean outcome gap ${gap.toFixed(3)}`);
  assert.ok(pGood / n >= fGood / n, 'primed learner should not do worse on the good option');
});
