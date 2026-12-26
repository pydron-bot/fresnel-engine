// Tables from a dump of the hook.
import { readFileSync } from 'node:fs';
const S = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!S.builds) { console.log('NO DUMP', JSON.stringify(S)); process.exit(1); }
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1] ?? NaN; };
const sum = (a) => a.reduce((n, x) => n + x, 0);
const cal = med(S.cal); const f = (x, n = 1) => (Number.isFinite(x) ? x.toFixed(n) : '-');
console.log(`## ${S.backend}, fixed work ${f(cal, 2)} ms (${S.cal.length} times ${Math.min(...S.cal)}..${Math.max(...S.cal)}), noRecord ${!!S.noRecord}`);
const worlds = [...new Set(S.builds.map((b) => b.w))];
for (const w of worlds) {
  const all = S.builds.filter((b) => b.w === w), built = all.filter((b) => b.how === 'built'), ms = sum(built.map((b) => b.ms));
  const part = (test) => { const l = built.filter(test); return `${l.length} (${f((100 * sum(l.map((b) => b.ms))) / ms, 0)}%)`; };
  const piece = (b) => Math.max(...Object.values(b.t));
  console.log(`\n=== world ${w} ${all[0].wn}: ${all.length} asked, ${built.length} built, ${all.filter((b) => b.how === 'twin').length} twins, ${all.filter((b) => b.how === 'three').length} three's own; ${f(ms, 0)} ms = ${f(ms / cal)} fixed`);
  console.log(`  same code in a living other world: byte ${part((b) => b.raw[1])}, renumbered ${part((b) => b.nor[1])}; only in one gone: byte ${part((b) => !b.raw[1] && b.raw[2])}, renumbered ${part((b) => !b.nor[1] && b.nor[2])}; before in this world: byte ${part((b) => b.raw[0])} renumbered ${part((b) => b.nor[0])}; new code (renumbered) ${part((b) => !sum(b.nor))}`);
  const st = {}; for (const b of built) for (const [k, v] of Object.entries(b.t)) st[k] = (st[k] ?? 0) + v;
  console.log('  stages: ' + Object.entries(st).map(([k, v]) => `${k} ${f((100 * v) / ms, 0)}%`).join(', ') + `; largest stage / build: median ${f(med(built.map((b) => piece(b) / b.ms)), 2)}, for the 20 longest ${f(med([...built].sort((a, b) => b.ms - a.ms).slice(0, 20).map((b) => piece(b) / b.ms)), 2)}; longest build ${f(Math.max(...built.map((b) => b.ms)))} longest stage ${f(Math.max(...built.map(piece)))}`);
  const by = {}; for (const b of built) (by[`${b.sh ? 'S:' : ''}${b.n || '-'}|${b.mt}|${b.ot}`] ??= []).push(b);
  const rows = Object.entries(by).sort((a, b) => sum(b[1].map((x) => x.ms)) - sum(a[1].map((x) => x.ms)));
  for (const [k, l] of rows.slice(0, w === worlds[0] ? 14 : 45)) console.log(`  ${k.padEnd(62).slice(0, 62)} x${String(l.length).padStart(2)} ${f(sum(l.map((b) => b.ms))).padStart(6)} ms med/fixed ${f(med(l.map((b) => b.ms)) / cal, 2)} max/fixed ${f(Math.max(...l.map((b) => b.ms)) / cal, 2)} stage ${f(Math.max(...l.map(piece)) / cal, 2)} | alive byte ${l.filter((b) => b.raw[1]).length} renum ${l.filter((b) => b.nor[1]).length} | here ${l.filter((b) => b.nor[0]).length} | gone ${l.filter((b) => !b.nor[1] && b.nor[2]).length} | new ${l.filter((b) => !sum(b.nor)).length} ${[...new Set(l.map((b) => b.why).filter(Boolean))].slice(0, 2).join(' / ')} [${[...new Set(l.map((b) => b.on))].slice(0, 3).join(',')}]`);
  const sl = S.slices.filter((s) => s.w === w && s.wait);
  if (sl.length) {
    const p = {}; for (const s of sl) for (const [k, v] of Object.entries(s.p)) p[k] = (p[k] ?? 0) + v;
    const t = sum(sl.map((s) => s.ms));
    console.log(`  slices ${sl.length}, ${f(t, 0)} ms: ` + Object.entries(p).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f((100 * v) / t, 0)}%`).join(', ') + `; walk a slice median ${f(med(sl.map((s) => s.p.walk ?? 0)))} max ${f(Math.max(...sl.map((s) => s.p.walk ?? 0)))}; builds a slice ${f(sum(sl.map((s) => s.nb)) / sl.length)}`);
    for (const s of [...sl].sort((a, b) => b.ms - a.ms).slice(0, 12)) console.log(`    ${f(s.ms)} ms (${f(s.ms / cal, 1)} fixed) done ${s.done} built ${S.builds.slice(s.b0, s.b0 + s.nb).filter((b) => b.how === 'built').map((b) => `${b.n || b.mt}:${b.ms}`).join(',')} | ${s.long} | ${JSON.stringify(s.p)} ${JSON.stringify(s.x ?? {})}`);
  }
}
console.log('\n--- what differs between two states of the same code');
for (const [k, v] of Object.entries(S.pairs).slice(0, 60)) console.log(`${k}: ${JSON.stringify(v).slice(0, 900)}`);
