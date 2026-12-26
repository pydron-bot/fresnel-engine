import { readFileSync } from 'node:fs';
const S = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const B = S.builds.filter((b) => b.how === 'built'), sum = (a) => a.reduce((n, x) => n + x, 0), ms = (l) => sum(l.map((b) => b.ms));
console.log('\n#### a key read off the material, without building it');
console.log('errors', B.filter((b) => b.k.startsWith('ERR')).map((b) => b.k).slice(0, 3), 'ms for all keys', sum(B.map((b) => b.kms)).toFixed(0), 'of', ms(B).toFixed(0));
const by = Map.groupBy(B, (b) => b.k);
let wrong = 0; for (const [k, l] of by) { const c = new Set(l.map((b) => b.nm)); if (c.size > 1) { wrong++; if (wrong < 25) console.log(`  one key, ${c.size} codes: ${[...new Set(l.map((b) => `${b.wn}:${b.n || b.mt}/${b.on}/${b.len}`))].slice(0, 6).join('  ')}`); } }
console.log(`keys ${by.size}, of them with more than one code: ${wrong}`);
const codes = Map.groupBy(B, (b) => b.nm); console.log(`codes ${codes.size}, with more than one key: ${[...codes.values()].filter((l) => new Set(l.map((b) => b.k)).size > 1).length}`);
for (const w of new Set(B.map((b) => b.w))) {
  const mine = B.filter((b) => b.w === w), pairs = mine.filter((b) => b.swap); if (!pairs.length) continue;
  const to = new Map(); for (const b of pairs) for (const [n, m, k] of b.swap) { if (!to.has(n)) to.set(n, new Map()); const x = to.get(n); if (!x.has(m)) x.set(m, { mats: new Set(), k }); x.get(m).mats.add(b.mat); }
  const conflict = [...to].filter(([, x]) => x.size > 1);
  const world = new Set([...to].filter(([, x]) => x.size === 1 && [...x.values()][0].mats.size > 1).map(([n]) => n));
  const rest = (b) => b.swap.filter(([n]) => !world.has(n));
  console.log(`world ${w} ${mine[0].wn}: ${mine.length} built ${ms(mine).toFixed(0)} ms, same code in the living world ${pairs.length} (${ms(pairs).toFixed(0)} ms). Things exchanged ${to.size}: the world's own (one for one, in more than one material) ${world.size}, more than one answer ${conflict.length}: ${[...new Set(conflict.map(([, x]) => [...x.values()][0].k))].slice(0, 8).join(', ')}`);
  console.log(`  the world's: ${JSON.stringify(Object.fromEntries([...Map.groupBy([...world].map((n) => [...to.get(n).values()][0].k), (k) => k)].map(([k, l]) => [k, l.length])))}`);
  const only = pairs.filter((b) => !rest(b).length), noShared = pairs.filter((b) => rest(b).length && !rest(b).some(([, , k]) => k.startsWith('shared')));
  const plain = pairs.filter((b) => !b.own);
  console.log(`  nothing but the world's differs: ${only.length} (${ms(only).toFixed(0)} ms); also things of the material's own group: ${noShared.length} (${ms(noShared).toFixed(0)} ms); else ${pairs.length - only.length - noShared.length}. Without nodes of their own: ${plain.length} (${ms(plain).toFixed(0)} ms)`);
  for (const b of pairs.filter((b) => rest(b).length).sort((a, b) => b.ms - a.ms).slice(0, 30)) console.log(`    ${b.ms} ms ${b.n || b.mt}/${b.on} own nodes ${b.own}: ${JSON.stringify(Object.fromEntries([...Map.groupBy(rest(b), (x) => x[2])].map(([k, l]) => [k, l.length])))}`);
  const same = mine.filter((b) => b.nor[0]);
  console.log(`  same code as another in this world: ${same.length} (${ms(same).toFixed(0)} ms): ${[...Map.groupBy(same, (b) => `${b.n || b.mt}/${b.ot}/own${b.own}`)].map(([k, l]) => `${k} x${l.length} ${ms(l).toFixed(0)}ms`).slice(0, 30).join('; ')}`);
}
