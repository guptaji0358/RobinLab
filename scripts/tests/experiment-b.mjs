// Experiment B (new-feature/05-evaluation.md): does a lesson learned in context C help in a
// related context C' (one field changed)? Headless, seeded, reproducible.
// Run: node scripts/tests/experiment-b.mjs
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');
const RT = req('../root/js/bot/retrieve.js');

const SEEDS = 20;
const LEARN = 300;
const TEST = 50;
const THRESHOLD = 0.05;

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const C_PRIME = { ...C, scrollBand: 'bottom' };   // one field changed
const OPTIONS = ['wave', 'blink'];
const ENGAGE = { wave: 0.8, blink: 0.2 };        // visitor profile, identical in C and C'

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

// One activity: choose, observe the visitor, return the episode row for reflection.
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

// Learn in C, then extract lessons from the episodes (no lesson from fewer than MIN_VISITS).
function learnInC(seed) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, C, env, i, undefined));
  return R.extract(rows, []);
}

// Test phase: first TEST choices in the given context, with optional priors.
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

function mean(xs) { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function sd(xs) { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); }

// Coarse key: scrollBand is dropped (set to 'unknown') on both learning and retrieval.
// Same lessons machinery, same thresholds; only the key is coarser.
const coarse = (ctx) => ({ ...ctx, scrollBand: 'unknown' });
function learnInCoarse(seed) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, coarse(C), env, i, undefined));
  return R.extract(rows, []);
}

const rows = { control: [], transfer: [], fresh: [], sameCtxPrimed: [], sameCtxFresh: [], coarseTransfer: [], coarseFresh: [] };
const lessonsSample = [];
for (let s = 1; s <= SEEDS; s++) {
  const lessons = learnInC(s);
  if (lessonsSample.length === 0) lessonsSample.push(...lessons);
  const primedC = RT.priorsFor(lessons, C, OPTIONS);
  const primedCPrime = RT.priorsFor(lessons, C_PRIME, OPTIONS);   // keyed retrieval: expected empty
  rows.sameCtxPrimed.push(testPhase(s, C, primedC));
  rows.sameCtxFresh.push(testPhase(s, C, undefined));
  rows.transfer.push(testPhase(s, C_PRIME, Object.keys(primedCPrime).length ? primedCPrime : undefined));
  rows.fresh.push(testPhase(s, C_PRIME, undefined));

  const coarseLessons = learnInCoarse(s);
  const coarsePriors = RT.priorsFor(coarseLessons, coarse(C_PRIME), OPTIONS);
  rows.coarseTransfer.push(testPhase(s, C_PRIME, Object.keys(coarsePriors).length ? coarsePriors : undefined));
  rows.coarseFresh.push(testPhase(s, C_PRIME, undefined));
}

const summarize = (xs) => ({
  goodShare: +mean(xs.map((x) => x.goodShare)).toFixed(3),
  meanOutcome: +mean(xs.map((x) => x.meanOutcome)).toFixed(3),
  sdMeanOutcome: +sd(xs.map((x) => x.meanOutcome)).toFixed(3),
});

// Paired gap per seed on the mean outcome, and whether every seed moved the same way.
function gap(a, b) {
  const d = a.map((x, i) => x.meanOutcome - b[i].meanOutcome);
  return { mean: +mean(d).toFixed(3), sd: +sd(d).toFixed(3), n: d.length };
}

const transferGap = gap(rows.transfer, rows.fresh);
const sameCtxGap = gap(rows.sameCtxPrimed, rows.sameCtxFresh);
const priorsCPrime = lessonsSample.length ? RT.priorsFor(learnInC(1), C_PRIME, OPTIONS) : {};

const result = {
  experiment: 'B — transfer to a changed context (first 50 choices, 20 seeds)',
  contexts: { learn: C, test: C_PRIME },
  threshold: THRESHOLD,
  lessonsLearnedSeed1: lessonsSample.map((l) => ({ option: l.option, context: l.context, status: l.status, support: l.support, confidence: l.confidence })),
  priorsForChangedContextSeed1: priorsCPrime,
  transferLearner: summarize(rows.transfer),
  freshLearnerChangedContext: summarize(rows.fresh),
  transferGapMeanOutcome: transferGap,
  pass: transferGap.mean >= THRESHOLD,
  sanityPrimedSameContext: summarize(rows.sameCtxPrimed),
  sanityFreshSameContext: summarize(rows.sameCtxFresh),
  sanityGapSameContextMeanOutcome: sameCtxGap,
  coarseKey: {
    note: 'scrollBand dropped from the key; learn C, test C prime',
    transferLearner: summarize(rows.coarseTransfer),
    freshLearner: summarize(rows.coarseFresh),
    transferGapMeanOutcome: gap(rows.coarseTransfer, rows.coarseFresh),
    pass: gap(rows.coarseTransfer, rows.coarseFresh).mean >= THRESHOLD,
  },
};

console.log(JSON.stringify(result, null, 2));
