// node beam.mjs <old> <new> <maps>: what the headlights' shadow map draws at night on high, old and new.
import { serve } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/run.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [,, oldD, newD, maps] = process.argv;
for (const map of maps.split(',')) for (const [which, d] of [['old', oldD], ['new', newD]]) {
  const srv = await serve(d), browser = await launchGpuBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } }); page.setDefaultTimeout(400000);
    page.on('pageerror', (e) => console.log('PAGEERROR', which, e.message.slice(0, 300)));
    await page.goto(`${srv.url}curbside-city/index.html?play=1&view=chase&seed=17&tier=high&map=${map}`);
    await page.waitForFunction(() => window.curbsideBootTimings?.length);
    console.log(map.padEnd(11), which, JSON.stringify(await page.evaluate(async () => {
      const g = window.curbsideDemo, p = g.pipeline, sync = () => p.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length, c0 = sync();
      const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((ok) => requestAnimationFrame(ok)); };
      g.setTime(23); await frames(12);
      const sh = g.headlights.shadow, own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sh), 'on');
      // Every other frame without it, over the same street.
      const on = [], off = []; const node = sh.node, draw = node.updateBefore; let skip = false;
      node.updateBefore = function (f) { return skip ? undefined : draw.call(this, f); };
      const names = new Set();
      for (let i = 0; i < 16; i++) { skip = i % 2 === 1; await frames(1); (skip ? off : on).push([p.stats.draws, p.stats.triangles]); }
      const md = (l, k) => l.map((x) => x[k]).sort((a, b) => a - b)[l.length >> 1];
      return { lit: sh.on, beamDraws: md(on, 0) - md(off, 0), beamTris: md(on, 1) - md(off, 1), all: md(on, 0), compiled: sync() - c0 };
    })));
  } catch (e) { console.log('FAILED', map, which, e.message.slice(0, 200)); } finally { await browser.close(); srv.close?.(); }
}
process.exit(0);
