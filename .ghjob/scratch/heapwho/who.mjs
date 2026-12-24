// node who.mjs before.heapsnapshot after.heapsnapshot : which holders' memory grew, by the shortest strong path that leads to it.
import { readFileSync } from 'node:fs';
function read(file) {
  const s = JSON.parse(readFileSync(file, 'utf8'));
  const { node_fields: nf, edge_fields: ef, node_types: [nt], edge_types: [et] } = s.snapshot.meta;
  const N = nf.length, E = ef.length, n = s.nodes, e = s.edges, str = s.strings, count = n.length / N;
  const iT = nf.indexOf('type'), iN = nf.indexOf('name'), iS = nf.indexOf('self_size'), iC = nf.indexOf('edge_count');
  const first = new Uint32Array(count + 1);
  for (let i = 0, k = 0; i < count; i++) { k += n[i * N + iC]; first[i + 1] = k; }
  const weak = et.indexOf('weak'), elem = et.indexOf('element'), hidden = et.indexOf('hidden');
  const parent = new Int32Array(count).fill(-1), via = new Int32Array(count), q = new Uint32Array(count);
  let h = 0, t = 1; parent[0] = 0;
  while (h < t) { const a = q[h++]; for (let k = first[a]; k < first[a + 1]; k++) {
    const ty = e[k * E]; if (ty === weak) continue; const b = e[k * E + 2] / N; if (parent[b] !== -1) continue;
    if (ty !== elem && ty !== hidden && /WeakMap|part of key/.test(str[e[k * E + 1]])) continue; parent[b] = a; via[b] = k; q[t++] = b; } }
  const name = (i) => str[n[i * N + iN]].slice(0, 44);
  const step = (i) => { const k = via[i], ty = e[k * E]; return (ty === elem || ty === hidden ? '[]' : '.' + str[e[k * E + 1]].slice(0, 40)) + ' ' + name(i); };
  const path = (i) => { const out = []; for (let g = 0; i !== 0 && g < 80; g++) { out.unshift(step(i)); i = parent[i]; } return out; };
  const groups = new Map();
  for (let i = 0; i < count; i++) { if (parent[i] === -1 || n[i * N + iS] < 2048) continue;
    const p = path(i), key = p.map((x) => x.replace(/@?\d+/g, '#')).slice(-14).join(' > ');
    const g = groups.get(key) ?? { bytes: 0, count: 0, path: p }; g.bytes += n[i * N + iS]; g.count++; groups.set(key, g); }
  return groups;
}
const [a, b] = process.argv.slice(2).map(read);
const grown = [...b].map(([k, g]) => ({ ...g, more: g.bytes - (a.get(k)?.bytes ?? 0), was: a.get(k)?.count ?? 0 })).filter((g) => g.more > 0).sort((x, y) => y.more - x.more);
console.log('grew in all', (grown.reduce((v, g) => v + g.more, 0) / 1e6).toFixed(1), 'MB in', grown.length, 'groups');
for (const g of grown.slice(0, 14)) console.log(`\n+${(g.more / 1e6).toFixed(2)} MB, ${g.was} -> ${g.count}\n   ${g.path.join('\n   ')}`);
