// Option A pre-registered test (new-feature/reports/m7-option-a-prereg.md).
// Run: node scripts/tests/option-a-polarity.mjs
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
const LEARN = 300, TEST = 50, STEP = 0.1, MAX_PRIOR = 0.2;
const HELD_OUT = Array.from({ length: 20 }, (_, i) => 101 + i);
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
  return { visit, pick, outcome };
}
// Learning phase episodes, kept as raw (option, outcome) pairs for Option A.
function learnEpisodes(seed) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const rows = [];
  for (let i = 1; i <= LEARN; i++) rows.push(activity(learner, coarse(C), env, i, undefined));
  return rows;
}
// Option A priors: polarity = sign of the option's mean outcome; confidence = share of visits agreeing.
function priorsOptionA(rows) {
  const out = {};
  OPTIONS.forEach((opt) => {
    const xs = rows.filter((r) => r.pick === opt).map((r) => r.outcome);
    if (!xs.length) return;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    if (mean === 0) return;
    const polarity = mean > 0 ? 1 : -1;
    const agree = xs.filter((x) => Math.sign(x) === polarity).length / xs.length;
    const d = Math.max(-MAX_PRIOR, Math.min(MAX_PRIOR, polarity * agree * STEP));
    out[opt] = d;
  });
  return out;
}
function testPhase(seed, priors) {
  const learner = B.create({ rng: rngFrom(seed * 131 + 11) });
  const env = rngFrom(seed * 191 + 5);
  let total = 0;
  for (let i = 1; i <= TEST; i++) total += activity(learner, C_PRIME, env, i, priors).outcome;
  return total / TEST;
}
function stats(seeds, priorsFor) {
  const d = seeds.map((s) => {
    const priors = priorsFor(s);
    return testPhase(s, Object.keys(priors).length ? priors : undefined) - testPhase(s, undefined);
  });
  const m = d.reduce((a, b) => a + b, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
  return { mean: +m.toFixed(3), sd: +sd.toFixed(3), n: d.length };
}

const optionA = stats(HELD_OUT, (s) => priorsOptionA(learnEpisodes(s)));
const baseline = stats(HELD_OUT, (s) => {
  const lessons = R.extract(learnEpisodes(s).map((r, i) => ({ visit: r.visit, exp: E.build({
    id: `v${r.visit}`, t: r.visit,
    context: { scrollBand: 'unknown', idleBand: 'short', visitBand: 'return' },
    action: { option: r.pick, clipKind: 'clip' },
    outcome: { score: r.outcome, parts: { engagement: r.outcome, relief: 0, novelty: r.outcome > 0 ? 0.5 : 0 } },
    evidence: { engaged: r.outcome > 0, urgencyBefore: 0.5, urgencyAfter: 0.4, repeats: 0 },
  }) })), []);
  return RT.priorsFor(lessons, coarse(C_PRIME), OPTIONS);
});
console.log(JSON.stringify({
  preregistration: 'new-feature/reports/m7-option-a-prereg.md',
  threshold: 0.05,
  optionA: optionA,
  rulePriorsBaseline: baseline,
  pass: optionA.mean >= 0.05,
  samplePriorsSeed101: priorsOptionA(learnEpisodes(101)),
}, null, 2));
