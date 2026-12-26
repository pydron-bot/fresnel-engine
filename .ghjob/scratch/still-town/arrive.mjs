import { readFileSync } from 'node:fs';
const { frames: F, steps: S, bursts: B, copies: K } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const mb = (b) => (b / 1048576).toFixed(2);
const line = (o) => Object.entries(o).filter(([k]) => !['bindGroup', 'workDone'].includes(k)).map(([k, [n, b]]) => b ? `${k} ${n}/${mb(b)}` : `${k} ${n}`).join(', ');
console.log('== every picture copied: ms in the call, source, size, compiles in line, world, progress');
for (const k of K) console.log('  ' + k.join(' '));
const un = S.reduce((n, s) => n + s.list.filter((l) => /unseen canvas/.test(l)).length, 0);
console.log(`unseen canvases made: ${un}; steps ${S.length}; shader-step targets made ${S.reduce((n, s) => n + (s.ops.targetTex?.[0] ?? 0), 0)}, ${mb(S.reduce((n, s) => n + (s.ops.targetTex?.[1] ?? 0), 0))} MB; empty steps with passes ${S.filter((s) => s.ops.pass && !s.ops.draw && !s.ops.pipeAsync).length}; passes ${S.reduce((n, s) => n + (s.ops.pass?.[0] ?? 0), 0)}, submits ${S.reduce((n, s) => n + (s.ops.submit?.[0] ?? 0), 0)}`);
console.log(`longest steps: ${[...S].sort((a, b) => b.ms - a.ms).slice(0, 14).map((s) => `${s.ms} ${s.what}${s.ops.copyImage ? ' (copy)' : ''}`).join('; ')}`);
console.log('\n== destroys, big bursts with who');
const kn = (b) => (b.ops.killTex?.[0] ?? 0) + (b.ops.killBuf?.[0] ?? 0), kb = (b) => (b.ops.killTex?.[1] ?? 0) + (b.ops.killBuf?.[1] ?? 0);
for (const b of B.filter((b) => kn(b) > 100 || kb(b) > 5e6)) console.log(`f${b.frame} t${b.t} ${b.map} ${b.next ?? '-'} ${line(b.ops)}\n   ${(b.by ?? []).join('\n   ').slice(0, 1800)}`);
const o = F.findIndex((f) => f.map !== 'city');
console.log('\n== the first frames over there');
for (const f of F.slice(o - 3, o + 8)) console.log(`#${f.i} dt ${f.dt} ${f.map} ${line(f.play)}\n   ${f.big.filter((b) => b[3] === 'play').map((b) => `${b[0]} ${mb(b[1])} ${b[2]}`).join('; ').slice(0, 1800)}`);
const big = F.slice(o, o + 4).flatMap((f) => f.big).filter((b) => b[3] === 'play' && b[0] === 'createTexture'); const seen = new Set();
for (const b of big) { const k = b[4].slice(5, 24).join(' < '); if (!seen.has(k)) { seen.add(k); console.log('  who:', b[2], k.slice(0, 1100)); } }
