import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const [backend, ...maps] = process.argv.slice(2);
const HOUR = { 'power-cut': 22, 'ghost-car': 2, 'meteor-shower': 23, 'street-race': 22, smugglers: 23, 'film-star': 20.5, 'night-train': 23.5, 'supercar-meet': 21, 'beach-concert': 22, 'casino-robbery': 23 };
const AT = { 'night-train': [-712, 348], 'yacht-adrift': [224, 150], 'supercar-meet': [-178, -20], 'beach-concert': [-196, 160], 'casino-robbery': [-88, 64], 'wrong-keys': [-88, -120] };
const server = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
for (const map of maps) {
  const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
  try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(900000);
    page.on('pageerror', (e) => console.log('PAGEERROR', map, e.message.slice(0, 300)));
    page.on('console', (m) => { if ((m.type() === 'error' || /device lost|WGSL|shader/i.test(m.text())) && !/favicon|Failed to load/.test(m.text())) console.log('CONSOLE', map, m.text().slice(0, 300)); });
    await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=${map}&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=phone&backend=${backend}`);
    await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
    await page.evaluate(() => {
      const p = window.curbsideDemo.pipeline.renderer._pipelines, { getForRender } = p;
      window.__compiled = [];
      p.getForRender = function (o, ...rest) { const n = this.caches.size, out = getForRender.call(this, o, ...rest); if (this.caches.size > n && !Array.isArray(rest[0])) window.__compiled.push(`${o.object.name || o.object.type} / ${o.material.name || o.material.type} (${window.__at})`); return out; };
    });
    const ids = await page.evaluate(() => window.curbsideDemo.events.list.map((e) => e.id));
    console.log('MAP', map, backend, ids.length, 'events');
    for (const id of ids) {
      const r = await page.evaluate(async ([id, hour, at]) => {
        const d = window.curbsideDemo, frames = async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
        window.__at = id;
        d.setTime(hour);
        if (at) d.teleport(at[0], at[1], 0);
        await frames(4);
        let ok = false;
        for (let i = 0; i < 6 && !ok; i++) { ok = d.events.start(id); await frames(2); }
        if (!ok) return null;
        const e = d.events, look = async () => {
          const w = e.where(id); if (!w) return null;
          // From 11 m off, on a road if there is one, with it straight ahead: four ways, the heaviest counts.
          let best = null;
          for (let k = 0; k < 4; k++) {
            const a = k * Math.PI / 2, x = w.x + Math.sin(a) * 13, z = w.z + Math.cos(a) * 13;
            d.teleport(x, z, a + Math.PI); d.setLook(a, 0.1); d.camRig.snap();
            await frames(3);
            const s = window.__fresnel.stats(), kinds = e.props.meshes.filter((m) => m.visible).map((m) => m.name.slice(6) + ':' + m.count);
            if (!e.where(id)) break;
            if (!best || s.draws > best.draws) best = { draws: s.draws, tris: s.triangles, kinds, k, x, z, a };
          }
          return best;
        };
        const forward = (sec) => { const l = { ...d.livingCity.deps, dt: 1 / 60 }; for (let t = 0; t < sec; t += 1 / 60) { l.simTime += 1 / 60; try { e.director.step(l.dt, Object.assign(e.world, { deps: l })); } catch (x) { return String(x.stack).slice(0, 300); } } };
        const out = { id, looks: [] };
        for (const sec of [0.5, 9, 16]) { const err = forward(sec); if (err) { out.err = err; break; } const l = await look(); if (!l) { out.over = true; break; } out.looks.push(l); }
        const w = out.looks.slice().sort((p, q) => q.draws - p.draws)[0];
        e.stop();
        if (w) { d.teleport(w.x, w.z, w.a + Math.PI); d.setLook(w.a, 0.1); d.camRig.snap(); await frames(4); const s = window.__fresnel.stats(); out.without = { draws: s.draws, tris: s.triangles }; }
        return out;
      }, [id, HOUR[id] ?? 13, AT[id]]);
      if (!r) { console.log('NONE', map, id); continue; }
      const m = (k) => Math.max(...r.looks.map((l) => l[k]), 0), top = r.looks.slice().sort((p, q) => q.draws - p.draws)[0];
      console.log(m('draws') > 165 || m('tris') > 310000 ? 'OVER' : 'ok', map, id, 'draws', r.looks.map((l) => l.draws).join('/'), 'without', r.without?.draws, 'tris', m('tris'), 'without', r.without?.tris, top?.kinds.join(' '), r.err ?? '', `@${top?.x | 0},${top?.z | 0}`);
    }
    console.log('COMPILED', map, backend, JSON.stringify([...new Set(await page.evaluate(() => window.__compiled))]));
  } catch (e) { console.log('FAILED', map, String(e).slice(0, 400)); }
  await browser.close();
}
await server.close();
process.exit(0);
