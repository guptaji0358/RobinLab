import fs from 'node:fs';
let src = fs.readFileSync(process.argv[2], 'utf8');
const k = "kept += run({ seed: s, n: 150, ctx: C, engage, withPriors: true }).slice(100).filter((p) => p === 'wave').length;";
const c = "ctrl += run({ seed: s, n: 150, ctx: C, engage, withPriors: false }).slice(100).filter((p) => p === 'wave').length;";
if (!src.includes(k) || !src.includes(c)) throw new Error('anchor');
src = src.replace(k, "const kp = run({ seed: s, n: 150, ctx: C, engage, withPriors: true }).slice(100); const kw = kp.filter((p) => p === 'wave').length; kept += kw; if (engage.wave === 0) PS.push({seed: s, keptWave: kw});")
  .replace(c, "const cp = run({ seed: s, n: 150, ctx: C, engage, withPriors: false }).slice(100); const cw = cp.filter((p) => p === 'wave').length; ctrl += cw; if (engage.wave === 0) PS[PS.length-1].ctrlWave = cw;")
  .replace("function arm(engage) {", "const PS = [];\nfunction arm(engage) {");
src = src.replace("const failed = arm(", "const failed = arm(").replace("console.log(JSON.stringify({", "fs.writeFileSync(process.env.PS_OUT, JSON.stringify(PS));\nconsole.log(JSON.stringify({");
src = "import fs from 'node:fs';\n" + src;
fs.writeFileSync(process.argv[3], src);
