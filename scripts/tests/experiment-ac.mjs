// Experiments A and C (new-feature/reports/exp-ac-prereg.md). Real modules, headless, seeded.
// Run: node scripts/tests/experiment-ac.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');
const RT = req('../root/js/bot/retrieve.js');

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const OPTIONS = ['wave', 'blink'];
// Seed block: default 1-20 (the preregistered block). Override with --seeds=LO-HI spanning exactly 20 seeds,
// e.g. --seeds=141-160. --only-a skips Experiment C. Only the seed input and the output selection change;
// the algorithm, thresholds and logic are unchanged. perSeed is printed only when --seeds is given.
const SEED_ARG = process.argv.find((a) => a.startsWith('--seeds='));
const ONLY_A = process.argv.includes('--only-a');
const [SEED_LO, SEED_HI] = SEED_ARG ? SEED_ARG.slice('--seeds='.length).split('-').map(Number) : [1, 20];
if (!Number.isInteger(SEED_LO) || !Number.isInteger(SEED_HI) || SEED_HI < SEED_LO || SEED_HI - SEED_LO + 1 !== 20) {
  throw new Error(`--seeds must be LO-HI spanning exactly 20 seeds, got ${SEED_ARG}`);
}
const SEEDS_A = Array.from({ length: SEED_HI - SEED_LO + 1 }, (_, i) => SEED_LO + i);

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
// Run n activities in ctx. engage: option -> probability. priorsMode: 'none' | 'lessons'.
function run({ seed, n, ctx, engage, priorsMode }) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const eps = [];
  const outs = [], picks = [];
  for (let i = 1; i <= n; i++) {
    let priors;
    if (priorsMode === 'lessons' && eps.length) priors = RT.priorsFor(R.extract(eps, []), ctx, OPTIONS);
    const pick = learner.choose(OPTIONS, ctx, null, priors && Object.keys(priors).length ? priors : undefined);
    const engaged = env() < engage[pick];
    learner.observe(engaged ? 1 : -1);
    eps.push(episode(i, pick, engaged, ctx));
    outs.push(engaged ? 1 : -1);
    picks.push(pick);
  }
  return { outs, picks };
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };

// ---- Experiment A ----
const ENGAGE_A = { wave: 0.8, blink: 0.2 };
const aKept = [], aCleared = [];
for (const s of SEEDS_A) {
  const k = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'lessons' }).outs;
  const c = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'none' }).outs;
  aKept.push(mean(k.slice(250))); aCleared.push(mean(c.slice(250)));
}
const diffs = aKept.map((x, i) => x - aCleared[i]);
const tA = mean(diffs) / (sd(diffs) / Math.sqrt(diffs.length));
const A = {
  lastFiftyKept: +mean(aKept).toFixed(3), lastFiftyCleared: +mean(aCleared).toFixed(3),
  gap: +mean(diffs).toFixed(3), t: +tA.toFixed(3), df: 19, criticalT: 2.093,
  pass: mean(diffs) >= 0.10 && Math.abs(tA) > 2.093,
};

// ---- Experiment C ----
const SEEDS_C = SEEDS_A;
function cArm(engage) {
  const out = { keptRepeats: 0, controlRepeats: 0, keptWaveShare: 0, controlWaveShare: 0 };
  let kept = 0, ctrl = 0;
  for (const s of SEEDS_C) {
    const kp = run({ seed: s, n: 150, ctx: C, engage, priorsMode: 'lessons' }).picks.slice(100);
    const cp = run({ seed: s, n: 150, ctx: C, engage, priorsMode: 'none' }).picks.slice(100);
    kept += kp.filter((p) => p === 'wave').length;
    ctrl += cp.filter((p) => p === 'wave').length;
  }
  out.keptRepeats = kept; out.controlRepeats = ctrl;
  out.keptWaveShare = +(kept / (SEEDS_C.length * 50)).toFixed(3);
  out.controlWaveShare = +(ctrl / (SEEDS_C.length * 50)).toFixed(3);
  return out;
}
let C_res;
if (!ONLY_A) {
  const failC = cArm({ wave: 0.0, blink: 0.2 });   // wave always disengages in C
  const reduction = failC.controlRepeats === 0 ? NaN : 1 - failC.keptRepeats / failC.controlRepeats;
  const goodC = cArm({ wave: 0.8, blink: 0.2 });   // refutation: wave is actually good
  C_res = {
    injectedFailure: { ...failC, repeatReduction: +reduction.toFixed(3), pass: reduction >= 0.8 },
    refutationWaveGood: { ...goodC, pass: goodC.keptWaveShare >= goodC.controlWaveShare - 0.10 },
  };
}

const out = { preregistration: 'new-feature/reports/exp-ac-prereg.md', A };
if (C_res) out.C = C_res;
if (SEED_ARG) {
  out.seeds = `${SEED_LO}-${SEED_HI}`;
  out.perSeed = SEEDS_A.map((s, i) => ({ seed: s, keptLast50: +aKept[i].toFixed(4), clearedLast50: +aCleared[i].toFixed(4), diff: +diffs[i].toFixed(4) }));
}
console.log(JSON.stringify(out, null, 2));
