// Experiment C follow-up (new-feature/reports/exp-c-followup-prereg.md). Real modules, headless, seeded.
// Same design as the C arm of experiment-ac.mjs, on held-out seeds 41-60.
// Run: node scripts/tests/experiment-c-followup.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');
const R = req('../root/js/bot/reflect.js');
const RT = req('../root/js/bot/retrieve.js');

const C = { scrollBand: 'top', idleBand: 'short', visitBand: 'return' };
const OPTIONS = ['wave', 'blink'];
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 41);   // 41-60, pre-registered
const LEARN = 100;
const MEASURE = 50;
const PASS_REDUCTION = 0.80;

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

function episode(visit, pick, engaged) {
  const outcome = engaged ? 1 : -1;
  return { visit, pick, outcome, exp: E.build({
    id: `v${visit}`, t: visit,
    context: { scrollBand: C.scrollBand, idleBand: C.idleBand, visitBand: C.visitBand },
    action: { option: pick, clipKind: 'clip' },
    outcome: { score: outcome, parts: { engagement: outcome, relief: 0, novelty: engaged ? 0.5 : 0 } },
    evidence: { engaged, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 },
  }) };
}

// priorsMode 'lessons': priors from extract(episodes so far) each activity. 'none': no priors.
function run({ seed, engage, priorsMode }) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const eps = [];
  const picks = [];
  const total = LEARN + MEASURE;
  for (let i = 1; i <= total; i++) {
    let priors;
    if (priorsMode === 'lessons' && eps.length) priors = RT.priorsFor(R.extract(eps, []), C, OPTIONS);
    const pick = learner.choose(OPTIONS, C, null, priors && Object.keys(priors).length ? priors : undefined);
    const engaged = env() < engage[pick];
    learner.observe(engaged ? 1 : -1);
    eps.push(episode(i, pick, engaged));
    picks.push(pick);
  }
  return picks.slice(LEARN);   // measured phase only
}

function arm(engage) {
  let kept = 0, control = 0, keptTotal = 0, controlTotal = 0;
  for (const s of SEEDS) {
    const kp = run({ seed: s, engage, priorsMode: 'lessons' });
    const cp = run({ seed: s, engage, priorsMode: 'none' });
    kept += kp.filter((p) => p === 'wave').length;
    control += cp.filter((p) => p === 'wave').length;
    keptTotal += kp.length; controlTotal += cp.length;
  }
  return { keptWaveRepeats: kept, controlWaveRepeats: control, keptTotal, controlTotal,
    keptWaveShare: +(kept / keptTotal).toFixed(3), controlWaveShare: +(control / controlTotal).toFixed(3) };
}

const failed = arm({ wave: 0.0, blink: 0.2 });   // injected failure: wave always disengages in C
const reduction = failed.controlWaveRepeats === 0 ? NaN : 1 - failed.keptWaveRepeats / failed.controlWaveRepeats;
const good = arm({ wave: 0.8, blink: 0.2 });      // refutation: wave is actually good
const result = {
  preregistration: 'new-feature/reports/exp-c-followup-prereg.md',
  seeds: '41-60',
  primary: { ...failed, repeatReduction: +reduction.toFixed(3), threshold: PASS_REDUCTION, pass: reduction >= PASS_REDUCTION },
  refutation: { ...good, pass: good.keptWaveShare >= good.controlWaveShare - 0.10 },
};
console.log(JSON.stringify(result, null, 2));
