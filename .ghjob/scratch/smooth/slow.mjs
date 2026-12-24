// slow.mjs <file.cpuprofile> [ms=30] [most=60]: every busy stretch longer than that, and what it was spent on.
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2])), MS = +(process.argv[3] ?? 30), MOST = +(process.argv[4] ?? 60);
const by = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const name = (id) => { const f = by.get(id).callFrame; return `${f.functionName || '(anonymous)'}@${f.url.split('/').pop().replace(/-[\w-]{8}\.js.*/, '')}:${f.lineNumber + 1}`; };
const stackOf = new Map();
const stack = (id) => { let s = stackOf.get(id); if (!s) { s = []; for (let n = id; n !== undefined; n = parent.get(n)) s.unshift(n); stackOf.set(id, s); } return s; };
// A task: samples in a row whose outermost call is the same kind of node, with no idle or program time over 0.4 ms between.
const tasks = []; let cur = null, t = p.startTime;
for (let i = 0; i < p.samples.length; i++) {
  t += p.timeDeltas[i]; const dt = p.timeDeltas[i + 1] ?? 0, id = p.samples[i], f = by.get(id).callFrame.functionName;
  if (f === '(idle)' || f === '(program)' || f === '(root)') { if (cur) { cur.gap += dt; if (f !== '(program)' || cur.gap > 400) { tasks.push(cur); cur = null; } } continue; }
  if (!cur) cur = { at: t, ms: 0, s: [], gap: 0 };
  cur.gap = 0; cur.ms += dt / 1000; cur.s.push([id, dt / 1000]);
}
if (cur) tasks.push(cur);
const long = tasks.filter((x) => x.ms >= MS).sort((a, b) => b.ms - a.ms);
console.log(`${tasks.length} tasks, ${long.length} over ${MS} ms`);
for (const k of long.slice(0, MOST)) {
  const inc = new Map();
  for (const [id, ms] of k.s) for (const n of stack(id)) inc.set(n, (inc.get(n) ?? 0) + ms);
  const kids = (n) => (by.get(n).children ?? []).filter((c) => inc.has(c)).sort((a, b) => inc.get(b) - inc.get(a));
  let at = p.nodes[0].id; const path = [];
  for (;;) { const c = kids(at); if (!c.length || inc.get(c[0]) < 0.55 * inc.get(at)) break; at = c[0]; path.push(name(at)); }
  const self = new Map(); for (const [id, ms] of k.s) self.set(name(id), (self.get(name(id)) ?? 0) + ms);
  console.log(`\n${k.ms.toFixed(0)} ms at ${((k.at - p.startTime) / 1e6).toFixed(1)} s: ${path.slice(-9).join(' > ')}`);
  console.log('   then: ' + kids(at).slice(0, 7).map((c) => `${inc.get(c).toFixed(0)} ${name(c)}`).join(', '));
  console.log('   self: ' + [...self].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, ms]) => `${ms.toFixed(0)} ${n}`).join(', '));
}
