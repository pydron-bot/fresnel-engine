// node shots.mjs <dist> <backend> <map> <tier> <out-prefix> event[:sec,sec][@hour] ...
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const W = '/home/runner/work/fresnel-engine/fresnel-engine';
const { launchGpuBrowser } = await import(pathToFileURL(W + '/scripts/headless-gpu.mjs'));
const { holdStill, held, reseed, step, grab } = await import(pathToFileURL(W + '/scripts/visual/still.mjs'));
const { studio } = await import(pathToFileURL(W + '/scripts/visual/run.mjs'));
const { preview } = await import('/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js');
let [dist, backend, map, tier, out, ...wanted] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await preview({ configFile: false, root: W, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
const browser = await launchGpuBrowser();
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
try {
  const book = await studio(browser);
  let context, page;
  const open = async () => {
  await context?.close();
    context = await browser.newContext({ viewport: { width: 768, height: 432 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    page = await context.newPage();
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => log('PAGE ERROR', e.message.split('\n').slice(0, 4).join(' | ')));
  page.on('console', (m) => { if (m.type() === 'error') log('console', m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    window.__made = 0; window.__labels = {};
    const count = (o, k) => { const f = o?.[k]; if (f) o[k] = function (...a) { window.__made++; const l = a[0]?.label; if (l) window.__labels[l] = (window.__labels[l] ?? 0) + 1; return f.apply(this, a); }; };
    for (const k of ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync']) if (window.GPUDevice) count(GPUDevice.prototype, k);
    count(WebGL2RenderingContext.prototype, 'linkProgram');
  });
  await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
  await page.goto(`${server.resolvedUrls.local[0]}?map=${map}&tier=${tier}&play=1&seed=7${backend === 'webgl' ? '&backend=webgl' : ''}`);
  await held(page);
  log('ready', map, tier, backend, JSON.stringify(await page.evaluate(() => ({ ...window.__fresnel.stats(), made: window.__made, event: Object.entries(window.__labels).filter(([l]) => /event/i.test(l)).slice(0, 60) }))));
  await page.evaluate(() => {
    const g = window.curbsideDemo, p = g.pipeline;
    const render = p.render.bind(p);
    window.__skip = false;
    p.render = (...a) => { if (!window.__skip) render(...a); };
    window.__peak = { draws: 0, tris: 0 };
    window.__toasts = [];
  });
  };
  let stale = true;
  for (const w of wanted) {
    const set = /^(map|backend|tier)=(.+)$/.exec(w);
    if (set) { if (set[1] === 'map') map = set[2]; else if (set[1] === 'backend') backend = set[2]; else tier = set[2]; stale = true; continue; }
    try {
    if (stale) { await open(); stale = false; }
    const [, id, secs, hour] = /^([\w-]+)(?::([\d.,]+))?(?:@([\d.]+))?$/.exec(w);
    const h = Number(hour ?? 13);
    await page.evaluate(({ h }) => {
      const g = window.curbsideDemo;
      g.events.stop();
      g.setAutoDemo(false); g.setHeat(0); g.setWeather('clear'); g.setTime(h);
      if (g.onFoot) g.toggleOnFoot();
      g.setCameraMode('chase');
      window.__skip = true;
    }, { h });
    await step(page, 60, 50);
    if (id !== 'none') {
      const ok = await page.evaluate((id) => window.curbsideDemo.events.start(id), id);
      log(id, ok ? 'started' : 'NOWHERE');
      if (!ok) continue;
    }
    let at = 0;
    for (const s of (secs ?? '4,12,22').split(',').map(Number)) {
      await page.evaluate(() => { window.__skip = true; });
      await step(page, Math.round((s - at) * 20), 50);
      at = s;
      const info = await page.evaluate(() => {
        const g = window.curbsideDemo, ev = g.events, m = ev.world.mark ?? ev.director.live?.[0]?.run ?? null;
        const run = ev.director.live?.map((l) => l.id);
        if (m) {
          // Stand on the road 20 m short of it, looking at it.
          const n = g.graph?.nearestLane?.(m.x, m.z, 60);
          const yaw = n ? Math.atan2(n.edge.dx, n.edge.dz) : 0;
          const D = window.__back ?? 17;
          const x = m.x - Math.sin(yaw) * D + Math.cos(yaw) * -3, z = m.z - Math.cos(yaw) * D + Math.sin(yaw) * 3;
          const look = Math.atan2(m.x - x, m.z - z);
          g.teleport(x, z, look);
          g.setLook(look + Math.PI, 0.16);
          g.camRig.snap();
        }
        window.__skip = false;
        return { run, m: m && { x: +m.x.toFixed(0), z: +m.z.toFixed(0) }, toast: document.querySelector('#toast, .toast')?.textContent, scanner: document.querySelector('#scanner-bar, .scanner-bar')?.textContent, talk: document.querySelector('#dialogue-bar, .dialogue-bar')?.textContent };
      });
      const made = await page.evaluate(() => window.__made);
      await reseed(page);
      await step(page, 10);
      await step(page, 3, 0);
      const pic = await grab(page, 768);
      at += 1 / 6;
      const st = await page.evaluate(() => ({ ...window.__fresnel.stats(), made: window.__made, ms: +window.curbsideDemo.events.stepMs.toFixed(3) }));
      const name = `${out}/${id}-${s}-${backend}.png`;
      await book.write(name, pic);
      log(id, s, JSON.stringify(info), 'draws', st.draws ?? st.drawCalls, 'tris', st.triangles, 'made', st.made - made, 'ms', st.ms, pic.backend);
      if (s === Number((secs ?? '22').split(',').at(-1))) {
        // The same view without it.
        await page.evaluate(() => window.curbsideDemo.events.stop());
        await step(page, 2);
        const bare = await page.evaluate(() => window.__fresnel.stats());
        log(id, 'without: draws', bare.draws ?? bare.drawCalls, 'tris', bare.triangles);
      }
    }
    } catch (e) { log(w, 'FAILED', String(e).split('\n')[0]); stale = true; }
  }
} finally {
  await browser.close();
  await server.close();
}
