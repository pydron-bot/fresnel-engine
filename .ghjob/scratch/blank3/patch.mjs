import { readFileSync, writeFileSync } from 'node:fs';
const p = 'scripts/smoke.mjs'; let t = readFileSync(p, 'utf8'); const a = "if (scene.state === 'lost') errors";
if (!t.includes(a)) throw new Error('smoke.mjs changed');
t = t.replace(a, `if (scene.state === 'blank') for (let k = 0; k < 4; k++) { const s = await checkScene(page); const f = await page.evaluate(() => globalThis.__fresnel?.stats?.().frames); console.log('     AGAIN ' + k + ' ' + s.state + ' ' + s.colours + ' mean ' + s.mean?.toFixed(0) + ' frames ' + f); await sleep(700); }\n      ` + a);
writeFileSync(p, t);
