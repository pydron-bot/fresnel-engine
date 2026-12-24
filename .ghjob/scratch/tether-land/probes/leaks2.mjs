import { open, opt } from './lib.mjs';
const t = await open(opt('dist', 'dist-tether'), { viewport: { width: 640, height: 360 } }); const { page } = t;
await page.addInitScript(() => localStorage.getItem('x'));
await page.goto(`${t.url}index.html?seed=1&tier=high&backend=webgpu&map=yard`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy, null, { timeout: 200000 });
console.log('select', await page.evaluate(() => [...document.querySelectorAll('select')].map((s) => s.id + ':' + [...s.options].map((o) => o.value).slice(0, 12))));
for (let i = 0; i < 12; i++) {
  const map = ['smelter', 'yard', 'deepcut'][i % 3];
  await page.evaluate((m) => { const s = document.getElementById('set-map'); s.value = m; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('deploy').click(); }, map);
  await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 30, null, { timeout: 200000 });
  await page.waitForTimeout(1500);
  console.log(i + 1, JSON.stringify(await page.evaluate(() => { const m = window.__tether.renderer.pipeline.renderer.info.memory; return { map: window.__tether.match.world.map.id, geometries: m.geometries, attributes: m.attributes, textures: m.textures, totalMB: +(m.total / 1e6).toFixed(1) }; })));
}
await t.end();
