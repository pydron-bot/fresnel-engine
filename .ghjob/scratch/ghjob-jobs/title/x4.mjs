import { assert, loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const up = (page) => page.waitForFunction(() => window.__fresnel?.stats?.().frames > 12 && (document.getElementById('cs-loader')?.classList.contains('done') ?? true));
const st = (page) => page.evaluate(() => { const { car } = window.curbsideDemo; return { scene: document.body.dataset.scene, x: Math.round(car.position.x), z: Math.round(car.position.z), url: location.search }; });
const lose = (page) => page.evaluate(`(${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
const again = async (page) => { await page.waitForFunction(() => !window.__samePage); await up(page); await page.waitForTimeout(1500); const s = await st(page); console.log('  ', JSON.stringify(s)); return s; };
const mark = (page) => page.evaluate(() => { window.__samePage = true; });
await runChecks({
  dist: 'dist-curbside', size: { width: 844, height: 390 },
  async open({ page, base, backend, turn }) { await turn(844, 390); await page.goto(`${base}index.html?tier=phone&seed=17&map=lowkey&backend=${backend}`); await up(page); },
  checks: {
    async 'lost at the title: the title again'({ page, expected }) {
      expected.push(/lost|destroy/i); await page.waitForTimeout(1500); assert.equal((await st(page)).scene, 'title');
      await mark(page); await lose(page); assert.equal((await again(page)).scene, 'title');
    },
    async 'lost in play, started from the title: back in play, same place'({ page }) {
      await page.evaluate(() => sessionStorage.removeItem('curbside.gpuRecovered'));
      await page.tap('.title-modes button'); await page.waitForFunction(() => document.body.dataset.scene === 'play');
      await page.evaluate(() => window.curbsideDemo.teleport(-20, -10, Math.PI / 2)); await page.waitForTimeout(1500);
      const a = await st(page); console.log('  ', JSON.stringify(a)); await mark(page); await lose(page);
      const b = await again(page); assert.equal(b.scene, 'play'); assert(Math.hypot(a.x - b.x, a.z - b.z) < 15, 'moved');
    },
    async 'lost again: lighter graphics, back in play, same place'({ page }) {
      if ((await st(page)).scene === 'title') { await page.tap('.title-modes button'); await page.waitForFunction(() => document.body.dataset.scene === 'play'); }
      const a = await st(page); await page.evaluate(() => sessionStorage.setItem('curbside.gpuRecovered', String(Date.now()))); await mark(page); await lose(page);
      await page.tap('#curbside-gpu-lost button:last-of-type');
      const b = await again(page); assert.match(b.url, /backend=webgl/); assert.equal(b.scene, 'play'); assert(Math.hypot(a.x - b.x, a.z - b.z) < 15, 'moved');
    },
  },
});
