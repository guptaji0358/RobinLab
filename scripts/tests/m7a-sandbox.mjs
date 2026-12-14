// M7-A sandbox: can a lesson built from the LIVE idle action space (ANIM_*) be stored,
// retrieved, eligible on the live option set, assigned to arms, and judged on a holdout?
// SYNTHETIC VISITOR. Outcomes come from a seeded simulator, not from genuine visitors.
// Nothing here writes to the live site, localStorage, IndexedDB or the repository data.
// Run: node scripts/tests/m7a-sandbox.mjs
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const Bandit = req('../root/js/bot/bandit.js');
const Exp = req('../root/js/bot/experience.js');
const Reflect = req('../root/js/bot/reflect.js');
const Refl = req('../root/js/bot/reflection.js');
const Retrieve = req('../root/js/bot/retrieve.js');
const Validate = req('../root/js/bot/validate.js');

// Live idle pool (bot-companion.js IDLE). Anchor ids (stay, L#, R#) are the wander pool.
const IDLE = ['ANIM_Blink', 'ANIM_Look_Left', 'ANIM_Look_Right', 'ANIM_Head_Tilt', 'ANIM_Eyes_Dart', 'ANIM_Look_Around'];
const WANDER = ['stay', 'L0', 'R0'];
// Simulator: probability that the visitor responds to each idle clip. Only ANIM_Look_Left is
// set high, so a real, learnable option-level effect exists in the sandbox.
const P_RESPOND = { ANIM_Blink: 0.3, ANIM_Look_Left: 0.8, ANIM_Look_Right: 0.3, ANIM_Head_Tilt: 0.3, ANIM_Eyes_Dart: 0.3, ANIM_Look_Around: 0.3 };
const RETURN_CTX = { scrollBand: 'unknown', idleBand: 'unknown', visitBand: 'return' };

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Build one valid v1 episode row exactly as bot-brain.observe would store it (score = raw outcome;
// the live Evaluate judge is skipped, which is a stated simplification).
function makeRow({ visit, t, ctx, option, outcome, repeats }) {
  const exp = Exp.build({
    id: `e${visit}-${t}`, t, context: ctx,
    action: { option, clipKind: option === 'stay' ? 'idle' : 'clip' },
    outcome: { score: outcome, parts: { engagement: outcome, relief: 0, novelty: 0 } },
    evidence: { engaged: outcome > 0, urgencyBefore: 0.5, urgencyAfter: 0.5, repeats },
  });
  return { kind: 'activity', subject: option, outcome, t, visit, exp };
}

// One visit = one choice from the offered set, through the real learner.
function runVisit(ctxState, learner, rng, rows, opts) {
  const { visit, options, priors, ctx, arm, lessons, recent } = opts;
  const pick = learner.choose(options, { returning: visit >= 2 ? 'yes' : 'no' }, undefined, priors);
  const id = learner.lastChoiceId();
  const repeats = recent.filter((x) => x === pick).length;
  recent.push(pick);
  if (recent.length > 3) recent.shift();
  const p = P_RESPOND[pick] ?? 0.3;
  const engaged = rng() < p;
  const outcome = engaged ? 0.5 : -0.5;
  learner.observe(outcome, id);
  const row = makeRow({ visit, t: ctxState.t++, ctx, option: pick, outcome, repeats });
  row.subject = pick; // live rows carry the chosen option as subject (bot-brain.js observe)
  if (arm) { row.arm = arm; row.lessons = lessons; }
  rows.push(row);
  return pick;
}

function summariseLessons(lessons) {
  return lessons.map((l) => ({ key: l.key, rule: l.rule, option: l.option, polarity: l.polarity,
    status: l.status, support: l.support, confidence: l.confidence }));
}

// ---- Phase A: generation from the live idle action space (no lessons yet) ----
function phaseA(seed, visits) {
  const rng = mulberry32(seed);
  const learner = Bandit.create({ rng });
  const rows = [];
  const ctxState = { t: 1000 };
  const recent = [];
  for (let v = 1; v <= visits; v++) {
    const ctx = v >= 2 ? RETURN_CTX : { ...RETURN_CTX, visitBand: 'first' };
    runVisit(ctxState, learner, rng, rows, { visit: v, options: IDLE, priors: undefined, ctx, recent });
  }
  return { learner, rows, rng };
}

const results = { synthetic: true, seeds: {} };

for (const seed of [7, 42, 2026]) {
  const out = {};
  // Phase A: 80 visits of live-action episodes.
  const A = phaseA(seed, 80);
  const lessons = Reflect.extract(A.rows, []);
  out.A_generation = {
    rows: A.rows.length,
    distinctVisits: new Set(A.rows.map((r) => r.visit)).size,
    lessonsGenerated: summariseLessons(lessons),
  };

  // Negative: the same episodes limited to 4 distinct return visits should give no lesson.
  const four = A.rows.filter((r) => r.visit <= 4);
  out.A_negative_4visits = { lessons: Reflect.extract(four, []).length,
    review: Refl.review(four, []).summary };

  // Evidence gate on the candidates from the full set, recomputed from rows.
  const rev = Refl.review(A.rows, []);
  out.A_review_store = rev.summary;

  // Persistence: serialise the lesson store and the learner, restore both (no IndexedDB here).
  const storedJSON = JSON.stringify(lessons.filter((l) => l.status === 'hypothesis'));
  const stored = JSON.parse(storedJSON);
  const learnerJSON = JSON.stringify(A.learner.toJSON());
  const learner2 = Bandit.create({ rng: mulberry32(seed + 1) });
  learner2.fromJSON(JSON.parse(learnerJSON));
  out.B_persistence = { storedCount: stored.length, roundTripEqual: JSON.stringify(stored) === storedJSON };

  // Retrieval and option-membership eligibility.
  out.C_retrieval = {
    liveIdleSet: Retrieve.appliedLessons(stored, RETURN_CTX, IDLE),
    liveWanderSet: Retrieve.appliedLessons(stored, RETURN_CTX, WANDER),
    firstVisitSet: Retrieve.appliedLessons(stored, { ...RETURN_CTX, visitBand: 'first' }, IDLE),
    priorsIdle: Retrieve.priorsFor(stored, RETURN_CTX, IDLE),
  };

  // Phase C: holdout on 300 live-action visits with the restored learner and stored lessons.
  // Treatment uses priors, control skips them (validate.js assignArm, seeded rng).
  const rng = mulberry32(seed + 99);
  const rows = [];
  const ctxState = { t: 5000 };
  const recent = [];
  const learner = learner2;
  const HOLDOUT_VISITS = Number(process.env.HOLDOUT_VISITS) || 300;
  for (let v = 1; v <= HOLDOUT_VISITS; v++) {
    // One lesson per visit (M7 rule, mirrors bot-brain.js choose): pick one eligible lesson at random.
    const eligible = Retrieve.appliedLessons(stored, RETURN_CTX, IDLE);
    const tested = eligible.length ? eligible[Math.min(eligible.length - 1, Math.floor(rng() * eligible.length))] : null;
    const applied = tested ? [tested] : [];
    const arm = applied.length ? Validate.assignArm(rng) : null;
    const priors = arm !== 'control' ? Retrieve.priorsFor(stored.filter((l) => l.key === tested), RETURN_CTX, IDLE) : undefined;
    runVisit(ctxState, learner, rng, rows, { visit: 100 + v, options: IDLE,
      priors: priors && Object.keys(priors).length ? priors : undefined,
      ctx: RETURN_CTX, arm, lessons: arm ? applied : null, recent });
  }
  const judged = Validate.validate(rows, stored);
  out.D_holdout = {
    arms: { treatment: rows.filter((r) => r.arm === 'treatment').length, control: rows.filter((r) => r.arm === 'control').length },
    decisions: judged.map((l) => ({ key: l.key, status: l.status, trial: l.trial })),
    meanOutcome: {
      treatment: meanOf(rows.filter((r) => r.arm === 'treatment')),
      control: meanOf(rows.filter((r) => r.arm === 'control')),
    },
    lookLeftPickRate: {
      treatment: rateOf(rows.filter((r) => r.arm === 'treatment'), 'ANIM_Look_Left'),
      control: rateOf(rows.filter((r) => r.arm === 'control'), 'ANIM_Look_Left'),
    },
  };
  results.seeds[seed] = out;
}

function meanOf(rs) { return rs.length ? +(rs.reduce((a, r) => a + r.outcome, 0) / rs.length).toFixed(3) : null; }
function rateOf(rs, opt) { return rs.length ? +(rs.filter((r) => r.subject === opt).length / rs.length).toFixed(3) : null; }

console.log(JSON.stringify(results, null, 2));
