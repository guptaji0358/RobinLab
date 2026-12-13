// Experiment B, coarse-key variant, on held-out seeds 121-140 (new-feature/reports/exp-b-coarse-heldout-prereg.md).
// Headless, seeded. Run: node scripts/tests/experiment-b-heldout-coarse.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');
const RT = req('../root/js/bot/retrieve.js');

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 121);   // pre-registered held-out
const LEARN = 300;
const TEST = 50;
const THRESHOLD = 0.05;

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const C_PRIME = { ...C, scrollBand: 'bottom' };
const OPTIONS = ['wave', 'blink'];
const ENGAGE = { wave: 0.8, blink: 0.2 };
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
  return { pick, outcome, exp, visit };
}

function learn(seed, ctx) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, ctx, env, i, undefined));
  return R.extract(rows, []);
}

function testPhase(seed, ctx, priors) {
  const learner = B.create({ rng: rngFrom(seed * 131 + 11) });
  const env = rngFrom(seed * 191 + 5);
  let good = 0, total = 0;
  for (let i = 1; i <= TEST; i++) {
    const r = activity(learner, ctx, env, i, priors);
    if (r.pick === 'wave') good++;
    total += r.outcome;
  }
  return { goodShare: good / TEST, meanOutcome: total / TEST };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
function gap(a, b) {
  const d = a.map((x, i) => x.meanOutcome - b[i].meanOutcome);
  return { mean: +mean(d).toFixed(3), sd: +sd(d).toFixed(3), n: d.length };
}
const summarize = (xs) => ({
  goodShare: +mean(xs.map((x) => x.goodShare)).toFixed(3),
  meanOutcome: +mean(xs.map((x) => x.meanOutcome)).toFixed(3),
});

const coarseTransfer = [], coarseFresh = [], exactTransfer = [], exactFresh = [];
let priorsSeed121 = null;
for (const s of SEEDS) {
  const cl = learn(s, coarse(C));
  const cp = RT.priorsFor(cl, coarse(C_PRIME), OPTIONS);
  if (priorsSeed121 === null) priorsSeed121 = cp;
  coarseTransfer.push(testPhase(s, C_PRIME, Object.keys(cp).length ? cp : undefined));
  coarseFresh.push(testPhase(s, C_PRIME, undefined));

  const el = learn(s, C);
  const ep = RT.priorsFor(el, C_PRIME, OPTIONS);
  exactTransfer.push(testPhase(s, C_PRIME, Object.keys(ep).length ? ep : undefined));
  exactFresh.push(testPhase(s, C_PRIME, undefined));
}

const coarseGap = gap(coarseTransfer, coarseFresh);
const exactGap = gap(exactTransfer, exactFresh);
console.log(JSON.stringify({
  preregistration: 'new-feature/reports/exp-b-coarse-heldout-prereg.md',
  seeds: '121-140',
  threshold: THRESHOLD,
  coarseKey: {
    transfer: summarize(coarseTransfer), fresh: summarize(coarseFresh),
    transferGapMeanOutcome: coarseGap,
    priorsForC_PrimeSeed121: priorsSeed121,
    pass: coarseGap.mean >= THRESHOLD,
  },
  exactKeySanity: { transferGapMeanOutcome: exactGap, note: 'expected 0.000; not a pass criterion' },
}, null, 2));
