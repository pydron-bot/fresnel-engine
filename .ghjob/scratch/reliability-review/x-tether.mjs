import { assert, loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const lose = (page) => page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);
const screen = (page, s) => page.waitForFunction((s) => document.body.dataset.screen === s, s);
const forget = (page) => page.evaluate(() => sessionStorage.removeItem('tether.gpuRecovered'));
const drawn = (page) => page.waitForFunction(() => { const t = window.__tether; return !t.recovery.active && !t.renderer.busy && !t.renderer.pipeline.failed && t.renderer.pipeline.renderer.info.frame > 2; });
const lost = (page) => page.waitForFunction(() => window.__tether.recovery.active, null, { polling: 50 });
const metrics = async (phone) => { const c = await phone.page.context().newCDPSession(phone.page); await c.send('HeapProfiler.enable'); await c.send('HeapProfiler.collectGarbage'); await c.send('Performance.enable'); const m = Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); await c.detach(); return { listeners: m.JSEventListeners, nodes: m.Nodes, heapMB: Math.round(m.JSHeapUsedSize / 1e6) }; };
await runChecks({
  dist: 'dist-tether', size: { width: 393, height: 700 },
  async open({ page, base, backend, turn }) {
    page.on('console', (m) => /warn/.test(m.type()) && console.log('  [warn]', m.text().slice(0, 200)));
    await turn(393, 700);
    await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}`);
    await page.waitForFunction(() => window.__tether);
  },
  checks: {
    async 'lost at the menu'(phone) {
      const { page, expected } = phone; expected.push(/lost|destroy/i);
      await lose(page); await lost(page); await phone.shot('x-menu-lost');
      await page.waitForFunction(() => !window.__tether.recovery.active);
      await page.tap('#next-map'); await page.waitForTimeout(300);
      await page.tap('#deploy'); await screen(page, 'playing'); await drawn(page);
      assert(await phone.contrast('#view canvas') > 40); await phone.shot('x-menu-then-play');
    },
    async 'leaves while it is lost'(phone) {
      const { page } = phone; await forget(page);
      await page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer); setTimeout(() => document.getElementById('btn-quit').click(), 5)`);
      await screen(page, 'menu');
      await page.tap('#next-map');
      await page.waitForFunction(() => !window.__tether.recovery.active);
      await page.tap('#deploy'); await screen(page, 'playing'); await drawn(page);
      assert(await phone.contrast('#view canvas') > 40); await phone.shot('x-left-then-play');
    },
    async 'leaves after the old one is released'(phone) {
      const { page } = phone; await forget(page);
      await phone.visible(false); await lose(page); await lost(page); await phone.visible(true);
      await page.evaluate(() => new Promise((r) => setTimeout(() => { document.getElementById('btn-quit').click(); r(); }, 30)));
      await screen(page, 'menu');
      await page.waitForFunction(() => !window.__tether.recovery.active);
      await page.tap('#btn-watch'); await screen(page, 'watch'); await drawn(page);
      assert(await phone.contrast('#view canvas') > 40);
    },
    async 'lost while watching'(phone) {
      const { page } = phone; await forget(page);
      await lose(page); await lost(page); await drawn(page);
      assert.equal(await page.evaluate(() => document.body.dataset.screen), 'watch');
      await page.waitForTimeout(500);
      assert(await phone.contrast('#view canvas') > 40); await phone.shot('x-watch');
    },
    async 'four times over'(phone) {
      const { page } = phone; const all = [await metrics(phone)];
      for (let i = 0; i < 4; i++) { await forget(page); await lose(page); await lost(page); await drawn(page); await page.waitForTimeout(400); all.push(await metrics(phone)); }
      console.log('  ', JSON.stringify(all));
      assert.equal(await page.locator('#view canvas').count(), 1);
    },
    async 'simple graphics'(phone) {
      const { page } = phone;
      await page.evaluate(() => sessionStorage.setItem('tether.gpuRecovered', String(Date.now())));
      await lose(page); await page.waitForSelector('#renderer-lost');
      await phone.turn(700, 393); await phone.shot('x-gave-up-landscape');
      await page.tap('#renderer-lost button:last-of-type');
      await page.waitForURL(/backend=webgl/); await page.waitForFunction(() => window.__tether);
      assert.match(page.url(), /tier=phone/);
      await page.tap('#deploy'); await screen(page, 'playing'); await drawn(page);
      assert(await phone.contrast('#view canvas') > 40);
    },
  },
});
