import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(process.cwd() + '/scripts/headless-gpu.mjs').href);
import { counters, alive, heap } from './lib.mjs';
const host = await createServer({ cacheDir: process.env.VC ?? 'node_modules/.vite-rt', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen(); const browser = await launchGpuBrowser();
for (const backend of (process.env.BACK ?? 'webgl,webgpu').split(',')) {
  const page = await browser.newPage({ viewport: { width: 320, height: 480 } }); page.setDefaultTimeout(240000);
  const errors = new Map(); const err = (m) => errors.set(m.slice(0, 220), (errors.get(m.slice(0, 220)) ?? 0) + 1);
  page.on('pageerror', (e) => err('PAGE ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') err(m.type() + ' ' + m.text()); });
  await page.addInitScript(counters);
  await page.goto(host.resolvedUrls.local[0] + 'features/tree-designer/index.html?forest=200&tier=phone&backend=' + backend);
  await page.waitForFunction(() => !!window.__orchard);
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(async () => {
    const url = (s) => performance.getEntriesByType('resource').find((r) => r.name.includes(s)).name;
    const { grove, treeMaps } = await import(url('trees/grove')); const { DesignedTree } = await import(url('trees/grow'));
    const o = window.__orchard; await o.renderer.setAnimationLoop(null); o.scene.remove(o.forest.group);
    window.__t = { grove, treeMaps, DesignedTree, o,
      make(seed, n = 3, per = 20) { const maps = treeMaps(); const kinds = ['weeping_willow', 'oak_medium', 'coconut_palm', 'saguaro'];
        const groups = Array.from({ length: n }, (_, j) => ({ tree: DesignedTree.build({ preset: kinds[j % 4], seed }), plants: Array.from({ length: per }, (_, i) => ({ x: (i % 5) * 5 - 10 + j, y: 0, z: -Math.floor(i / 5) * 6 - 4 - j * 2, yaw: i, scale: 1 })) }));
        const f = grove(groups, maps); return { maps, groups, f, end() { f.dispose(); for (const g of groups) g.tree.dispose(); maps.dispose(); } }; } };
  });
  const mem = () => page.evaluate(() => { const m = window.__t.o.renderer.info.memory; return { geometries: m.geometries, textures: m.textures, attributes: m.attributes, attrKB: m.attributesSize >> 10, index: m.indexAttributes, uniformBuffers: m.uniformBuffers, uniKB: m.uniformBuffersSize >> 10, programs: m.programs, totalKB: m.total >> 10 }; });
  const say = async (what) => { for (let i = 0; i < 3; i++) { await heap(cdp); await page.waitForTimeout(300); } console.log(backend, what, JSON.stringify(await mem()), 'live', JSON.stringify(await page.evaluate(alive)), 'heap MB', await heap(cdp)); };
  await say('before');
  for (const [from, to] of [[0, 2], [2, 30]]) {
    await page.evaluate(async ([a, b]) => { const { o, make } = window.__t; for (let i = a; i < b; i++) { const s = make(i + 1); o.scene.add(s.f.group); await s.f.warm(o.renderer, o.scene, o.camera); for (let k = 0; k < 2; k++) { s.f.update(o.camera, 1 / 60, 1, 1); o.renderer.render(o.scene, o.camera); } s.end(); o.renderer.render(o.scene, o.camera); } }, [from, to]);
    await say('full start and stop x' + to);
  }
  for (const [n, steps] of [[20, 0], [20, 0]]) {
    await page.evaluate(async (n) => { const { o, make } = window.__t; for (let i = 0; i < n; i++) { const s = make(i + 500); o.scene.add(s.f.group); const w = s.f.warm(o.renderer, o.scene, o.camera); await new Promise((d) => setTimeout(d, (i % 10) * 25)); s.end(); await w; o.renderer.render(o.scene, o.camera); } await new Promise((d) => setTimeout(d, 500)); }, n);
    await say('stopped while warming, ' + n + ' more');
  }
  // Two groves share a tree and maps: giving one back must leave the other as it was.
  console.log(backend, 'shared tree', JSON.stringify(await page.evaluate(async () => {
    const { o, grove, make } = window.__t; const s = make(77, 2, 10); o.scene.add(s.f.group); await s.f.warm(o.renderer, o.scene, o.camera);
    const read = async () => { s.f.update(o.camera, 1, 0, 1); o.renderer.render(o.scene, o.camera); const c = document.createElement('canvas'); c.width = 160; c.height = 240; const x = c.getContext('2d'); x.drawImage(o.renderer.domElement, 0, 0, 160, 240); return x.getImageData(0, 0, 160, 240).data; };
    const before = await read(); const two = grove(s.groups, s.maps); two.group.position.x = 0; o.scene.add(two.group); await two.warm(o.renderer, o.scene, o.camera); two.dispose(); const after = await read(); await new Promise(requestAnimationFrame); const again = await read();
    const diff = (a, b) => { let n = 0, lit = 0; for (let i = 0; i < a.length; i += 4) { lit += a[i + 3] > 0; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 12) n++; } return n + ' of ' + lit; };
    const r = { after: diff(before, after), next: diff(before, again) }; s.end(); return r; })));
  // The graphics device goes away and a new renderer takes the same grove.
  console.log(backend, 'device lost', JSON.stringify(await page.evaluate(async () => {
    const { o, make } = window.__t; const s = make(88, 3, 20); o.scene.add(s.f.group); await s.f.warm(o.renderer, o.scene, o.camera);
    const shot = (r) => { s.f.update(o.camera, 1, 0, 1); r.render(o.scene, o.camera); const c = document.createElement('canvas'); c.width = 160; c.height = 240; const x = c.getContext('2d'); x.drawImage(r.domElement, 0, 0, 160, 240); return x.getImageData(0, 0, 160, 240).data; };
    const before = shot(o.renderer); const out = { notes: [] };
    o.renderer.onDeviceLost = (i) => out.notes.push('lost: ' + (i.message ?? i.reason ?? '').slice(0, 80));
    const b = o.renderer.backend; if (b.isWebGPUBackend) b.device.destroy(); else b.gl.getExtension('WEBGL_lose_context').loseContext();
    await new Promise((d) => setTimeout(d, 400));
    try { s.f.update(o.camera, 1 / 60, 1, 1); o.renderer.render(o.scene, o.camera); out.stillDraws = 'no throw'; } catch (e) { out.stillDraws = String(e).slice(0, 160); }
    let oldWarm = 'no answer in 8 s'; await Promise.race([s.f.warm(o.renderer, o.scene, o.camera, true).then(() => (oldWarm = 'resolved'), (e) => (oldWarm = 'rejected ' + String(e).slice(0, 120))), new Promise((d) => setTimeout(d, 8000))]); out.warmOnLostDevice = oldWarm;
    const R = o.renderer.constructor; const next = new R({ forceWebGL: !b.isWebGPUBackend }); next.setPixelRatio(o.renderer.getPixelRatio()); next.setSize(innerWidth, innerHeight); document.body.append(next.domElement); await next.init(); const start = performance.now();
    try { await s.f.warm(next, o.scene, o.camera, true); out.bakeMs = Math.round(performance.now() - start); const after = shot(next); let n = 0, m = 0; for (let i = 0; i < after.length; i += 4) { if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) > 24) n++; m += after[i + 3] > 0; } out.different = n + ' of ' + m; } catch (e) { out.newRenderer = String(e).slice(0, 200); }
    try { s.end(); out.end = 'ok'; } catch (e) { out.end = String(e); } return out; })));
  console.log(backend, 'messages', JSON.stringify([...errors]));
  await page.close();
}
await browser.close(); await host.close();
