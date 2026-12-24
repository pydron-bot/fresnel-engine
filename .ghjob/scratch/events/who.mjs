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
  let stale = true, view = null;
  for (const w of wanted) {
    const eye = /^eye=(.+)$/.exec(w);
    if (eye) { view = eye[1].split(',').map(Number); continue; }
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
      const info = await page.evaluate((view) => {
        if (view) { window.__near = view[0]; window.__high = view[1]; window.__up = view[2]; }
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
          const y = Math.max(0, g.waterState().carY - 0.3), B = window.__near ?? 11, H = window.__high ?? 4.2;
          window.__eye = window.__near === 0 ? null : { from: [m.x - Math.sin(yaw) * B + Math.cos(yaw) * -2.2, y + H, m.z - Math.cos(yaw) * B + Math.sin(yaw) * 2.2], at: [m.x, y + (window.__up ?? 0.9), m.z] };
        }
        window.__skip = false;
        const locked = (ev.world.deps?.traffic?.agents ?? []).filter((x) => x.sceneLocked).map((x) => `${x.archetype}#${x.paintHex.toString(16)} wear${x.wear?.toFixed(2)}`);
        const cols = (ev.world.deps?.traffic?.archetypeBatches ?? []).filter((b) => /van|muscle/.test(b.archetype)).map((b) => `${b.archetype}:${b.mesh.count}:${[...b.mesh.instanceColor.array.slice(0, 12)].map((v) => v.toFixed(2))}`);
        return { locked, cols, run, m: m && { x: +m.x.toFixed(0), z: +m.z.toFixed(0) }, toast: document.querySelector('#toast, .toast')?.textContent, scanner: document.querySelector('#scanner-bar, .scanner-bar')?.textContent, talk: document.querySelector('#dialogue-bar, .dialogue-bar')?.textContent };
      }, view);
      const made = await page.evaluate(() => window.__made);
      await reseed(page);
      await step(page, 10);
      await step(page, 3, 0);
      const pic = await grab(page, 768);
      at += 1 / 6;
      const black = (p) => { let n = 0, x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; for (let k = 0; k < p.data.length; k += 4) if (p.data[k] + p.data[k + 1] + p.data[k + 2] < 12) { n++; const x = (k / 4) % p.width, y = Math.floor(k / 4 / p.width); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { n, box: [x0, y0, x1, y1] }; };
      log(id, 'black', JSON.stringify(black(pic)));
      const N = await page.evaluate(() => {
        const g = window.curbsideDemo, l = []; let root = g.scene ?? g.events.world.props.scene;
        root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite) && o.visible) l.push(o); });
        window.__list = l; window.__was = l.map((o) => o.layers.mask); return l.length;
      });
      const only = async (a, b) => { await page.evaluate(([a, b]) => window.__list.forEach((o, i) => { o.layers.mask = i >= a && i < b ? 0 : window.__was[i]; }), [a, b]); await step(page, 2, 0); return black(await grab(page, 768)).n; };
      const base = await only(0, 0);
      log('meshes', N, 'base', base);
      for (let a = 0; a < N; a++) { const n = await only(a, a + 1); if (n < base * 0.7) log('IT IS', n, JSON.stringify(await page.evaluate((a) => { const o = window.__list[a], m = [o.material].flat()[0], path = []; for (let p = o; p; p = p.parent) path.push(p.name || p.type); return { path, mat: m.name, type: m.type, side: m.side, fog: m.fog, count: o.count, at: o.matrixWorld.elements.slice(12, 15), verts: o.geometry.attributes.position.count, attrs: Object.keys(o.geometry.attributes), sphere: o.geometry.boundingSphere }; }, a))); }
      const kids = await page.evaluate(() => { const g = window.curbsideDemo, r = g.scene ?? g.events.world.props.scene; window.__kids = r.children.filter((o) => o.visible); return window.__kids.length; });
      for (let k = 0; k < kids; k++) {
        await page.evaluate((k) => { const o = window.__kids[k]; window.__kidDesc = Object.getOwnPropertyDescriptor(o, 'visible'); Object.defineProperty(o, 'visible', { configurable: true, get: () => false, set: () => {} }); }, k);
        await step(page, 2, 0); const n = black(await grab(page, 768)).n;
        if (n < base * 0.7) log('CHILD', n, await page.evaluate((k) => { const o = window.__kids[k], out = []; o.traverse((c) => { if (c.isMesh && out.length < 12) { const m = [c.material].flat()[0]; c.geometry.boundingSphere ?? c.geometry.computeBoundingSphere(); out.push([c.name, m.name, m.type, c.count ?? 1, Math.round(c.geometry.boundingSphere.radius), c.matrixWorld.elements.slice(12, 15).map(Math.round)]); } }); return JSON.stringify({ k, name: o.name, type: o.type, out }); }, k));
        await page.evaluate((k) => { Object.defineProperty(window.__kids[k], 'visible', window.__kidDesc); }, k);
      }
      await only(0, 0);
      await page.evaluate(() => window.curbsideDemo.events.stop());
      await step(page, 4, 50);
      log('after stop', JSON.stringify(black(await grab(page, 768))));
      if (s === 14) break;
    }
    } catch (e) { log(w, 'FAILED', String(e).split('\n')[0]); stale = true; }
  }
} finally {
  await browser.close();
  await server.close();
}
