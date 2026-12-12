// Bot: measures the familiarity bias's effect on choose(). Run: node --test scripts/tests/bot-familiarity.test.mjs
// Design: identical options, identical seeded bandit RNG and identical outcome stream per
// seed; the only difference between the two arms is window.RLBotConfig.familiarity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBrain, seededRng } from './helpers/bot-brain-harness.mjs';

const OPTIONS = ['card:a', 'card:b', 'card:c', 'card:d'];
// Long-term history: a is well known and engaging, b is shown often and never engaged.
// c and d have no history, so their familiarity is neutral (1.0).
const SEMANTIC = {
  'card:a': { exposures: 10, engagements: 9, lastSeen: 0 },
  'card:b': { exposures: 10, engagements: 0, lastSeen: 0 },
};
// True engagement probability per option. Same for both arms.
const P_ENGAGE = { 'card:a': 0.8, 'card:b': 0.1, 'card:c': 0.5, 'card:d': 0.5 };
const N = 400;        // choices per run
const SEEDS = 20;

async function run(seed, familiarity) {
  const { RLBrain, flush } = await loadBrain({ seed, familiarity, semantic: SEMANTIC });
  // Outcome stream is fixed per seed and per choice index, so both arms see the same draws.
  const outcomeRng = seededRng(seed * 7919 + 13);
  const counts = Object.fromEntries(OPTIONS.map((o) => [o, 0]));
  for (let k = 0; k < N; k++) {
    const pick = RLBrain.choose(OPTIONS, { }, {});
    counts[pick]++;
    const u = outcomeRng();
    const engaged = u < P_ENGAGE[pick];
    RLBrain.observe(engaged ? 0.8 : -0.3);
    if (k % 50 === 0) await flush();
  }
  return Object.fromEntries(OPTIONS.map((o) => [o, counts[o] / N]));
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };

test('familiarity switch changes the code path (on and off differ)', async () => {
  const on = await run(1, true);
  const off = await run(1, false);
  assert.notDeepEqual(on, off, 'with the same seed, on and off must not be identical');
});

test('familiarity effect across seeds (paired, factor on vs off)', async () => {
  const rows = [];
  for (let s = 1; s <= SEEDS; s++) {
    rows.push({ seed: s, on: await run(s, true), off: await run(s, false) });
  }
  const summary = {};
  for (const o of OPTIONS) {
    const onS = rows.map((r) => r.on[o]);
    const offS = rows.map((r) => r.off[o]);
    const diffS = rows.map((r) => r.on[o] - r.off[o]);
    summary[o] = {
      onMean: mean(onS), onSd: sd(onS),
      offMean: mean(offS), offSd: sd(offS),
      diffMean: mean(diffS), diffSd: sd(diffS),
    };
  }
  const pct = (x) => (x * 100).toFixed(1).padStart(6) + '%';
  const lines = [
    `Familiarity effect, ${SEEDS} seeds x ${N} choices, paired on vs off`,
    'option    on mean  (sd)        off mean (sd)        diff (on-off) mean (sd)',
  ];
  for (const o of OPTIONS) {
    const s = summary[o];
    lines.push(`${o.padEnd(9)} ${pct(s.onMean)} (${pct(s.onSd).trim()})  ${pct(s.offMean)} (${pct(s.offSd).trim()})  ${pct(s.diffMean)} (${pct(s.diffSd).trim()})`);
  }
  console.log(lines.join('\n'));

  // The bias should favour the familiar engaging option and disfavour the familiar dud.
  assert.ok(summary['card:a'].diffMean > 0, 'familiar engaging option gains share with the factor on');
  assert.ok(summary['card:b'].diffMean < 0, 'familiar non-engaging option loses share with the factor on');
});
