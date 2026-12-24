const [port, tag] = process.argv.slice(2);
const { launchGpuBrowser } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs');
const { holdStill, held, reseed, step } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/still.mjs');
const { PAGES } = await import('/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/scenes.mjs');
const sc = PAGES.find((s) => s.name === 'tether');
const b = await launchGpuBrowser('swiftshader');
for (let run = 0; run < 2; run++) {
const p = await b.newPage({ viewport: { width: 480, height: 270 } });
p.on('console', (m) => { if (/lighting|DICE|rror|Prepar/.test(m.text())) console.log(tag, m.text().slice(0, 500)); });
await p.addInitScript(() => { window.log = []; window.frames0 = 0; });
await holdStill(p, { ready: sc.ready });
await p.goto(`http://127.0.0.1:${port}/${sc.path}?${sc.query}&backend=webgl&webgl`); await held(p);
const st = () => p.evaluate(() => { const v = window.__tether, r = v.renderer, m = v.match; return JSON.stringify({ n: window.n, t: r.time, art: r.unprepared, frame: r.pipeline.renderer.info.frame, cam: r.camera?.position?.toArray().map((x) => +x.toFixed(2)), mt: m?.time ?? m?.world?.time, keys: window.once ? undefined : (window.once = 1, Object.keys(m ?? {}).slice(0, 30)), world: m?.world?.tick, p0: m?.world?.players?.slice?.(0, 3).map((q) => [+q.pos.x.toFixed(2), +q.pos.z.toFixed(2)]) }); });
console.log(tag, run, 'held', await st());
await reseed(p);
await p.evaluate(() => { const r = Math.random; window.n = 0; Math.random = function () { window.n++; return r(); }; });
for (let i = 0; i < 24; i++) { await step(p, 10); if (i < 4 || i % 4 === 3) console.log(tag, run, (i + 1) * 10, await st()); }
await p.close(); }
await b.close();
