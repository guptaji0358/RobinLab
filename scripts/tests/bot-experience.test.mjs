// Bot experience: credit attribution, trait bias, and a seeded learning check.
// Run: node --test scripts/tests/bot-experience.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'root', 'js');
const B = require(path.join(root, 'bot', 'bandit.js'));
const P = require(path.join(root, 'bot', 'personality.js'));
const D = require(path.join(root, 'bot', 'drives.js'));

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

test('an outcome credits the choice it followed, not a later one', () => {
  const L = B.create({ rng: rng(1) });
  const ctx = { need: 'curiosity', urgent: 'no' };
  const clip = L.choose(['ANIM_Look_Left', 'ANIM_Blink'], ctx);
  const clipId = L.lastChoiceId();
  const stay = L.choose(['stay', 'L0'], ctx);
  L.observe(1, clipId);
  assert.equal(L.belief(clip, ctx).n, 1, 'the clip the visitor answered is credited');
  assert.equal(L.belief(stay, ctx).n, 0, 'the choice made in between is not');
});

test('observe without an id still credits the most recent choice', () => {
  const L = B.create({ rng: rng(2) });
  const ctx = {};
  const pick = L.choose(['a', 'b'], ctx);
  assert.equal(L.observe(0.5), true);
  assert.equal(L.belief(pick, ctx).n, 1);
  assert.equal(L.observe(0.5), false, 'a choice is credited only once');
});

test('a bias multiplier shifts the draw toward a favoured option', () => {
  const L = B.create({ rng: rng(3), habit: 1, discount: 1 });
  let favoured = 0;
  for (let i = 0; i < 300; i++) {
    if (L.choose(['x', 'y'], {}, { x: 3, y: 1 }) === 'x') favoured++;
  }
  assert.ok(favoured > 200, `x should win most draws, got ${favoured}/300`);
});

test('personality bias is bounded and follows the trait', () => {
  const neutral = P.create();
  assert.equal(P.biasFor(neutral, ['expressive']), 1, 'neutral trait gives no bias');
  const playful = P.create(); playful.playful = 1;
  const shy = P.create(); shy.playful = 0;
  assert.ok(P.biasFor(playful, ['expressive']) > 1.5 && P.biasFor(playful, ['expressive']) <= 1.6);
  assert.ok(P.biasFor(shy, ['expressive']) >= 0.1 && P.biasFor(shy, ['expressive']) < 0.5);
  assert.equal(P.biasFor(playful, []), 1, 'untagged options are not biased');
});

// Load the real browser brain against a fake window and storage.
function loadBrain() {
  const store = new Map();
  const ls = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const win = { RLBotBandit: B, RLBotDrives: D, RLBotPersonality: P };
  const saved = { window: globalThis.window, localStorage: globalThis.localStorage, random: Math.random };
  globalThis.window = win;
  globalThis.localStorage = ls;
  const r = rng(7);
  Math.random = r;
  vm.runInThisContext(readFileSync(path.join(root, 'bot-brain.js'), 'utf8'));
  const brain = win.RLBrain;
  const restore = () => {
    globalThis.window = saved.window;
    globalThis.localStorage = saved.localStorage;
    Math.random = saved.random;
  };
  return { brain, store, restore };
}

test('the brain learns a visitor preference from experience (seeded)', () => {
  const { brain, restore } = loadBrain();
  try {
    const clips = ['ANIM_Blink', 'ANIM_Look_Left', 'ANIM_Look_Right', 'ANIM_Head_Tilt', 'ANIM_Eyes_Dart', 'ANIM_Look_Around'];
    const tags = { ANIM_Blink: ['still'], ANIM_Look_Left: ['looking'], ANIM_Look_Right: ['looking'],
      ANIM_Head_Tilt: ['looking', 'expressive'], ANIM_Eyes_Dart: ['looking', 'expressive'], ANIM_Look_Around: ['looking'] };
    const picks = [];
    for (let i = 0; i < 300; i++) {
      // The visitor answers only Look_Left (+1); other clips get silence (-0.2).
      // A 'stay' choice between them checks that credit still lands correctly.
      const pick = brain.choose(clips, null, { tags });
      const id = brain.lastId();
      brain.choose(['stay', 'L0'], null);
      brain.observe(-0.2, brain.lastId());
      brain.observe(pick === 'ANIM_Look_Left' ? 1 : -0.2, id);
      picks.push(pick);
    }
    const share = (xs) => xs.filter(p => p === 'ANIM_Look_Left').length / xs.length;
    const early = share(picks.slice(0, 30));
    const late = share(picks.slice(200));
    assert.ok(late > early + 0.2, `Look_Left share should rise above the first 30 picks: early ${early.toFixed(2)}, late ${late.toFixed(2)}`);
    assert.ok(late >= 0.4, `late share ${late.toFixed(2)} should exceed the 1/6 chance level clearly`);
    assert.ok(brain.traits(), 'traits exist after learning');
  } finally {
    restore();
  }
});
