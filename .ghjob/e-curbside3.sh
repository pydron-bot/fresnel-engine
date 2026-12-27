set -e; cat > cmp.mjs <<'EOF_CMP'
// main against branch. Other seeds, 44.1 kHz, uneven ticks, the ways each game starts and swaps its music.
import { build } from 'esbuild'; import { chromium } from 'playwright'; import { execSync } from 'node:child_process';
const [base, mode, seed] = [process.argv[2], process.argv[3], +process.argv[4]];
const root = process.cwd();
const old = execSync(`git show ${base}:src/audio/musicEngine.ts`, { maxBuffer: 1e8 }).toString();
const entry = `
import { ProceduralMusicEngine } from './src/audio/musicEngine';
import { allMusic } from './examples/curbside-city/music/catalogue';
import { levelled } from './examples/curbside-city/music/levels';
import { TETHER_MOODS } from './examples/tethered/src/client/music';
import { sampleSound } from './src/experimental/directorSound';
import ferry from './tools/editor/music/night-ferry.json';
const cb = Object.entries(allMusic()).map(([k, v]) => ['cb:' + k, levelled(v)]);
const s = sampleSound();
const moods = Array.isArray(TETHER_MOODS) ? TETHER_MOODS.map((m, i) => ['tether:' + (m.id ?? i), m]) : Object.entries(TETHER_MOODS).flatMap(([k, v]) => [v].flat().map((m, i) => ['tether:' + k + i, m]));
export const sets = {
  curbside: cb.filter((_, i) => i % 5 === ${seed} % 5), stings: cb.filter((_, i) => i % 6 === ${seed} % 6),
  live: [...moods, ['rescue:intro', s.intro], ['rescue:drive', s.drive], ['rescue:pressure', s.pressure], ['ferry', ferry]],
};
export async function render(set, i, seconds) {
  window.__s = ${seed} * 7717;
  const R = 44100, c = new OfflineAudioContext(2, R * seconds, R), [id, def] = sets[set][i];
  const run = []; let e;
  const at = (t, f) => run.push([t, f]);
  if (set === 'curbside') { e = new ProceduralMusicEngine(c, c.destination, () => def, 1, 0.02, false, { frozen: true, wait: true }); while (!e.prepare(1000)); e.begin(0.05); }
  else if (set === 'stings') e = new ProceduralMusicEngine(c, c.destination, () => def, 1, 0, false, { frozen: true, once: true, dry: true, startAt: 0.3 });
  else if (id.startsWith('tether')) {
    // MusicDirector: fade of 5 s, then the next mood over 2.2 s
    e = new ProceduralMusicEngine(c, c.destination, () => def, 1, 5, false);
    at(12.3, () => { const o = e; o.stop(2.2); const n = sets.live[(i + 1) % 4][1]; e = new ProceduralMusicEngine(c, c.destination, () => n, 1, 2.2, false); });
  } else {
    // DirectorAudio and MissionAudio: 0.35 s, taken up again at bar 2
    e = new ProceduralMusicEngine(c, c.destination, () => def, 0.55, 0.35, false, { startBar: 2 });
    at(9.1, () => { e.stop(0.35); e = new ProceduralMusicEngine(c, c.destination, () => s.pressure, 0.55, 0.35, false); });
  }
  let t = 0.2, k = 0; while (t < seconds) { at(t, () => e.tick()); t += 0.2 + (k++ % 7 === 3 ? 0.13 : 0.007 * (k % 3)); }
  run.sort((a, b) => a[0] - b[0]);
  const times = new Map(); for (const [t, f] of run) { const q = Math.round(t * R / 128) * 128 / R; (times.get(q) ?? times.set(q, []).get(q)).push(f); }
  for (const [q, fs] of times) void c.suspend(q).then(() => { fs.forEach((f) => f()); void c.resume(); });
  const b = await c.startRendering(); e.dispose();
  return [b.getChannelData(0), b.getChannelData(1)];
}`;
const make = async (name, swap) => (await build({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: name, logLevel: 'error', loader: { '.json': 'json' },
  plugins: swap ? [{ name: 'old', setup(b) { b.onLoad({ filter: /src\/audio\/musicEngine\.ts$/ }, () => ({ contents: old, loader: 'ts', resolveDir: root + '/src/audio' })); } }] : [] })).outputFiles[0].text;
