import { open, opt } from './lib.mjs';
import { loseGpu } from '../reliability-lib.mjs';
const t = await open(opt('dist', 'dist-tether'), { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
const { page } = t; const cdp = await t.ctx.newCDPSession(page);
await page.goto(`${t.url}index.html?seed=1&map=yard&tier=${opt('tier', 'phone')}&backend=${opt('backend', 'webgl')}`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
await page.evaluate(() => document.getElementById('deploy').click());
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 30);
await page.evaluate(() => { window.P1 = Object.getPrototypeOf(window.__tether.renderer); window.P2 = Object.getPrototypeOf(window.__tether.renderer.pipeline); window.P3 = Object.getPrototypeOf(window.__tether.renderer.pipeline.renderer.backend); });
const count = async (n) => { const { result } = await cdp.send('Runtime.evaluate', { expression: `window.${n}` }); const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId, objectGroup: 'q' }); const { result: r } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function(){return this.length}', returnByValue: true }); await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'q' }); return r.value; };
const sample = async (l) => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); console.log(l, 'game renderers', await count('P1'), 'pipelines', await count('P2'), 'backends', await count('P3'), 'heap MB', ((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6).toFixed(1)); };
await sample('start');
for (let i = 1; i <= 5; i++) {
  await page.evaluate(() => { sessionStorage.removeItem('tether.gpuRecovered'); window.__n = window.__tether.renderer.pipeline.renderer.uuid; });
  await page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);
  await page.waitForFunction(() => window.__tether.recovery.active || document.querySelector('#renderer-lost'));
  if (await page.locator('#renderer-lost').count()) await page.tap('#renderer-lost button:first-of-type');
  await page.waitForFunction(() => !window.__tether.recovery.active && !window.__tether.renderer.busy);
  await page.waitForTimeout(1500);
  await sample('after loss ' + i);
}
await t.end();
