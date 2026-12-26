// Reads frames.json and prints what each frame handed over.
import { readFileSync } from 'node:fs';
const F = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const mb = (b) => (b / 1048576).toFixed(2);
const get = (f, w, k) => f[w][k] ?? [0, 0];
const T0 = F[0]?.t ?? 0;
const line = (f, w) => Object.entries(f[w]).filter(([k]) => !['bindGroup', 'workDone'].includes(k)).map(([k, [n, b]]) => b ? `${k} ${n}/${k === 'draw' ? Math.round(b) + 'tri' : k === 'module' ? Math.round(b / 1024) + 'KB' : mb(b) + 'MB'}` : `${k} ${n}`).join(', ');
const where = (f) => `#${f.i} ${((f.t - T0) / 1000).toFixed(1)}s dt ${f.dt} ${f.map} ${f.x},${f.z} ${f.v}km/h next ${f.next ?? '-'} ${f.prog}`;
const stackOf = (s) => s.slice(0, 16).join(' < ');
console.log(`frames ${F.length}, ${((F.at(-1).t - T0) / 1000).toFixed(1)} s`);
// 1. the totals by phase
const ph = (f) => f.map !== 'city' ? 'over' : f.next === 'ready' ? 'ready' : f.next === 'preparing' ? (f.prog < 0.4 ? 'boot' : f.prog < 0.7 ? 'shaders' : 'draws') : 'before';
const tot = {};
for (const f of F) for (const w of ['play', 'behind']) for (const [k, [n, b]] of Object.entries(f[w])) { const e = ((tot[ph(f)] ??= { frames: 0, play: {}, behind: {} })[w][k] ??= [0, 0]); e[0] += n; e[1] += b; }
for (const f of F) (tot[ph(f)] ??= { frames: 0, play: {}, behind: {} }).frames++;
for (const [p, t] of Object.entries(tot)) console.log(`== ${p}: ${t.frames} frames\n   play   ${line(t, 'play')}\n   behind ${line(t, 'behind')}`);
// 2. worst frames for each kind of work
const kinds = [['pipelines behind', (f) => get(f, 'behind', 'pipeAsync')[0] + get(f, 'behind', 'pipeSync')[0]], ['pipelines play', (f) => get(f, 'play', 'pipeAsync')[0] + get(f, 'play', 'pipeSync')[0] + get(f, 'play', 'compSync')[0]], ['in flight', (f) => f.peak],
  ['texture bytes made behind', (f) => get(f, 'behind', 'targetTex')[1] + get(f, 'behind', 'tex')[1]], ['uploads behind', (f) => get(f, 'behind', 'writeTexture')[1] + get(f, 'behind', 'copyImage')[1] + get(f, 'behind', 'writeBuffer')[1]], ['buffers made behind', (f) => get(f, 'behind', 'buffer')[1]], ['uploads play', (f) => get(f, 'play', 'writeTexture')[1] + get(f, 'play', 'copyImage')[1] + get(f, 'play', 'writeBuffer')[1] + get(f, 'play', 'buffer')[1]],
  ['passes behind', (f) => get(f, 'behind', 'pass')[0]], ['draws behind', (f) => get(f, 'behind', 'draw')[0]], ['triangles behind', (f) => get(f, 'behind', 'draw')[1]], ['first uses play', (f) => get(f, 'play', 'firstUse')[0]], ['first uses behind', (f) => get(f, 'behind', 'firstUse')[0]], ['destroyed bytes', (f) => get(f, 'play', 'killTex')[1] + get(f, 'behind', 'killTex')[1] + get(f, 'play', 'killBuf')[1] + get(f, 'behind', 'killBuf')[1]], ['submits', (f) => get(f, 'play', 'submit')[0] + get(f, 'behind', 'submit')[0]]];
const shown = new Set();
for (const [name, fn] of kinds) {
  console.log(`\n== most ${name}`);
  for (const f of [...F].sort((a, b) => fn(b) - fn(a)).slice(0, 6)) {
    if (!fn(f)) continue;
    const v = fn(f);
    console.log(`  ${/bytes|uploads|buffers/.test(name) ? mb(v) + ' MB' : Math.round(v)}  ${where(f)} peak ${f.peak}\n     play: ${line(f, 'play')}\n     behind: ${line(f, 'behind')}\n     steps: ${f.notes.map(([m, w]) => `${m} ms ${w}`).join('; ').slice(0, 300)}`);
  }
}
// 3. the first frames with shaders, one by one
const first = F.findIndex((f) => f.behind.pipeAsync || f.notes.some(([, w]) => /shaders/.test(w)));
console.log(`\n== the first 40 frames from the first shader step on (index ${first})`);
for (const f of F.slice(Math.max(0, first - 3), first + 40)) console.log(`${where(f)} peak ${f.peak} | ${line(f, 'behind')} | ${f.notes.map(([m, w]) => `${m} ms ${w}`).join('; ').slice(0, 160)}`);
console.log('\n== big things behind in the first 12 of those, with stacks');
const seenStack = new Map();
const tag = (s) => { const k = stackOf(s); if (!seenStack.has(k)) { seenStack.set(k, seenStack.size + 1); return `S${seenStack.size} ${k}`; } return `S${seenStack.get(k)}`; };
for (const f of F.slice(first, first + 12)) for (const [op, b, what, w, s] of f.big) if (w === 'behind') console.log(`  #${f.i} ${op} ${mb(b)} ${what} ${tag(s)}`.slice(0, 900));
// 4. all large creations/uploads behind
console.log('\n== biggest single things (all worlds)');
const all = F.flatMap((f) => f.big.map((b) => [...b, f]));
for (const [op, b, what, w, s, f] of all.filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ${mb(b)} MB ${op} ${what} [${w}] ${where(f)} ${tag(s)}`.slice(0, 800));
console.log('\n== after going over: first uses, new pipelines, destroys');
const over = F.findIndex((f) => f.map !== 'city');
if (over >= 0) for (const f of F.slice(over - 5, over + 120)) if (f.play.firstUse || f.play.pipeSync || f.play.pipeAsync || f.play.killTex || f.play.killBuf || f.play.targetTex || (f.play.writeTexture?.[1] ?? 0) > 2e5 || (f.play.buffer?.[1] ?? 0) > 2e5) console.log(`${where(f)} | ${line(f, 'play')} | ${f.big.filter((b) => b[0] === 'firstUse' || /pipe|Texture|copyI|Buffer/.test(b[0])).map((b) => `${b[0]} ${b[1] ? mb(b[1]) : ''} ${b[2]}`).slice(0, 12).join('; ')}`.slice(0, 900));
