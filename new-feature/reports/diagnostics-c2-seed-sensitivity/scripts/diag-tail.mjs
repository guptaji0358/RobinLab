
// ---- SCRATCH DIAGNOSTIC (not the preregistered harness) ----
function runDbg({ seed, n, ctx, engage, withPriors }) {
  const learner = B.create({ rng: rngFrom(seed * 31 + 7) });
  const env = rngFrom(seed * 97 + 3);
  const eps = [], picks = [], trace = [];
  for (let i = 1; i <= n; i++) {
    let priors;
    if (withPriors && eps.length) priors = priorsWithStep(R.extract(eps, []), ctx, OPTIONS, STEP);
    global.__dbg = [];
    const pick = learner.choose(OPTIONS, ctx, null, priors && Object.keys(priors).length ? priors : undefined);
    const d = global.__dbg; global.__dbg = null;
    const engaged = env() < engage[pick];
    const bw = learner.belief('wave', ctx).mean, bb = learner.belief('blink', ctx).mean;
    learner.observe(engaged ? 1 : -1);
    eps.push(episode(i, pick, engaged, ctx));
    picks.push(pick);
    trace.push({ i, pick, engaged, prior: priors || {}, dw: d[0], db: d[1], meanW: bw, meanB: bb });
  }
  return { picks, trace };
}
const WHICH = process.env.DIAG_SEEDS ? process.env.DIAG_SEEDS.split(',').map(Number) : SEEDS;
const TRACE_SEED = process.env.TRACE_SEED ? Number(process.env.TRACE_SEED) : null;
const out = [];
for (const s of WHICH) {
  const k = runDbg({ seed: s, n: 150, ctx: C, engage: { wave: 0.0, blink: 0.2 }, withPriors: true });
  const c = runDbg({ seed: s, n: 150, ctx: C, engage: { wave: 0.0, blink: 0.2 }, withPriors: false });
  const T = k.trace;
  let tieCnt = 0, negWave = 0, negWaveRep = 0, negWaveRep0 = 0, negAny = 0, wavePosRep = 0;
  for (const r of T) {
    if (r.dw && r.db) {
      if (r.dw.draw === r.db.draw) tieCnt++;
      const ch = r.pick === 'wave' ? r.dw : r.db;
      if (ch.draw < 0) { negAny++; if (ch.opt === 'wave') { negWave++; if (ch.rep > 0) negWaveRep++; else negWaveRep0++; } }
    }
  }
  // first lock-in: first index where the next 10 picks are all wave
  let lock = -1;
  for (let i = 0; i + 10 <= T.length; i++) { if (T.slice(i, i + 10).every((r) => r.pick === 'wave')) { lock = i + 1; break; } }
  const seg = (a, b) => T.slice(a, b).filter((r) => r.pick === 'wave').length;
  const priorW = T.slice(1).map((r) => r.prior.wave).filter((x) => x !== undefined);
  out.push({ seed: s, keptW_100_150: seg(100, 150), ctrlW_100_150: c.trace.slice(100).filter((r) => r.pick === 'wave').length,
    waveByBlock: [seg(0, 50), seg(50, 100), seg(100, 150)], ctrlByBlock: [c.trace.slice(0, 50), c.trace.slice(50, 100), c.trace.slice(100, 150)].map((x) => x.filter((r) => r.pick === 'wave').length),
    firstLockIn10: lock, ties: tieCnt, negChosen: negAny, negWaveChosen: negWave, negWaveRep0, negWaveRepPos: negWaveRep,
    priorWaveValues: [...new Set(priorW)], finalMeanW: +T[T.length - 1].meanW.toFixed(3), finalMeanB: +T[T.length - 1].meanB.toFixed(3) });
  if (TRACE_SEED === s) {
    const lines = T.map((r) => `${r.i}\t${r.pick}\teng=${r.engaged ? 1 : 0}\tprW=${r.prior.wave ?? 0}\tprB=${r.prior.blink ?? 0}\twave(p=${r.dw.pRaw.toFixed(3)},adj=${r.dw.p.toFixed(3)},rep=${r.dw.rep},draw=${r.dw.draw.toFixed(4)})\tblink(p=${r.db.pRaw.toFixed(3)},adj=${r.db.p.toFixed(3)},rep=${r.db.rep},draw=${r.db.draw.toFixed(4)})\tmW=${r.meanW.toFixed(3)} mB=${r.meanB.toFixed(3)}`);
    writeFileSync(process.env.TRACE_OUT, lines.join('\n') + '\n');
  }
}
console.log(JSON.stringify(out));
