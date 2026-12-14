// Bot consequences: the learner is credited with what a choice did, not just the reaction.
// Run: node --test scripts/tests/bot-consequence.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, '..', 'root');
const js = path.join(site, 'js');
const DISCOUNT = 0.995;   // js/bot/bandit.js

// Fresh page-like global with localStorage, loading the same scripts as index.html.
function loadBrain() {
  const store = new Map();
  const ctx = {
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    console,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['bot/bandit.js', 'bot/drives.js', 'bot/memory.js', 'bot/personality.js', 'bot/evaluate.js', 'bot-brain.js']) {
    vm.runInContext(readFileSync(path.join(js, f), 'utf8'), ctx, { filename: f });
  }
  return { brain: ctx.RLBrain, store, evaluate: ctx.RLBotEvaluate };
}

// The belief that the last observe() credited: the slot with the most observations.
// Its alpha follows alpha_t = alpha_{t-1} * DISCOUNT + p, so p = alpha_t - DISCOUNT * alpha_{t-1}.
function credited(store) {
  const s = JSON.parse(store.get('rl-bot-bandit'));
  const slots = Object.values(s.bandit.beliefs);
  return slots.reduce((best, b) => (best === null || b.n > best.n ? b : best), null);
}

test('wiring: evaluate.js is loaded by the page before bot-brain.js', () => {
  const html = readFileSync(path.join(site, 'index.html'), 'utf8');
  const ev = html.indexOf('js/bot/evaluate.js');
  const brain = html.indexOf('js/bot-brain.js');
  assert.ok(ev > 0, 'evaluate.js script tag is missing from index.html');
  assert.ok(ev < brain, 'evaluate.js must load before bot-brain.js');
});

test('a repeated activity earns less credit than a fresh one, for the same engagement', () => {
  const { brain, store } = loadBrain();
  const deltas = [];
  for (let i = 0; i < 6; i++) {
    // Pool of one: the choice is forced, so only the consequence differs between steps.
    const before = credited(store);
    brain.choose(['ANIM_Blink']);
    brain.observe(1, brain.lastId());
    const after = credited(store);
    const prevAlpha = before && before.n > 0 ? before.a : 1;
    deltas.push(after.a - DISCOUNT * prevAlpha);   // the p this observation added
  }
  // First time: fresh, engaged -> high credit. Repeats: habituation lowers it.
  assert.ok(deltas[0] > deltas[1], `fresh credit ${deltas[0]} should exceed repeat ${deltas[1]}`);
  assert.ok(deltas[5] < deltas[0] - 0.1, 'sustained repetition must clearly cost credit');
  for (const d of deltas) assert.ok(d >= 0 && d <= 1, 'credit stays a probability');
});

test('relief counts: an engagement that lowers the worst need is worth more than one that does not', () => {
  const { evaluate } = loadBrain();
  const relieved = evaluate.evaluate({ engaged: true, urgencyBefore: 0.8, urgencyAfter: 0.2, repeats: 0 }).score;
  const flat = evaluate.evaluate({ engaged: true, urgencyBefore: 0.5, urgencyAfter: 0.5, repeats: 0 }).score;
  assert.ok(relieved > flat, `relief ${relieved} should beat flat ${flat}`);
});

test('no engagement is still a negative consequence, whatever the repeats', () => {
  const { evaluate } = loadBrain();
  for (let r = 0; r < 5; r++) {
    assert.ok(evaluate.evaluate({ engaged: false, urgencyBefore: 0, urgencyAfter: 0, repeats: r }).score < 0);
  }
});

test('the recent-repeat window only looks back over the window asked for', () => {
  // Not exposed on RLBrain, so exercise it through the bandit module directly.
  const bandit = (() => {
    const ctx = { localStorage: { getItem: () => null, setItem() {} }, console };
    ctx.window = ctx; vm.createContext(ctx);
    vm.runInContext(readFileSync(path.join(js, 'bot/bandit.js'), 'utf8'), ctx);
    return ctx.RLBotBandit;
  })();
  const L = bandit.create({ rng: () => 0.5 });
  L.choose(['A']); L.choose(['A']); L.choose(['B']); L.choose(['B']); L.choose(['B']);
  assert.equal(L.recentRepeats('A', 2), 0);   // last two were B
  assert.equal(L.recentRepeats('A', 5), 2);
  assert.equal(L.recentRepeats('B'), 3);
});

test('recall: an activity that went badly lately is picked less often than an equal one', () => {
  const { brain, store } = loadBrain();
  // Teach it: ANIM_Blink has gone badly (repeated disengagement), ANIM_Look_Left has gone well.
  for (let i = 0; i < 12; i++) {
    brain.choose(['ANIM_Blink']); brain.observe(-1, brain.lastId());
    brain.choose(['ANIM_Look_Left']); brain.observe(1, brain.lastId());
  }
  const recall = JSON.parse(store.get('rl-bot-bandit')).recall;
  assert.ok(recall.ANIM_Blink.mean < 0 && recall.ANIM_Look_Left.mean > 0, 'recall must record both outcomes');
  // Now draw many times between the two; the remembered-bad one should lose share.
  let blink = 0, look = 0;
  for (let i = 0; i < 400; i++) {
    const p = brain.choose(['ANIM_Blink', 'ANIM_Look_Left']);
    if (p === 'ANIM_Blink') blink++; else look++;
    brain.observe(0, brain.lastId());   // outcome 0 counts as no engagement, so recall keeps drifting
  }
  assert.ok(look > blink, `expected Look_Left to win more often: look=${look} blink=${blink}`);
});
