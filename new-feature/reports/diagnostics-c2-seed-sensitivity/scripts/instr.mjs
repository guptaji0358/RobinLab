// Scratch-only: add a debug hook to a copy of bandit.js (never the repo copy).
import { readFileSync, writeFileSync } from 'node:fs';
const [,, src, dst] = process.argv;
let t = readFileSync(src, 'utf8');
const a = 'var p = betaSample(s.a, s.b, rng);';
const b = 'var draw = p * w * Math.pow(habit, repeats(opt));';
if (t.split(a).length !== 2 || t.split(b).length !== 2) throw new Error('anchor not unique');
t = t.replace(a, 'var p = betaSample(s.a, s.b, rng); var pRawDbg = p;');
t = t.replace(b, 'var draw = p * w * Math.pow(habit, repeats(opt)); if (global.__dbg) global.__dbg.push({ opt, pRaw: pRawDbg, p, w, rep: repeats(opt), draw });');
writeFileSync(dst, t);
console.log('ok', dst);
