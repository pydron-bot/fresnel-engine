mkdir -p /tmp/w; cat > /tmp/w/probe.mjs <<'EOF_P'
// node probe.mjs map tier backend hour weather out x,z,heading;... 
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const W = process.env.WT || process.cwd();
const { createServer } = await import(createRequire(W + '/package.json').resolve('vite').replace('index.cjs', 'dist/node/index.js'));
const { launchGpuBrowser } = await import(`${W}/scripts/headless-gpu.mjs`);
const { holdStill, held, step, reseed, grab } = await import(`${W}/scripts/visual/still.mjs`);
const { studio } = await import(`${W}/scripts/visual/run.mjs`);
const { compare } = await import(`${W}/scripts/visual/compare.mjs`);
const [map, tier, backend, hour, weather, out, poses] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const VW = +(process.env.VW || 960), VH = +(process.env.VH || 540);
const server = await createServer({ root: `${W}/examples`, configFile: `${W}/vite.config.ts`, logLevel: 'error', cacheDir: `${process.env.CACHE || out}/vite`, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser('vulkan');
try {
  const pics = await studio(browser);
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.setDefaultTimeout(900_000);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error' || /exceed|limit|sampler/i.test(m.text())) errs.push(m.text().slice(0, 300)); });
  await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
  await page.addInitScript(() => {
    const P = (window.__progs = []), M = (window.__mods = []);
    const cp = WebGL2RenderingContext.prototype.createProgram; WebGL2RenderingContext.prototype.createProgram = function () { const p = cp.call(this); P.push([this, p]); return p; };
    if (window.GPUDevice) { const cs = GPUDevice.prototype.createShaderModule; GPUDevice.prototype.createShaderModule = function (d) { M.push(d.code); window.__lim = [this.limits.maxSampledTexturesPerShaderStage, this.limits.maxSamplersPerShaderStage]; return cs.call(this, d); }; }
  });
  const t0 = Date.now();
  await page.goto(`${base}curbside-city/index.html?map=${map}&tier=${tier}&play=1&fresneldev=1&governor=0${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
  await held(page);
  console.log('loaded', ((Date.now() - t0) / 1000) | 0, 's');
  const sky = (o) => page.evaluate((o) => { window.__fresnelPipeline.scene.getObjectByName('curbside-sky').renderOrder = o; }, o);
  let i = 0;
  for (const p of poses.split(';')) {
    const [x, z, heading, pitch = 0.1] = p.split(',').map(Number);
    await reseed(page);
    await page.evaluate(({ x, z, heading, hour, weather, pitch }) => {
      const g = window.curbsideDemo; g.setAutoDemo(false); g.setHeat(0); g.setWeather(weather); g.setTime(hour);
      if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); g.teleport(x, z, heading); g.setLook(heading + Math.PI, pitch); g.camRig.snap();
    }, { x, z, heading, hour: +hour, weather, pitch });
    await step(page, +(process.env.FRAMES || 20));
    const shot = async (o) => { await sky(o); await step(page, 3, 0); return grab(page, VW, 0); };
    const now = await shot(10), old = await shot(-10), again = await shot(10);
    const count = (a, b, t) => { let n = 0; for (let k = 0; k < a.data.length; k += 4) if (Math.max(Math.abs(a.data[k] - b.data[k]), Math.abs(a.data[k + 1] - b.data[k + 1]), Math.abs(a.data[k + 2] - b.data[k + 2])) > t) n++; return n; };
    const cam = await page.evaluate(() => { const c = window.__fresnelPipeline.camera, s = window.__fresnelPipeline.scene; const m = s.getObjectByName('curbside-sky'); return { fov: c.fov, aspect: c.aspect, far: c.far, dome: m.scale.x, fog: [s.fog.near, s.fog.far], at: c.position.toArray().map(Math.round) }; });
    const r = compare(old, now);
    console.log(`pose ${p}`, JSON.stringify(cam), `dome last vs first: >8/255 ${count(now, old, 8)} px, >24 ${count(now, old, 24)}; control >8 ${count(now, again, 8)}; compare area ${(r.area * 100).toFixed(2)}% block ${(r.block * 100).toFixed(1)}% of ${now.width}x${now.height}`);
    await pics.write(`${out}/${map}-${tier}-${backend}-${i}-last.webp`, now, 'image/webp', 0.9);
    await pics.write(`${out}/${map}-${tier}-${backend}-${i}-first.webp`, old, 'image/webp', 0.9);
    i++;
  }
  const units = await page.evaluate(() => {
    const out = [];
    for (const [gl, p] of window.__progs) { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { out.push(['NOT LINKED', gl.getProgramInfoLog(p)?.slice(0, 200)]); continue; } let n = 0, names = ''; const c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < c; i++) { const u = gl.getActiveUniform(p, i); if ([0x8b5e, 0x8b5f, 0x8b60, 0x8b62, 0x8dc1, 0x8dc4, 0x8dc5, 0x8dca, 0x8dcf, 0x8dd2, 0x8dd3, 0x8dd4, 0x8dd7].includes(u.type)) n += u.size; } out.push([n, '']); }
    const gl = window.__progs[0]?.[0];
    const hist = {}; for (const [n] of out) hist[n] = (hist[n] || 0) + 1;
    const w = {}; let worst = [0, 0];
    for (const c of window.__mods) { if (!/@fragment/.test(c)) continue; const s = (c.match(/:\s*sampler(_comparison)?\s*;/g) || []).length, t = (c.match(/:\s*texture_(2d|3d|cube|depth|multi)/g) || []).length; w[`${t}t/${s}s`] = (w[`${t}t/${s}s`] || 0) + 1; if (t > worst[0]) worst = [t, s]; }
    return { maxUnits: gl && gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), hist, limits: window.__lim, wgsl: w, worst };
  });
  console.log('texture units', JSON.stringify(units));
  console.log('errors', errs.length, JSON.stringify([...new Set(errs)].slice(0, 6)));
} finally { await browser.close(); await server.close(); }
process.exit(0);
EOF_P
cat > /tmp/w/probe2.mjs <<'EOF_P'
import { createRequire } from 'node:module';
const W = process.env.WT || process.cwd();
const { createServer } = await import(createRequire(W + '/package.json').resolve('vite'));
const { launchGpuBrowser } = await import(`${W}/scripts/headless-gpu.mjs`);
const { holdStill, held, step, reseed } = await import(`${W}/scripts/visual/still.mjs`);
const [map, tier, backend, x, z, heading] = process.argv.slice(2);
const server = await createServer({ root: `${W}/examples`, configFile: `${W}/vite.config.ts`, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await launchGpuBrowser('vulkan');
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(900_000);
const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
await page.addInitScript(() => {
  window.__n = 0; window.__tex = {};
  const lp = WebGL2RenderingContext.prototype.linkProgram; WebGL2RenderingContext.prototype.linkProgram = function (p) { window.__n++; return lp.call(this, p); };
  if (window.GPUDevice) for (const k of ['createRenderPipeline', 'createRenderPipelineAsync']) { const f = GPUDevice.prototype[k]; GPUDevice.prototype[k] = function (d) { window.__n++; (window.__names ??= []).push(d.label || '?'); return f.call(this, d); }; }
  if (window.GPUDevice) { const f = GPUDevice.prototype.createTexture; GPUDevice.prototype.createTexture = function (d) { const t = f.call(this, d); if (/baked/.test(d.label || '')) { window.__tex[d.label] = (window.__tex[d.label] || 0) + 1; const k = t.destroy; t.destroy = function () { window.__tex['destroyed ' + d.label] = (window.__tex['destroyed ' + d.label] || 0) + 1; return k.call(this); }; } return t; }; }
});
await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=${map}&tier=${tier}&play=1&fresneldev=1&governor=0${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
await held(page); await reseed(page);
const n = async (what) => { const r = await page.evaluate(() => { const o = [window.__n, window.__names?.splice(0) ?? [], { ...window.__tex }]; window.__n = 0; return o; }); console.log(what, 'pipelines', r[0], JSON.stringify(r[1].slice(0, 12)), JSON.stringify(r[2])); };
await n('load');
await page.evaluate(({ x, z, heading }) => { const g = window.curbsideDemo; g.setAutoDemo(false); g.setHeat(0); g.setWeather('clear'); g.setTime(13); g.setCameraMode('chase'); g.teleport(x, z, heading); g.camRig.snap(); }, { x: +x, z: +z, heading: +heading });
await step(page, 30); await n('day clear');
for (const [h, w] of [[13, 'rain'], [13, 'clear'], [6.2, 'clear'], [22, 'clear'], [22, 'rain'], [22, 'storm'], [13, 'snow']]) {
  await page.evaluate(({ h, w }) => { window.curbsideDemo.setTime(h); window.curbsideDemo.setWeather(w); }, { h, w });
  await step(page, 40); await n(`${h}h ${w}`);
}
for (const t of tier === 'high' ? ['medium', 'high'] : ['high', 'medium']) {
  const has = await page.evaluate((t) => { const p = window.__fresnelPipeline; if (!p) return false; window.__done = false; const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim().toLowerCase() === t); if (b) b.click(); return !!b; }, t);
  for (let k = 0; k < 40; k++) { await step(page, 3); await page.waitForTimeout(500); if (await page.evaluate((t) => window.__fresnelPipeline.tier === t && !window.__fresnelPipeline.isApplying, t)) break; }
  await step(page, 10); await n(`to ${t} (button ${has}, now ${await page.evaluate(() => window.__fresnelPipeline.tier)})`);
}
console.log('errors', errs.length, JSON.stringify([...new Set(errs)].slice(0, 6)));
await browser.close(); await server.close(); process.exit(0);
EOF_P
export WT=$PWD
node /tmp/w/probe.mjs city high webgpu 21 rain /tmp/o "-4,48,3.1416"
node /tmp/w/probe.mjs city phone webgl 13 clear /tmp/o "-4,48,3.1416;-4,48,0;-4,48,1.5708;-4,48,4.712"
node /tmp/w/probe.mjs city ultra webgpu 21 rain /tmp/o "-4,48,3.1416"
