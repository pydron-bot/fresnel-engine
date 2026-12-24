import { open, opt } from './lib.mjs';
const t = await open(opt('dist', 'dist-tether'));
const { page } = t;
const cdp = await t.ctx.newCDPSession(page);
const tier = opt('tier', 'phone'), backend = opt('backend', 'webgl');
await page.goto(`${t.url}index.html?seed=1&map=${opt('map', 'yard')}&tier=${tier}&backend=${backend}`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
await page.evaluate(() => {
  const r = window.__tether.renderer;
  let m = null; r.scene.traverse((o) => { if (!m && o.isMesh) m = o; });
  let p = m; while (Object.getPrototypeOf(p).isMesh !== undefined && Object.getPrototypeOf(p) !== Object.prototype) { p = Object.getPrototypeOf(p); if (Object.prototype.hasOwnProperty.call(p, 'raycast') && Object.prototype.hasOwnProperty.call(p, 'getVertexPosition')) break; }
  window.meshProto = p; window.geoProto = (() => { let g = m.geometry; while (!Object.prototype.hasOwnProperty.call(g, 'computeVertexNormals')) g = Object.getPrototypeOf(g); return g; })();
});
const count = async (name) => {
  const { result } = await cdp.send('Runtime.evaluate', { expression: `window.${name}` });
  const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId, objectGroup: 'q' });
  const { result: n } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function(){return this.length}', returnByValue: true });
  await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'q' });
  return n.value;
};
const sample = async (label) => {
  await page.evaluate(() => 0);
  await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
  const [meshes, geos] = [await count('meshProto'), await count('geoProto')];
  const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6;
  const s = await page.evaluate(() => {
    const r = window.__tether.renderer, g = r.pipeline.renderer, info = g.info;
    let live = 0; r.scene.traverse((o) => { if (o.isMesh) live++; });
    const L = {};
    for (const [k, v] of Object.entries(r)) if (v && (v.isMaterial || v.isBufferGeometry)) { const n = v._listeners?.dispose?.length ?? 0; if (n > 3) L[k] = n; }
    return { map: window.__tether.match.world.map.id, geometries: info.memory.geometries, textures: info.memory.textures, attributes: info.memory.attributes, total: info.memory.total, programs: info.memory.programs, live, L, prewarm: r.pipeline.prewarmObjects?.size ?? r.pipeline.prewarmObjects?.length, draws: r.pipeline.stats.draws, tris: r.pipeline.stats.triangles, pipelines: g._pipelines?.caches?.size };
  });
  console.log(label, JSON.stringify({ meshes, geos, heapMB: +heap.toFixed(1), ...s }));
};
const play = async (map) => {
  await page.evaluate((map) => {
    if (map) { document.getElementById('frontier-open').click(); }
  }, map);
  if (map) { await page.waitForTimeout(400); await page.evaluate((m) => document.querySelector(`.lat-node[data-map="${m}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true })), map); await page.waitForTimeout(400); }
  await page.evaluate(() => document.getElementById('deploy').click());
  await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 60);
  await page.waitForTimeout(3000);
};
await sample('menu');
const maps = opt('maps', '').split(',').filter(Boolean);
for (let i = 0; i < Number(opt('n', 8)); i++) { await play(maps.length ? maps[i % maps.length] : ''); await sample(`match ${i + 1}`); }
if (process.argv.includes('--repair')) {
  const res = await page.evaluate(async () => {
    const t = window.__tether, r = t.renderer, w = t.match.world;
    const step = w.step ?? null;
    const n0 = r.repairBeamMat._listeners?.dispose?.length ?? 0;
    const p = w.players.find((q) => q.alive);
    document.exitPointerLock?.();
    // Hold the simulation, so the beam goes on and off only when this says so.
    let on = false;
    Object.defineProperty(p, 'repairing', { configurable: true, get: () => (on ? { x: p.pos.x + 2, y: p.pos.y + 1, z: p.pos.z } : null), set() {} });
    const frame = () => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    for (let i = 0; i < 20; i++) { on = true; await frame(); on = false; await frame(); }
    delete p.repairing;
    return { before: n0, after20Repairs: r.repairBeamMat._listeners?.dispose?.length ?? 0, liveBeams: r.repairBeams.size };
  });
  console.log('repair beams', JSON.stringify(res));
  await sample('after 20 repairs');
}
await t.end();
