import { open, opt } from './lib.mjs';
const t = await open(opt('dist', 'dist-tether'));
const held = [];
const re = new RegExp(opt('hold', 'frame.*\\.glb|kit\\.glb'));
if (opt('hold')) await t.page.route((u) => re.test(u.pathname), (r) => { held.push(new URL(r.request().url()).pathname); if (held.length > 1) void r.continue(); });
const t0 = Date.now();
await t.page.goto(`${t.url}index.html?seed=1&tier=phone&backend=webgl`, { waitUntil: 'commit' });
let up = null;
for (let i = 0; i < Number(opt('secs', 150)); i++) {
  await t.page.waitForTimeout(1000);
  const s = await t.page.evaluate(() => ({ up: !!window.__tether, screen: document.body?.dataset.screen, deploy: document.getElementById('deploy')?.textContent, off: document.getElementById('deploy')?.disabled })).catch(() => null);
  if (i % 15 === 0 || s?.up) console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s', JSON.stringify(s), 'held', held[0]);
  if (s?.up) { up = (Date.now() - t0) / 1000; break; }
}
console.log('game ready after', up);
if (up) {
  await t.page.evaluate(() => document.getElementById('deploy').click());
  const ok = await t.page.waitForFunction(() => window.__tether.match.world.tick > 5 && !window.__tether.renderer.busy, null, { timeout: 120000 }).then(() => true, () => false);
  console.log('match runs', ok, 'after', ((Date.now() - t0) / 1000).toFixed(0), 's');
}
await t.end();