const browser = await chromium.launch({ args: ['--no-sandbox'] }); const page = await browser.newPage();
await page.evaluate(() => { Math.random = () => { let s = window.__s = (window.__s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; window.__s = 1; });
await page.addScriptTag({ content: await make('A', true) }); await page.evaluate(() => { window.__s = 1; }); await page.addScriptTag({ content: await make('B', false) });
const ids = await page.evaluate((m) => A.sets[m].map((x) => x[0]), mode);
console.log(mode, ids.length, 'pieces, seed', seed);
let bad = 0;
for (let i = 0; i < ids.length; i++) {
  const r = await page.evaluate(async ([m, i]) => {
    const S = m === 'live' ? 26 : 16, R = 44100, a = await A.render(m, i, S), b = await B.render(m, i, S);
    const rms = (f, x, y) => { let e = 0; for (let k = 0; k < 2; k++) for (let i = Math.floor(x * R); i < Math.floor(y * R); i++) e += f(k, i) ** 2; return 10 * Math.log10(e / ((y - x) * R * 2) + 1e-14); };
    const peak = (z, x, y) => { let p = 0; for (const c of z) for (let i = x * R | 0; i < y * R; i++) p = Math.max(p, Math.abs(c[i])); return p; };
    // one-pole split at 1.2 kHz: the level of lows and highs in windows of 0.2 s
    const hi = (z) => z.map((c) => { const o = new Float32Array(c.length); let l = 0; const g = 1 - Math.exp(-2 * Math.PI * 1200 / R); for (let i = 0; i < c.length; i++) { l += g * (c[i] - l); o[i] = c[i] - l; } return o; });
    const ha = hi(a), hb = hi(b); const whole = rms((k, i) => a[k][i], 0, S);
    let env = 0, when = 0, null_ = -999, sum = 0, n = 0;
    for (let t = 1; t + .2 <= S; t += .2) { null_ = Math.max(null_, rms((k, i) => a[k][i] - b[k][i], t, t + .2) - whole);
      for (const [x, y] of [[a, b], [ha, hb]]) { const la = rms((k, i) => x[k][i], t, t + .2), lb = rms((k, i) => y[k][i], t, t + .2); if (Math.max(la, lb) > whole - 30) { sum += Math.abs(la - lb); n++; if (Math.abs(la - lb) > env) { env = Math.abs(la - lb); when = t; } } } }
    return { env, when, mean: sum / n, null_, pa: peak(a, 0, .15), pb: peak(b, 0, .15), la: rms((k, i) => a[k][i], 1, S), lb: rms((k, i) => b[k][i], 1, S), top: [peak(a, 0, S), peak(b, 0, S)], nan: b.some((c) => c.some((v) => !Number.isFinite(v))) };
  }, [mode, i]);
  if (r.nan) bad++;
  console.log(ids[i].padEnd(26), 'loudest residue after 1 s', r.null_.toFixed(0), 'dB | largest level change in a 0.2 s window', r.env.toFixed(2), 'dB at', r.when.toFixed(1), 's, mean', r.mean.toFixed(3), '| level', r.la.toFixed(2), r.lb.toFixed(2), '| peak in first 0.15 s', r.pa.toFixed(4), r.pb.toFixed(4), '| peak', r.top.map((x) => x.toFixed(3)).join(' '));
}
await browser.close(); process.exit(bad ? 1 : 0);
EOF_CMP
node cmp.mjs df14a949f96d412ee1894ff27fff52fbc80c5c49 curbside 3
