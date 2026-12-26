import { build } from 'esbuild'; import * as pw from 'playwright';
const { outputFiles } = await build({ entryPoints: ['hrtf.ts'], bundle: true, write: false, format: 'iife', logLevel: 'error' });
const b = await pw[process.env.ENGINE ?? 'chromium'].launch(); const p = await b.newPage(); await p.goto('about:blank'); await p.addScriptTag({ content: outputFiles[0].text });
for (const bin of [true, false]) { const fresh = await p.evaluate(([x, y]) => globalThis.go(x, y), [bin, null]), again = await p.evaluate(([x, y]) => globalThis.go(x, y), [bin, 40]);
  const diff = []; for (let k = 0; k < 7; k++) { let e = 1e-15, s = 1e-15; for (const c of [0, 1]) for (let i = k * 480; i < k * 480 + 480; i++) { e += (again.wave[c][i] - fresh.wave[c][i]) ** 2; s += fresh.wave[c][i] ** 2; } diff.push(+(10 * Math.log10(e / s)).toFixed(1)); }
  console.log(process.env.ENGINE ?? 'chromium', bin ? 'HRTF' : 'stereo', 'L-R dB per 10 ms fresh', JSON.stringify(fresh.out), 'reused', JSON.stringify(again.out), 'difference dB', JSON.stringify(diff)); }
await b.close();
