import { open, opt } from './lib.mjs';
const [w, h] = opt('size', '960x540').split('x').map(Number);
const t = await open(opt('dist'), { viewport: { width: w, height: h }, ...(process.argv.includes('--touch') ? { hasTouch: true, isMobile: true } : {}) });
const { page } = t;
for (const map of opt('maps').split(',')) {
  const t0 = Date.now();
  try {
    await page.goto(`${t.url}index.html?seed=7&watch=1&map=${map}&tier=${opt('tier')}&backend=${opt('backend')}`);
    await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy && window.__tether.match.world.tick > 200, null, { timeout: 200000 });
    const p = `${opt('out')}/${opt('tag')}-${map}-${opt('tier')}-${opt('backend')}`;
    await page.screenshot({ path: `${p}-a.png`, timeout: 60000 });
    if (process.argv.includes('--play')) {
      await page.evaluate(() => document.getElementById('deploy').click());
      await page.waitForFunction(() => document.body.dataset.screen !== 'menu' && !window.__tether.renderer.busy && window.__tether.match.world.tick > 40, null, { timeout: 200000 });
      await page.screenshot({ path: `${p}-play.png`, timeout: 60000 });
    }
    console.log(map, ((Date.now() - t0) / 1000).toFixed(0), JSON.stringify(await page.evaluate(() => { const r = window.__tether.renderer.pipeline; return { b: r.backendName, d: r.stats.draws, t: r.stats.triangles, m: window.__tether.match.world.map.id, s: document.body.dataset.screen }; })));
  } catch (e) { console.log(map, 'failed', String(e).slice(0, 200)); }
}
await t.end();
