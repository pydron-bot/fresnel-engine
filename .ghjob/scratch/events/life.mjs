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
    p.render = (...a) => {
      if (window.__skip) return;
      const c = window.__eye;
      if (!c) return render(...a);
      const at = g.camera.position.clone(), q = g.camera.quaternion.clone();
      g.camera.position.set(...c.from); g.camera.lookAt(...c.at); g.camera.updateMatrixWorld(true);
      render(...a);
      g.camera.position.copy(at); g.camera.quaternion.copy(q); g.camera.updateMatrixWorld(true);
    };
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
    let gone = -1, last = '', downs = [];
    for (let k = 0; k < 60; k++) {
      await step(page, 20, 50);
      const i = await page.evaluate((id) => {
        const g = window.curbsideDemo, ev = g.events, l = ev.director.live?.find((x) => x.id === id);
        if (!l) return null;
        const d = ev.world.deps, m = ev.world.mark, p = d.crowd.pedestrians.filter((x) => x.sceneLocked);
        return { modes: p.map((x) => x.mode[0]).join(''), cars: d.traffic.agents.filter((a) => a.sceneLocked).map((a) => a.archetype + (a.wrecked ? '!' : '')).join(','),
          near: m ? d.traffic.agents.filter((a) => !a.away && Math.hypot(a.x - m.x, a.z - m.z) < 14).length : 0, far: m ? Math.round(Math.hypot(m.x - d.playerX, m.z - d.playerZ)) : null };
      }, id);
      if (!i) { gone = k + 1; break; }
      const line = JSON.stringify(i);
      if (/[^w"]d|d|f/.test(i.modes) && downs.length < 4) downs.push(`${k + 1}s ${i.modes}`);
      last = line;
    }
    log('LIFE', id, gone < 0 ? '60+' : gone, last, 'hurt', downs.join(' / '), 'toast', await page.evaluate(() => document.querySelector('#toast, .toast')?.textContent));
    } catch (e) { log(w, 'FAILED', String(e).split('\n')[0]); stale = true; }
  }
} finally {
  await browser.close();
  await server.close();
}
