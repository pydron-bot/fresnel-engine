import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f)));
const A = new Map(a.map((x) => [x[0], x])), B = new Map(b.map((x) => [x[0], x]));
const only = (P, Q) => [...P.values()].filter((x) => !Q.has(x[0]));
const oa = only(A, B), ob = only(B, A);
console.log(`SHADERS main ${A.size}, here ${B.size}; only on main ${oa.length}, only here ${ob.length}`);
for (const [n, l, o] of [['main', oa, ob], ['here', ob, oa]]) for (const x of l.slice(0, 12)) {
  const L = x[2].split('\n'); let best = null; for (const y of o) { const Y = new Set(y[2].split('\n')); const d = L.filter((q) => !Y.has(q)); if (!best || d.length < best.length) best = d; }
  console.log(`  only ${n} (${L.length} lines):`, (best ?? L).slice(0, 5).join(' // ').slice(0, 500));
}
process.exit(oa.length || ob.length ? 1 : 0);
