set -e; cat > cmp.mjs <<'EOF_CMP'
// before (main) against after, same seed, same clock: what differs, how loud, and until when
import { build } from 'esbuild'; import { chromium } from 'playwright'; import { execSync } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs';
const [base, part, parts] = [process.argv[2], +process.argv[3], +process.argv[4]];
const root = process.cwd();
const old = execSync(`git show ${base}:src/audio/musicEngine.ts`, { maxBuffer: 1e8 }).toString();
const entry = `
import { ProceduralMusicEngine } from './src/audio/musicEngine';
import { allMusic } from './examples/curbside-city/music/catalogue';
import { levelled } from './examples/curbside-city/music/levels';
import { CHANNEL0_MUSIC_PRESETS } from './examples/signoff/musicPresets';
import { TETHER_MOODS } from './examples/tethered/src/client/music';
import { EXO_MUSIC_PRESETS } from './examples/exogenesis/musicPresets';
const flat = (p, o) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => Array.isArray(v) ? v.map((x, i) => [p + k + i, x]) : v && v.name ? [[p + k, v]] : []));
const cb = Object.fromEntries(Object.entries(allMusic()).map(([k, v]) => ['cb:' + k, levelled(v)]));
export const all = { ...cb, ...flat('exo:', EXO_MUSIC_PRESETS), ...flat('signoff:', CHANNEL0_MUSIC_PRESETS), ...flat('tether:', TETHER_MOODS) };
export async function render(id, seconds, live) {
  window.__s = 12345;
  const R = 32000, c = new OfflineAudioContext(2, R * seconds, R), def = all[id];
  const e = live ? new ProceduralMusicEngine(c, c.destination, () => def, 1, 0.35, false)
    : new ProceduralMusicEngine(c, c.destination, () => def, 1, 0.02, false, { maxVoices: 999, frozen: true, wait: true });
  if (!live) { while (!e.prepare(1000)); e.begin(0.05); }
  for (let t = 0.2; t < seconds; t += 0.2) void c.suspend(t).then(() => { e.tick(); void c.resume(); });
  const b = await c.startRendering(); e.dispose();
  return [b.getChannelData(0), b.getChannelData(1)];
}`;
const slow = execSync('cat src/audio/musicEngine.ts').toString().replace('set(this.dl.delayTime, l, 0.5)', 'this.dl.delayTime.setTargetAtTime(l, t, 0.5)').replace('set(this.dr.delayTime, r, 0.5)', 'this.dr.delayTime.setTargetAtTime(r, t, 0.5)');
if (!slow.includes('dl.delayTime.setTargetAtTime')) throw 1;
const make = async (name, swap) => (await build({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: name, logLevel: 'error', loader: { '.json': 'json' },
  plugins: swap ? [{ name: 'old', setup(b) { b.onLoad({ filter: /src\/audio\/musicEngine\.ts$/ }, () => ({ contents: swap === 'slow' ? slow : old, loader: 'ts', resolveDir: root + '/src/audio' })); } }] : [] })).outputFiles[0].text;
const browser = await chromium.launch(); const page = await browser.newPage();
await page.evaluate(() => { Math.random = () => { let s = window.__s = (window.__s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; window.__s = 1; });
await page.addScriptTag({ content: await make('A', true) }); await page.addScriptTag({ content: await make('C', 'slow') }); await page.evaluate(() => { window.__s = 1; }); await page.addScriptTag({ content: await make('B', false) });
const ids = (await page.evaluate(() => Object.keys(A.all))).filter((k, i) => i % parts === part && (!k.startsWith('cb:') || i % 9 === part));
console.log('piece | mode | difference dB under the music: 0-0.5 s, 0.5-1, 1-2, 2-4, 4-end | music rms dB first 0.5 s before, after | control');
const lim = +(process.env.LIMIT || 1e9);
let worst = -999, n = 0;
for (const id of ids.slice(0, lim)) for (const live of id.startsWith('cb:') ? (+process.env.FROZEN ? [false, true] : [true]) : [true]) {
  const r = await page.evaluate(async ([id, live]) => {
    const S = 24, R = 32000; const a = await A.render(id, S, live), b = await B.render(id, S, live), c = await C.render(id, S, live);
    const rms = (f, x, y) => { let e = 0; for (let k = 0; k < 2; k++) for (let i = x * R; i < y * R; i++) e += f(k, i) ** 2; return 10 * Math.log10(e / ((y - x) * R * 2) + 1e-20); };
    const whole = rms((k, i) => a[k][i], 0, S); let last = 0;
    for (let k = 0; k < 2; k++) for (let i = 0; i < S * R; i++) if (Math.abs(a[k][i] - b[k][i]) > 1e-3) last = Math.max(last, i / R);
    return { sync: !!B.all[id].echoSync, la: rms((k, i) => a[k][i], 4, S), lb: rms((k, i) => b[k][i], 4, S), control: rms((k, i) => a[k][i] - c[k][i], 4, S) - whole, whole, last, d: [[0, .5], [.5, 1], [1, 2], [2, 4], [4, S]].map(([x, y]) => rms((k, i) => a[k][i] - b[k][i], x, y) - whole), a: rms((k, i) => a[k][i], 0, .5), b: rms((k, i) => b[k][i], 0, .5), an: rms((k,i)=>a[k][i],0,.1), bn: rms((k,i)=>b[k][i],0,.1) };
  }, [id, live]);
  worst = Math.max(worst, r.d[4]); n++;
  console.log(id.padEnd(30), live ? 'live  ' : 'frozen', r.d.map((x) => x.toFixed(0).padStart(5)).join(''), '| first .1 s', r.an.toFixed(0), r.bn.toFixed(0), ' first .5 s', r.a.toFixed(0), r.b.toFixed(0), '| last sample off by > 0.001 at', r.last.toFixed(2), 's | new engine with the old way to its echo time, 4 s on:', r.control.toFixed(0), 'echo in time', r.sync, 'level after 4 s', r.la.toFixed(2), r.lb.toFixed(2));
}
console.log(n, 'renders, worst difference after 4 s:', worst.toFixed(1), 'dB under the music');
await browser.close();
EOF_CMP
node cmp.mjs df14a949f96d412ee1894ff27fff52fbc80c5c49 2 3
