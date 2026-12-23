import { readFileSync, writeFileSync } from 'node:fs';
const p = 'scripts/curbside-regions.mjs'; let s = readFileSync(p, 'utf8');
const show = (when) => `console.log('SAVED ${when}', JSON.stringify(await page.evaluate(() => Object.keys(localStorage).filter((k) => /night/i.test(k)).map((k) => { let v; try { v = JSON.parse(localStorage[k]); } catch { v = localStorage[k]; } return [location.pathname, k, Array.isArray(v) ? v.map((r) => ({ time: r.time, stars: r.stars, frames: r.ghost?.length / 4, first: r.ghost?.slice(0, 8), last: r.ghost?.slice(-4) })) : v]; }))));`;
const a = "      await page.goto(base + 'replay/index.html"; const b = '      assert.equal(await page.textContent(\'#source\')';
if (s.split(a).length !== 2 || s.split(b).length !== 2) throw new Error('script changed');
s = s.replace(a, show('before') + '\n' + a).replace(b, "console.log('SOURCE', await page.textContent('#source'));\n" + show('after') + '\n' + b);
writeFileSync(p, s);
