import fs from 'node:fs';
const src = fs.readFileSync(process.argv[2], 'utf8');
const a = "const k = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'lessons' }).outs;";
const b = "const c = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'none' }).outs;";
if (!src.includes(a) || !src.includes(b)) throw new Error('anchor not found');
let out = src.replace(a, "const kr = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'lessons' }); const k = kr.outs; PICKS.push({ seed: s, arm: 'kept', picks: kr.picks.join('') });")
  .replace(b, "const cr = run({ seed: s, n: 300, ctx: C, engage: ENGAGE_A, priorsMode: 'none' }); const c = cr.outs; PICKS.push({ seed: s, arm: 'cleared', picks: cr.picks.join('') });");
out = out.replace("const aKept = [], aCleared = [];", "const aKept = [], aCleared = []; const PICKS = [];");
out = out.replace("console.log(JSON.stringify(out, null, 2));", "fs.writeFileSync(process.env.PICK_OUT, JSON.stringify(PICKS));\nconsole.log(JSON.stringify(out, null, 2));");
out = out.replace("import { createRequire } from 'node:module';", "import { createRequire } from 'node:module';\nimport fs from 'node:fs';");
fs.writeFileSync(process.argv[3], out);
