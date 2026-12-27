mkdir -p /tmp/w; cat > /tmp/w/pair.mjs <<'EOF_P'
const W = process.cwd();
const { launchGpuBrowser } = await import(`${W}/scripts/headless-gpu.mjs`);
const { holdStill, step, reseed, grab } = await import(`${W}/scripts/visual/still.mjs`);
const { studio, serve, open } = await import(`${W}/scripts/visual/run.mjs`);
const { compare } = await import(`${W}/scripts/visual/compare.mjs`);
const SHOTS = [ // hour, weather, look aside, heat, frames, name
  [13, 'clear', 0, 0, 20, 'day'], [13, 'clear', 0.7, 0, 4, 'day-left'], [13, 'clear', -0.7, 0, 4, 'day-right'], [13, 'clear', 3.1, 0, 4, 'day-back'],
  [6.2, 'clear', 0, 0, 12, 'dawn-mist'], [13, 'rain', 0, 0, 6, 'rain-begins'], [13, 'rain', 0, 0, 60, 'rain'], [22, 'clear', 0.7, 0, 20, 'night-drying'],
  [22, 'rain', 0, 4, 90, 'night-rain-sirens'], [22, 'storm', -0.7, 0, 30, 'storm'], [13, 'snow', 0, 0, 90, 'snow'],
];
let bad = 0;
const browser = await launchGpuBrowser('vulkan'), pics = await studio(browser);
for (const job of process.argv.slice(2)) {
  const [map, tier, backend, x, z, heading] = job.split(','), got = {};
  for (const side of ['base', 'head']) {
    const server = await serve(`/tmp/dist-${side}`), t0 = Date.now();
    const scene = { path: 'curbside-city/index.html', query: `map=${map}&tier=${tier}&play=1&fresneldev=1&governor=0`, ready: () => window.__fresnel?.stats?.().frames >= 1 };
    const { page, errors, close } = await open(browser, server.url, scene, backend);
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    got[side] = [];
    await reseed(page);
    for (const [hour, weather, aside, heat, frames, name] of SHOTS) {
      await page.evaluate(({ x, z, heading, hour, weather, aside, heat }) => {
        const g = window.curbsideDemo; g.setAutoDemo(false); g.setHeat(heat); g.setWeather(weather); g.setTime(hour);
        if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); g.teleport(x, z, heading); g.setLook(heading + Math.PI + aside, 0.1); g.camRig.snap();
      }, { x: +x, z: +z, heading: +heading, hour, weather, aside, heat });
      await step(page, frames); await step(page, 4, 0);
      const p = await grab(page, 480, 0); if (p.backend !== backend) throw new Error(p.backend);
      got[side].push(p);
    }
    if (side === 'head') console.log(map, tier, 'opaque and odd:', await page.evaluate(() => {
      const out = []; const sky = window.__fresnelPipeline.scene.getObjectByName('curbside-sky');
      const go = (o, seen) => { const s = seen && o.visible; for (const m of [o.material ?? []].flat()) if (!m.transparent && (!m.depthWrite || !m.depthTest || o.renderOrder > 0.3)) out.push(`${o.name || o.type}/${m.name} order ${o.renderOrder} write ${m.depthWrite} test ${m.depthTest} layers ${o.layers.mask} ${s ? 'seen' : 'hidden'}`); o.children.forEach((c) => go(c, s)); };
      go(window.__fresnelPipeline.scene, true); return JSON.stringify([...new Set(out)]) + ` sky ${sky?.renderOrder}`; }));
    console.log(map, tier, backend, side, `${((Date.now() - t0) / 1000) | 0} s, errors ${errors.length}`, JSON.stringify([...new Set(errors)].slice(0, 4)), JSON.stringify(await page.evaluate(() => window.__fresnel.stats())).slice(0, 500));
    await close(); await server.close();
  }
  for (let i = 0; i < SHOTS.length; i++) {
    const a = got.base[i], b = got.head[i], r = compare(a, b); let max = 0, n = 0;
    for (let k = 0; k < a.data.length; k++) { const d = Math.abs(a.data[k] - b.data[k]); if (d > max) max = d; if (d > 8 && k % 4 < 3) n++; }
    const ok = r.area <= 0.001 && r.block <= 0.3; if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'BAD '} ${map}-${tier}-${backend} ${SHOTS[i][5]}: area ${(r.area * 100).toFixed(3)}% block ${(r.block * 100).toFixed(1)}% mean ${r.mean?.toFixed(5)}; most ${max}/255, over 8: ${n}`);
    if (!ok) for (const [s, p] of [['base', a], ['head', b]]) { const f = `/tmp/w/${s}.webp`; await pics.write(f, p, 'image/webp', 0.75); console.log(`@@pic ${map}-${tier}-${backend}-${SHOTS[i][5]}-${s}.webp`); console.log((await import('node:fs')).readFileSync(f).toString('base64').replace(/(.{900})/g, '$1\n')); console.log('@@end'); }
  }
}
await browser.close(); console.log('bad', bad); process.exit(bad ? 1 : 0);
EOF_P
npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
mv dist-demo /tmp/dist-head
git cat-file -e 8f0dc08414c4ba45fe0dd10885d6966415228634 || git fetch -q --depth 1 origin 8f0dc08414c4ba45fe0dd10885d6966415228634
git checkout -q 8f0dc08414c4ba45fe0dd10885d6966415228634 -- src examples && git diff --cached --stat | tail -12
npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
mv dist-demo /tmp/dist-base
node /tmp/w/pair.mjs northpass,phone,webgl,-326,330,3.14159 palmera,phone,webgl,-186,-30,3.14159 city,phone,webgpu,-4,48,3.14159 testlake,phone,webgpu,-60,4,1.5708 lowkey,phone,webgl,-64,-10,1.5708
