// node heap.mjs file.heapsnapshot [Class,Class…] : instances of each class, and the shortest strong path from the roots to one of the oldest.
import { readFileSync } from 'node:fs';
const [file, names, base] = process.argv.slice(2);
const load = (f) => { const s = JSON.parse(readFileSync(f, 'utf8')); return s; };
const s = load(file);
const { node_fields: nf, edge_fields: ef, node_types: [nt], edge_types: [et] } = s.snapshot.meta;
const N = nf.length, E = ef.length, n = s.nodes, e = s.edges, str = s.strings;
const iT = nf.indexOf('type'), iN = nf.indexOf('name'), iS = nf.indexOf('self_size'), iC = nf.indexOf('edge_count'), iI = nf.indexOf('id');
const count = n.length / N;
const first = new Uint32Array(count + 1);
for (let i = 0, k = 0; i < count; i++) { first[i] = k; k += n[i * N + iC]; first[i + 1] = k; }
const weak = et.indexOf('weak'), elem = et.indexOf('element'), hidden = et.indexOf('hidden');
const parent = new Int32Array(count).fill(-1), via = new Int32Array(count);
const q = new Uint32Array(count); let h = 0, t = 1; q[0] = 0; parent[0] = 0;
while (h < t) { const a = q[h++]; for (let k = first[a]; k < first[a + 1]; k++) { const ty = e[k * E]; if (ty === weak) continue; const b = e[k * E + 2] / N; if (parent[b] !== -1) continue;
  if (ty !== elem && ty !== hidden && /WeakMap|part of key/.test(str[e[k * E + 1]])) continue; parent[b] = a; via[b] = k; q[t++] = b; } }
const path = (i) => { const out = []; for (let g = 0; i !== 0 && g < 60; g++) { const k = via[i]; const nm = e[k * E] === elem || e[k * E] === hidden ? `[${e[k * E + 1]}]` : str[e[k * E + 1]]; out.unshift(`.${nm} ${str[n[i * N + iN]].slice(0, 50)}`); i = parent[i]; } return out.join('\n      '); };
const by = new Map();
for (let i = 0; i < count; i++) { if (parent[i] === -1) continue; const k = nt[n[i * N]] + ' ' + str[n[i * N + iN]].slice(0, 60); const r = by.get(k) ?? [0, 0]; r[0]++; r[1] += n[i * N + iS]; by.set(k, r); }
if (base) { const other = JSON.parse(readFileSync(base, 'utf8')); console.log('growth by class (count, MB):'); for (const [k, [c, b]] of [...by].map(([k, v]) => { const o = other[k] ?? [0, 0]; return [k, [v[0] - o[0], v[1] - o[1]]]; }).sort((a, b) => b[1][1] - a[1][1]).slice(0, 25)) console.log(`  ${(b / 1048576).toFixed(2).padStart(8)} ${String(c).padStart(8)} ${k}`); }
import('node:fs').then((fs) => fs.writeFileSync(file + '.json', JSON.stringify(Object.fromEntries(by))));
for (const name of names.split(',')) {
  const hits = []; for (let i = 0; i < count; i++) if (parent[i] !== -1 && nt[n[i * N]] === 'object' && str[n[i * N + iN]] === name) hits.push(i);
  hits.sort((a, b) => n[a * N + iI] - n[b * N + iI]);
  console.log(`\n${name}: ${hits.length} reachable`);
  for (const i of hits.slice(0, 2)) console.log('   oldest:\n      ' + path(i));
}
