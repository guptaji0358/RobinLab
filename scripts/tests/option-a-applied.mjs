// M7 Option A, applied: real reflect.extract + retrieve.priorsFor, held-out seeds 101-120.
// Same protocol as option-a-polarity.mjs (prereg: new-feature/reports/m7-option-a-prereg.md).
// Run: node scripts/tests/option-a-applied.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');
const RT = req('../root/js/bot/retrieve.js');

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const C_PRIME = { ...C, scrollBand: 'bottom' };
const OPTIONS = ['wave', 'blink'];
const ENGAGE = { wave: 0.8, blink: 0.2 };
const LEARN = 300, TEST = 50, HELD_OUT = Array.from({ length: 20 }, (_, i) => 101 + i);
const coarse = (ctx) => ({ ...ctx, scrollBand: 'unknown' });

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
function activity(learner, ctx, env, visit, priors) {
  const pick = learner.choose(OPTIONS, ctx, null, priors);
  const engaged = env() < ENGAGE[pick];
  const outcome = engaged ? 1 : -1;
  learner.observe(outcome);
  const exp = E.build({
    id: `v${visit}`, t: visit,
    context: { scrollBand: ctx.scrollBand, idleBand: ctx.idleBand, visitBand: ctx.visitBand },
    action: { option: pick, clipKind: 'clip' },
    outcome: { score: outcome, parts: { engagement: outcome, relief: 0, novelty: engaged ? 0.5 : 0 } },
    evidence: { engaged, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 },
  });
  return { visit, exp, pick, outcome };
}
function learnLessons(seed) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, coarse(C), env, i, undefined));
  return R.extract(rows, []);
}
function testPhase(seed, priors) {
  const learner = B.create({ rng: rngFrom(seed * 131 + 11) });
  const env = rngFrom(seed * 191 + 5);
  let total = 0;
  for (let i = 1; i <= TEST; i++) total += activity(learner, C_PRIME, env, i, priors).outcome;
  return total / TEST;
}
const gaps = HELD_OUT.map((s) => {
  const priors = RT.priorsFor(learnLessons(s), coarse(C_PRIME), OPTIONS);
  return testPhase(s, Object.keys(priors).length ? priors : undefined) - testPhase(s, undefined);
});
const m = gaps.reduce((a, b) => a + b, 0) / gaps.length;
const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - m) ** 2, 0) / gaps.length);
console.log(JSON.stringify({
  transferGapMeanOutcome: +m.toFixed(3), sd: +sd.toFixed(3), n: gaps.length, threshold: 0.05,
  pass: m >= 0.05,
  samplePriorsSeed101: RT.priorsFor(learnLessons(101), coarse(C_PRIME), OPTIONS),
}, null, 2));
