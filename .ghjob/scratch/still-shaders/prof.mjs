// Where a shader build's time goes: a CPU profile, only samples under a node builder's build().
import { readFileSync } from 'node:fs';
const P = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const nodes = new Map(P.nodes.map((n) => [n.id, n])); for (const n of P.nodes) for (const c of n.children ?? []) nodes.get(c).up = n.id;
const name = (n) => `${n.callFrame.functionName || '(anon)'}:${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
const self = new Map(), incl = new Map(); let total = 0, build = 0, all = 0, gcIn = 0;
const under = new Map();
const isBuild = (n) => { if (under.has(n.id)) return under.get(n.id); const f = n.callFrame.functionName; const up = n.up ? nodes.get(n.up) : null; const r = f === 'getForRender' || (up ? isBuild(up) : false); under.set(n.id, r); return r; };
let lastBuild = false;
for (let i = 0; i < P.samples.length; i++) {
  const n = nodes.get(P.samples[i]), dt = P.timeDeltas[i + 1] ?? 0; all += dt;
  const f = n.callFrame.functionName;
  if (f === '(garbage collector)') { if (lastBuild) gcIn += dt; continue; }
  if (f === '(idle)' || f === '(program)') { continue; }
  lastBuild = isBuild(n); if (!lastBuild) continue;
  build += dt;
  self.set(name(n), (self.get(name(n)) ?? 0) + dt);
  const seen = new Set(); for (let x = n; x && isBuild(x); x = x.up ? nodes.get(x.up) : null) { const k = name(x); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + dt); } }
}
const f = (us) => (us / 1000).toFixed(0);
console.log(`profile ${f(all)} ms, under getForRender ${f(build)} ms, garbage collection right after ${f(gcIn)} ms`);
console.log('SELF'); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 55)) console.log(`  ${f(v).padStart(6)} ms ${(100 * v / build).toFixed(1).padStart(5)}%  ${k}`);
console.log('WITH WHAT THEY CALL'); for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 90)) console.log(`  ${f(v).padStart(6)} ms ${(100 * v / build).toFixed(1).padStart(5)}%  ${k}`);
