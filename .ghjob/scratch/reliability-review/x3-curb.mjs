import { assert, loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const CANVAS = 'body > canvas';
const up = (page) => page.waitForFunction(() => window.__fresnel?.stats?.().frames > 12 && (document.getElementById('cs-loader')?.classList.contains('done') ?? true));
const st = (page) => page.evaluate(() => ({ scene: document.body.dataset.scene, paused: !document.getElementById('paused').hidden, rotate: !document.getElementById('rotate').hidden, countdown: !document.getElementById('countdown').hidden }));
const where = (page) => page.evaluate(() => { const { car } = window.curbsideDemo; return [car.position.x, car.position.z]; });
await runChecks({
  dist: 'dist-curbside', size: { width: 844, height: 390 },
  async open({ page, base, backend, turn, visible }) {
    await turn(844, 390);
    await page.goto(`${base}index.html?tier=phone&seed=17&map=lowkey&backend=${backend}`);
    await page.waitForFunction(() => window.curbsideDemo?.pipeline && document.getElementById('rotate'));
    console.log('  loading', JSON.stringify(await st(page)));
    await visible(false); await page.waitForTimeout(800); await visible(true);
    await turn(390, 844); await page.waitForTimeout(300); await turn(844, 390);
    await up(page);
  },
  checks: {
    async 'hidden and turned while the title loads'(phone) {
      const { page } = phone; await page.waitForTimeout(3500);
      const s = await st(page); console.log('  ', JSON.stringify(s)); await phone.shot('x3-title');
      assert.deepEqual(s, { scene: 'title', paused: false, rotate: false, countdown: false });
      await phone.visible(false); await page.waitForTimeout(300); await phone.visible(true); await page.waitForTimeout(500);
      assert.equal((await st(page)).scene, 'title');
      await page.tap('.title-modes button'); await page.waitForFunction(() => document.body.dataset.scene === 'play');
    },
    async 'lighter graphics, back where they were'(phone) {
      const { page, expected } = phone; expected.push(/lost|destroy/i);
      await page.evaluate(() => { window.__samePage = true; sessionStorage.setItem('curbside.gpuRecovered', String(Date.now())); });
      const a = await where(page); await page.evaluate(`(${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
      await page.tap('#curbside-gpu-lost button:last-of-type'); await page.waitForFunction(() => !window.__samePage); await up(page); await page.waitForTimeout(1500);
      const b = await where(page), s = await st(page); console.log('  ', a, '->', b, JSON.stringify(s)); await phone.shot('x3-lighter');
      assert(Math.hypot(a[0] - b[0], a[1] - b[1]) < 25); assert.equal(s.scene, 'play'); assert(await phone.contrast(CANVAS) > 40);
    },
  },
});
