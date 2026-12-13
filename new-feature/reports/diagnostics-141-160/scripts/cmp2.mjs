import fs from 'node:fs';
const d = process.argv[2];
for (const tag of ['141', '1']) {
  const b = JSON.parse(fs.readFileSync(`${d}/out/picks-${tag}-base.json`, 'utf8'));
  const c = JSON.parse(fs.readFileSync(`${d}/out/picks-${tag}-cand.json`, 'utf8'));
  const toArr = (s) => s.match(/wave|blink/g);
  let identicalRows = 0, rowsWithDiff = 0, choicesDiff = 0, totalChoices = 0, identicalSeeds = 0;
  const perSeed = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i].seed !== c[i].seed || b[i].arm !== c[i].arm) throw new Error('order mismatch');
    const pb = toArr(b[i].picks), pc = toArr(c[i].picks);
    if (pb.length !== 300 || pc.length !== 300) throw new Error(`length ${pb.length} ${pc.length}`);
    let n = 0; for (let j = 0; j < 300; j++) { totalChoices++; if (pb[j] !== pc[j]) { n++; } }
    choicesDiff += n; if (n) rowsWithDiff++; else identicalRows++;
    perSeed.push(`${b[i].seed} ${b[i].arm.padEnd(7)} wave(base)=${pb.filter(x=>x==='wave').length} wave(cand)=${pc.filter(x=>x==='wave').length} diff=${n}`);
  }
  console.log(`== seeds ${tag}: arm-rows=${b.length} identicalRows=${identicalRows} rowsWithDiff=${rowsWithDiff} choicesDiff=${choicesDiff}/${totalChoices}`);
  console.log(perSeed.slice(0, 6).join('\n'), '...');
}
