// Fix B pre-registered test (new-feature/reports/m7-fix-b-prereg.md). Filter priors at confidence >= 0.5.
// Run: node scripts/tests/fix-b-threshold.mjs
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
const LEARN = 300, TEST = 50, MIN_CONF = 0.5;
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
function stats(seeds, priorsFor) {
  const d = seeds.map((s) => {
    const priors = priorsFor(learnLessons(s));
    return testPhase(s, Object.keys(priors).length ? priors : undefined) - testPhase(s, undefined);
  });
  const m = d.reduce((a, b) => a + b, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
  return { mean: +m.toFixed(3), sd: +sd.toFixed(3), n: d.length };
}

const baseline = stats(HELD_OUT, (ls) => RT.priorsFor(ls, coarse(C_PRIME), OPTIONS));
const filtered = stats(HELD_OUT, (ls) => RT.priorsFor(ls.filter((l) => l.confidence >= MIN_CONF), coarse(C_PRIME), OPTIONS));
console.log(JSON.stringify({
  preregistration: 'new-feature/reports/m7-fix-b-prereg.md',
  threshold: 0.05,
  minConfidence: MIN_CONF,
  unfilteredBaseline: baseline,
  filteredFixB: filtered,
  pass: filtered.mean >= 0.05,
}, null, 2));
