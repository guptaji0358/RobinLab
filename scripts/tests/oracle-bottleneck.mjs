// M7 Part 2 bottleneck check (new-feature/reports/m7-oracle-prereg.md). Perfect priors vs fresh.
// Run: node scripts/tests/oracle-bottleneck.mjs
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('../root/js/bot/bandit.js');
const E = req('../root/js/bot/experience.js');

const C_PRIME = { scrollBand: 'bottom', idleBand: 'short', visitBand: 'return' };
const OPTIONS = ['wave', 'blink'];
const ENGAGE = { wave: 0.8, blink: 0.2 };
const ORACLE = { wave: 0.2, blink: -0.2 };   // perfect direction, MAX_PRIOR magnitude
const TEST = 50, SEEDS = Array.from({ length: 20 }, (_, i) => 101 + i);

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
function testPhase(seed, priors) {
  const learner = B.create({ rng: rngFrom(seed * 131 + 11) });
  const env = rngFrom(seed * 191 + 5);
  let total = 0;
  for (let i = 1; i <= TEST; i++) {
    const pick = learner.choose(OPTIONS, C_PRIME, null, priors);
    const outcome = env() < ENGAGE[pick] ? 1 : -1;
    learner.observe(outcome);
    total += outcome;
  }
  return total / TEST;
}
const d = SEEDS.map((s) => testPhase(s, ORACLE) - testPhase(s, undefined));
const mean = d.reduce((a, b) => a + b, 0) / d.length;
const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
console.log(JSON.stringify({ oracleGapMeanOutcome: +mean.toFixed(3), sd: +sd.toFixed(3), n: d.length, threshold: 0.05, pass: mean >= 0.05 }, null, 2));
