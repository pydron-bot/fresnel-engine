import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const P = (...a) => console.log(...a);
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
P(`\n##### ${d.backend} ${d.map} ${d.tier} lt=${d.lt} parallel=${d.parallel} isolated=${d.isolated}`, JSON.stringify(d.boot.notes));
P(d.boot.steps.filter((s) => s.ms > 200).map((s) => `${s.step.trim()} ${Math.round(s.ms)}`).join('; '));
P('-- buckets (self ms, calls, inclusive ms)');
for (const [k, v] of Object.entries(d.buckets).sort((a, b) => b[1].self - a[1].self).slice(0, 40)) P(`${v.self.toFixed(0).padStart(8)} ${String(v.n).padStart(8)} ${v.incl.toFixed(0).padStart(8)}  ${k}`);
P('-- record frames:', d.frames.length, 'ms', sum(d.frames, (f) => f.ms).toFixed(0), 'with no build', d.frames.filter((f) => !f.builds).length, 'again ms', sum(d.frames, (f) => f.againMs).toFixed(0));
P(d.frames.map((f) => `${f.ms.toFixed(0)}/${f.builds}/${f.againMs.toFixed(0)}`).join(' '));
const B = d.builds, m = (l) => `${l.length} builds ${sum(l, (x) => x.ms).toFixed(0)} ms`;
const R = B.filter((x) => !x.compute);
P('-- all', m(B), '; render', m(R), '; compute', m(B.filter((x) => x.compute)), '; made', sum(B, (x) => x.made), 'used', sum(B, (x) => x.used), '; chars', sum(B, (x) => x.lv + x.lf));
const st = {}; for (const x of B) for (const [k, v] of Object.entries(x.st)) st[k] = (st[k] ?? 0) + v;
P('stages', JSON.stringify(Object.fromEntries(Object.entries(st).map(([k, v]) => [k, Math.round(v)]))));
const group = (l, f) => { const g = new Map(); for (const x of l) { const k = f(x); (g.get(k) ?? (g.set(k, []), g.get(k))).push(x); } return g; };
const rep = (name, f) => { const g = group(R, f); const again = [...g.values()].flatMap((l) => l.slice(1)); P(`distinct ${name}: ${g.size}; repeats ${m(again)}`); return g; };
rep('raw code', (x) => `${x.rv},${x.rf}`); rep('raw vertex', (x) => x.rv); rep('raw fragment', (x) => x.rf);
const byCode = rep('code but for names and counts', (x) => `${x.nv},${x.nf}`); rep('vertex, same rule', (x) => x.nv); rep('fragment, same rule', (x) => x.nf);
rep('material', (x) => x.mat + ':' + x.src); rep('material + pass context', (x) => `${x.mat}:${x.src}:${x.ctx}:${x.side}`);
P('-- repeats of a code already built: what kept three from finding it');
const why = new Map();
for (const l of byCode.values()) for (let i = 1; i < l.length; i++) {
  const x = l[i]; let best = null;
  for (const y of l.slice(0, i)) { const w = []; for (const [k, n] of [['mat', 'material'], ['src', 'source material'], ['ctx', 'pass context'], ['prog', 'node ids'], ['props', 'material settings'], ['geo', 'geometry attributes'], ['recv', 'receiveShadow'], ['dyn', 'lights/env/fog key'], ['clip', 'clipping']]) if (x[k] !== y[k]) w.push(n); if ((x.otype === 'InstancedMesh' || x.count > 1) && x.obj !== y.obj) w.push('instanced: mesh id'); if (!best || w.length < best.length) best = w; }
  const k = best.join(' + ') || 'nothing seen'; const e = why.get(k) ?? { n: 0, ms: 0, ex: new Map() }; e.n++; e.ms += x.ms; const ex = `${x.sname || x.mname}@${x.oname}${x.shadow ? ' (shadow)' : ''}`; e.ex.set(ex, (e.ex.get(ex) ?? 0) + 1); why.set(k, e);
}
for (const [k, e] of [...why].sort((a, b) => b[1].ms - a[1].ms).slice(0, 18)) P(`${e.ms.toFixed(0).padStart(7)} ms ${String(e.n).padStart(5)}  ${k}   e.g. ${[...e.ex].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n} x${c}`).join(', ')}`);
P('-- by pass'); for (const [k, l] of [...group(R, (x) => `${x.shadow ? 'shadow ' : ''}${x.cam} ctx${x.ctx} ${x.pass} mrt[${x.mrt}]`)].sort((a, b) => sum(b[1], (x) => x.ms) - sum(a[1], (x) => x.ms)).slice(0, 16)) P(`${m(l).padEnd(24)} materials ${new Set(l.map((x) => x.mat + ':' + x.src)).size} codes ${new Set(l.map((x) => x.nv + ',' + x.nf)).size}  made/used ${(sum(l, (x) => x.made) / sum(l, (x) => x.used)).toFixed(2)}  ${k}`);
P('-- by object kind'); for (const [k, l] of group(R, (x) => `${x.otype}${x.colour ? ' +colour' : ''}`)) P(`${m(l)}  ${k}`);
P('-- materials built most'); for (const [, l] of [...group(R, (x) => x.mat + ':' + x.src)].sort((a, b) => sum(b[1], (x) => x.ms) - sum(a[1], (x) => x.ms)).slice(0, 30)) P(`${m(l).padEnd(24)} codes ${new Set(l.map((x) => x.nv + ',' + x.nf)).size} frag ${new Set(l.map((x) => x.nf)).size} ctx ${new Set(l.map((x) => x.ctx)).size} meshes ${new Set(l.map((x) => x.obj)).size}  ${l[0].sname || l[0].mname} (${l[0].mtype}) @${l[0].oname} made ${l[0].made} used ${l[0].used}`);
P('-- same name, other material objects'); for (const [k, l] of [...group(R, (x) => x.sname || x.mname)].sort((a, b) => sum(b[1], (x) => x.ms) - sum(a[1], (x) => x.ms)).slice(0, 20)) P(`${m(l).padEnd(24)} materials ${new Set(l.map((x) => x.mat + ':' + x.src)).size} codes ${new Set(l.map((x) => x.nv + ',' + x.nf)).size}  ${k}`);
if (d.fns.length) { P('-- TSL functions by nodes they made themselves (calls, builds, copies of the function, nodes incl, ms incl)'); for (const f of d.fns.sort((a, b) => b.selfMade - a.selfMade).slice(0, 45)) P(`${String(f.selfMade).padStart(8)} self ${String(f.made).padStart(8)} incl ${String(f.calls).padStart(6)} calls ${String(f.builds).padStart(4)} builds ${String(f.fs).padStart(4)} fns ${f.ms.toFixed(0).padStart(6)} ms ${f.layout ? 'L' : ' '} ${f.k.slice(0, 150)}`); }
