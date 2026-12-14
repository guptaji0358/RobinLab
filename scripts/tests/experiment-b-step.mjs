// M7 pre-registered STEP test (new-feature/reports/m7-step-prereg.md).
// Same harness as experiment-b.mjs, but priors use a step argument instead of the module constant.
// Run: node scripts/tests/experiment-b-step.mjs
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');

const MAX_PRIOR = 0.2;            // design bound, unchanged
const USABLE = { hypothesis: true, confirmed: true };
const LEARN = 300, TEST = 50, THRESHOLD = 0.05;
const PRIMARY_STEP = 0.3;
const HELD_OUT = Array.from({ length: 20 }, (_, i) => 101 + i);
const EXPLORE = Array.from({ length: 20 }, (_, i) => 1 + i);
const EXPLORE_STEPS = [0.1, 0.2, 0.3, 0.5];

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const C_PRIME = { ...C, scrollBand: 'bottom' };
const OPTIONS = ['wave', 'blink'];
const ENGAGE = { wave: 0.8, blink: 0.2 };
const coarse = (ctx) => ({ ...ctx, scrollBand: 'unknown' });

// Same logic as retrieve.js priorsFor, with step as an argument.
function priorsWithStep(lessons, expContext, options, step) {
  const out = {};
  if (!Array.isArray(lessons) || !lessons.length) return out;
  const key = R.contextKey(expContext);
  options.forEach((opt) => {
    let sum = 0;
    lessons.forEach((l) => {
      if (!l || !USABLE[l.status] || l.option !== opt || l.context !== key) return;
      sum += (l.polarity || 0) * (Number(l.confidence) || 0) * step;
    });
    const d = Math.max(-MAX_PRIOR, Math.min(MAX_PRIOR, sum));
    if (d !== 0) out[opt] = d;
  });
  return out;
}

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

function learnLessons(seed, ctx) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, coarse(ctx), env, i, undefined));
  return R.extract(rows, []);
}

function testPhase(seed, ctx, priors) {
  const learner = B.create({ rng: rngFrom(seed * 131 + 11) });
  const env = rngFrom(seed * 191 + 5);
  let total = 0;
  for (let i = 1; i <= TEST; i++) total += activity(learner, ctx, env, i, priors).outcome;
  return total / TEST;
}

function mean(xs) { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function sd(xs) { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); }

// Paired gap: transfer(step, key) − fresh, per seed.
function gapFor(seeds, step, keyFn) {
  const d = seeds.map((s) => {
    const lessons = learnLessons(s, C);
    const priors = priorsWithStep(lessons, keyFn(C_PRIME), OPTIONS, step);
    const t = testPhase(s, C_PRIME, Object.keys(priors).length ? priors : undefined);
    const f = testPhase(s, C_PRIME, undefined);
    return t - f;
  });
  return { mean: +mean(d).toFixed(3), sd: +sd(d).toFixed(3), n: d.length };
}

const exact = (c) => c;
const primary = gapFor(HELD_OUT, PRIMARY_STEP, coarse);
const exactPrimary = gapFor(HELD_OUT, PRIMARY_STEP, exact);
const sweep = EXPLORE_STEPS.map((step) => ({
  step,
  coarseGapSeeds1to20: gapFor(EXPLORE, step, coarse),
}));

console.log(JSON.stringify({
  preregistration: 'new-feature/reports/m7-step-prereg.md',
  threshold: THRESHOLD,
  primary: {
    key: 'coarse', step: PRIMARY_STEP, seeds: '101-120',
    transferGapMeanOutcome: primary,
    pass: primary.mean >= THRESHOLD,
  },
  exactKeyHeldOut: { step: PRIMARY_STEP, transferGapMeanOutcome: exactPrimary },
  exploratory: sweep,
}, null, 2));
