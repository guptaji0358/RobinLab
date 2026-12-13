// Experiment C2 (new-feature/reports/exp-c2-prereg.md): STEP 0.3, held-out seeds 21-40.
// Harness-side prior function with step passed in; scripts/root/js/bot is not edited.
// Run: node scripts/tests/experiment-c2.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const OPTIONS = ['wave', 'blink'];
const STEP = 0.3, MAX_PRIOR = 0.2, USABLE = { hypothesis: true, confirmed: true };
// Seed block: default 21-40 (the preregistered block). Override with --seeds=LO-HI, e.g. --seeds=141-160.
// Only the seed input is parameterised; the algorithm, thresholds and logic are unchanged.
const SEED_ARG = process.argv.find((a) => a.startsWith('--seeds='));
const [SEED_LO, SEED_HI] = SEED_ARG ? SEED_ARG.slice('--seeds='.length).split('-').map(Number) : [21, 40];
if (!Number.isInteger(SEED_LO) || !Number.isInteger(SEED_HI) || SEED_HI < SEED_LO || SEED_HI - SEED_LO + 1 !== 20) {
  throw new Error(`--seeds must be LO-HI spanning exactly 20 seeds, got ${SEED_ARG}`);
}
const SEEDS = Array.from({ length: SEED_HI - SEED_LO + 1 }, (_, i) => SEED_LO + i);

function priorsWithStep(lessons, ctx, options, step) {
  const key = R.contextKey(ctx);
  const out = {};
  options.forEach((opt) => {
    let sum = 0;
    lessons.forEach((l) => {
      if (!l || l.rule !== 'option_net' || !USABLE[l.status] || l.option !== opt || l.context !== key) return;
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
function episode(visit, pick, engaged, ctx) {
  const outcome = engaged ? 1 : -1;
  return { visit, pick, outcome, exp: E.build({
    id: `v${visit}`, t: visit,
    context: { scrollBand: ctx.scrollBand, idleBand: ctx.idleBand, visitBand: ctx.visitBand },
    action: { option: pick, clipKind: 'clip' },
    outcome: { score: outcome, parts: { engagement: outcome, relief: 0, novelty: engaged ? 0.5 : 0 } },
    evidence: { engaged, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 },
  }) };
}
function run({ seed, n, ctx, engage, withPriors }) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const eps = [], picks = [];
  for (let i = 1; i <= n; i++) {
    let priors;
    if (withPriors && eps.length) priors = priorsWithStep(R.extract(eps, []), ctx, OPTIONS, STEP);
    const pick = learner.choose(OPTIONS, ctx, null, priors && Object.keys(priors).length ? priors : undefined);
    const engaged = env() < engage[pick];
    learner.observe(engaged ? 1 : -1);
    eps.push(episode(i, pick, engaged, ctx));
    picks.push(pick);
  }
  return picks;
}
function arm(engage) {
  let kept = 0, ctrl = 0;
  for (const s of SEEDS) {
    kept += run({ seed: s, n: 150, ctx: C, engage, withPriors: true }).slice(100).filter((p) => p === 'wave').length;
    ctrl += run({ seed: s, n: 150, ctx: C, engage, withPriors: false }).slice(100).filter((p) => p === 'wave').length;
  }
  return { keptRepeats: kept, controlRepeats: ctrl, keptWaveShare: +(kept / (SEEDS.length * 50)).toFixed(3),
    controlWaveShare: +(ctrl / (SEEDS.length * 50)).toFixed(3) };
}
const failed = arm({ wave: 0.0, blink: 0.2 });
const reduction = failed.controlRepeats === 0 ? NaN : 1 - failed.keptRepeats / failed.controlRepeats;
const good = arm({ wave: 0.8, blink: 0.2 });
console.log(JSON.stringify({
  preregistration: 'new-feature/reports/exp-c2-prereg.md',
  step: STEP, seeds: `${SEED_LO}-${SEED_HI}`,
  injectedFailure: { ...failed, repeatReduction: +reduction.toFixed(3), pass: reduction >= 0.8 },
  refutationWaveGood: { ...good, pass: good.keptWaveShare >= good.controlWaveShare - 0.10 },
}, null, 2));
