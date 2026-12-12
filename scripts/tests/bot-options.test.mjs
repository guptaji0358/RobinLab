// Bot step 4: primitives and candidate generation. Run: node --test scripts/tests/bot-options.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const P = req('../root/js/bot/primitives.js');
const O = req('../root/js/bot/options.js');

test('vocabulary has every GLB clip name from bot-companion.js', () => {
  for (const n of ['ANIM_Blink', 'ANIM_Look_Left', 'ANIM_Look_Around', 'EXPR_Happy', 'EXPR_Neutral', 'WAIT']) {
    assert.ok(P.get(n), `missing ${n}`);
  }
  assert.equal(P.get('EXPR_Happy').priority, 3);
  assert.equal(P.get('ANIM_Blink').priority, 1);
  assert.equal(P.isMotion('ANIM_Look_Left'), true);
  assert.equal(P.isMotion('ANIM_Blink'), false, 'blink is not motion');
});

test('primitive registration validates and rejects duplicates', () => {
  assert.throws(() => P.register({ name: 'X', kind: 'dance', priority: 1, durationMs: 100 }), /unknown primitive kind/);
  assert.throws(() => P.register({ name: 'Y', kind: 'clip', priority: 9, durationMs: 100 }), /priority/);
  assert.throws(() => P.register({ name: 'Z', kind: 'clip', priority: 1, durationMs: 99999 }), /durationMs/);
  P.register({ name: 'TEST_ONCE', kind: 'clip', priority: 1, durationMs: 500 });
  assert.throws(() => P.register({ name: 'TEST_ONCE', kind: 'clip', priority: 1, durationMs: 500 }), /duplicate/);
});

test('singles come only from affordances in view', () => {
  const c = O.candidates({ primitives: P, affordances: [{ primitives: ['ANIM_Blink'] }] });
  const singles = c.filter((x) => x.source === 'single').map((x) => x.steps[0].primitive);
  assert.deepEqual(singles, ['ANIM_Blink']);
});

test('reduced motion removes motion primitives from every source', () => {
  const c = O.candidates({
    primitives: P, reducedMotion: true,
    affordances: [{ primitives: ['ANIM_Look_Left', 'ANIM_Blink', 'EXPR_Happy'] }],
    macros: [{ id: 'm', version: 1, steps: [{ primitive: 'ANIM_Look_Left' }] }],
  });
  for (const x of c) for (const s of x.steps) assert.equal(P.isMotion(s.primitive), false, x.id);
  assert.ok(c.some((x) => x.id === 'single:ANIM_Blink'));
  assert.ok(!c.some((x) => x.source === 'macro'), 'macro with a motion step is dropped');
});

test('compositions are three steps with a WAIT between, and capped', () => {
  const c = O.candidates({
    primitives: P, maxCompose: 2,
    affordances: [{ primitives: ['ANIM_Blink', 'ANIM_Look_Left', 'EXPR_Happy'] }],
  });
  const comps = c.filter((x) => x.source === 'compose');
  assert.equal(comps.length, 2);
  for (const x of comps) {
    assert.equal(x.steps.length, 3);
    assert.equal(x.steps[1].primitive, 'WAIT');
  }
});

test('macros with unknown primitives are skipped, valid ones kept', () => {
  const c = O.candidates({
    primitives: P,
    affordances: [],
    macros: [
      { id: 'good', version: 2, steps: [{ primitive: 'EXPR_Happy' }, { primitive: 'WAIT' }] },
      { id: 'bad', version: 1, steps: [{ primitive: 'FLY' }] },
    ],
  });
  assert.deepEqual(c.map((x) => x.id), ['macro:good@2']);
});

test('candidates are deduplicated and stable across calls', () => {
  const input = { primitives: P, affordances: [{ primitives: ['ANIM_Blink', 'EXPR_Happy'] }] };
  const a = O.candidates(input).map((x) => x.id);
  const b = O.candidates(input).map((x) => x.id);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, a.length);
});

test('isValid rejects long, unknown or too-slow candidates', () => {
  assert.equal(O.isValid({ steps: [{ primitive: 'WAIT' }] }, P), true);
  assert.equal(O.isValid({ steps: [1, 2, 3, 4].map(() => ({ primitive: 'WAIT' })) }, P), false, '4 steps');
  assert.equal(O.isValid({ steps: [{ primitive: 'NOPE' }] }, P), false);
  // three expressions = 7500 ms: inside the 8 s budget
  assert.equal(O.isValid({ steps: [{ primitive: 'EXPR_Happy' }, { primitive: 'EXPR_Excited' }, { primitive: 'EXPR_Wink' }] }, P), true);
  // a slow primitive pushes the same three-step shape over the budget
  P.register({ name: 'TEST_SLOW', kind: 'wait', priority: 1, durationMs: 6000 });
  assert.equal(O.isValid({ steps: [{ primitive: 'TEST_SLOW' }, { primitive: 'EXPR_Happy' }, { primitive: 'WAIT' }] }, P), false, '9.5 s');
});
