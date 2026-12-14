// M2 acceptance: rule labels against a hand-written 50-case set.
// Run: node --test scripts/tests/bot-m2-labels-acceptance.test.mjs
//
// Each case lists the inputs and the EXPECTED labels, written from the rule definitions in
// new-feature/04-roadmap.md (M2) and scripts/root/js/bot/reflect.js BEFORE this file was run:
//   repeat_fatigue            repeats >= 2 and not engaged
//   novel_success             engaged, score > 0, novelty part > 0
//   relief_without_engagement not engaged, and urgencyAfter < urgencyBefore
// Row format: [repeats, engaged, score, novelty, urgencyBefore, urgencyAfter, expectedLabels]
// Acceptance (roadmap): >= 90% of cases match. Reported in new-feature/reports/m2-labels.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');

const RF = 'repeat_fatigue', NS = 'novel_success', RW = 'relief_without_engagement';

const CASES = [
  [0, false, -0.3, 0, 0.4, 0.4, []],
  [2, false, -0.3, 0, 0.4, 0.4, [RF]],
  [3, false, -0.3, 0, 0.4, 0.4, [RF]],
  [1, false, -0.3, 0, 0.4, 0.4, []],
  [2, true, 0.5, 0.5, 0.7, 0.4, [NS]],
  [2, true, 0.5, 0, 0.7, 0.4, []],
  [0, true, 0.6, 0.5, 0.7, 0.4, [NS]],
  [0, true, 0, 0.5, 0.7, 0.4, []],
  [0, true, -0.1, 0.5, 0.7, 0.4, []],
  [0, false, 0, 0, 0.5, 0.3, [RW]],
  [0, false, 0, 0, 0.3, 0.5, []],
  [0, false, 0, 0, 0.4, 0.4, []],
  [3, false, -0.5, 0, 0.6, 0.2, [RF, RW]],
  [2, true, 0.4, 0.2, 0.3, 0.1, [NS]],
  [5, false, -0.6, 0, 0.9, 0.9, [RF]],
  [1, true, 0.2, 0.1, 0.5, 0.5, [NS]],
  [0, false, -0.2, 0, 0.8, 0.6, [RW]],
  [4, true, -0.1, 0.5, 0.5, 0.5, []],
  [2, false, 0.2, 0.3, 0.5, 0.5, [RF]],
  [0, true, 0.3, 0, 0.5, 0.5, []],
  [2, false, -0.1, 0, 0.2, 0.1, [RF, RW]],
  [1, false, -0.1, 0, 0.2, 0.1, [RW]],
  [2, true, 0.9, 0.9, 0.9, 0.1, [NS]],
  [2, true, 0.9, 0.9, 0.1, 0.9, [NS]],
  [0, true, 0.1, 0.01, 0.5, 0.5, [NS]],
  [0, true, 0.1, 0, 0.5, 0.1, []],
  [3, true, 0.3, 0.3, 0.5, 0.5, [NS]],
  [2, false, 0, 0.5, 0.5, 0.5, [RF]],
  [2, false, 0, 0, 0.5, 0.5, [RF]],
  [1, true, -0.4, 0, 0.5, 0.5, []],
  [0, false, -0.4, 0, 0.5, 0.5, []],
  [6, false, -0.7, 0, 0.3, 0.3, [RF]],
  [3, false, -0.2, 0, 0.3, 0.2, [RF, RW]],
  [0, false, -0.2, 0, 0.2, 0.3, []],
  [2, true, -0.2, 0.4, 0.4, 0.2, []],
  [2, true, 0.05, 0.4, 0.4, 0.2, [NS]],
  [1, false, 0.5, 0.5, 0.6, 0.5, [RW]],
  [1, true, 0.5, 0.5, 0.6, 0.5, [NS]],
  [0, true, 0.5, 0, 0.6, 0.5, []],
  [0, false, 0.5, 0.5, 0.6, 0.5, [RW]],
  [4, false, 0.5, 0, 0.5, 0.6, [RF]],
  [2, false, -0.5, 0, 0.5, 0.5, [RF]],
  [1, false, -0.5, 0, 0.5, 0.4, [RW]],
  [3, true, -0.5, 0, 0.5, 0.4, []],
  [2, true, 0.6, 0.7, 0.5, 0.4, [NS]],
  [0, true, 0.2, 0.2, 0.1, 0.9, [NS]],
  [2, false, 0.3, 0.2, 0.9, 0.1, [RF, RW]],
  [5, true, 0.7, 0, 0.5, 0.5, []],
  [0, false, -0.9, 0, 0.9, 0.1, [RW]],
  [2, false, -0.9, 0, 0.1, 0.9, [RF]],
];

function exp(c, i) {
  const [repeats, engaged, score, novelty, ub, ua] = c;
  return E.build({
    id: `m2-${i}`, t: i,
    context: { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' },
    action: { option: 'blink', clipKind: 'clip' },
    outcome: { score, parts: { engagement: engaged ? 1 : -0.3, relief: 0, novelty } },
    evidence: { engaged, urgencyBefore: ub, urgencyAfter: ua, repeats },
  });
}

test('M2 acceptance: 50 hand-labelled cases, >= 90% label-set matches', () => {
  assert.equal(CASES.length, 50);
  let matched = 0;
  const misses = [];
  CASES.forEach((c, i) => {
    const got = R.label(exp(c, i)).map((l) => l.rule).sort();
    const want = c[6].slice().sort();
    if (JSON.stringify(got) === JSON.stringify(want)) matched += 1;
    else misses.push({ case: i + 1, want, got });
  });
  const share = matched / CASES.length;
  console.log(`M2 label accuracy: ${matched}/50 = ${share.toFixed(2)}`);
  if (misses.length) console.log('misses:', JSON.stringify(misses));
  assert.ok(share >= 0.9, `accuracy ${share} below 0.90`);
});

test('M2: every label carries confidence "assumption" (never hypothesis or confirmed)', () => {
  CASES.forEach((c, i) => {
    R.label(exp(c, i)).forEach((l) => assert.equal(l.confidence, 'assumption'));
  });
});
