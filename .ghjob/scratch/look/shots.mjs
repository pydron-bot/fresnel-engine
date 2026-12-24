// node shots.mjs <dist> <job.json>   (cwd: the checkout). Prints pictures as text: "@@@pic name" base64 "@@@endpic".
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const cwd = process.cwd(), req = createRequire(cwd + '/package.json');
const { launchGpuBrowser } = await import(pathToFileURL(cwd + '/scripts/headless-gpu.mjs'));
const { holdStill, held, reseed, step } = await import(pathToFileURL(cwd + '/scripts/visual/still.mjs'));
const { preview } = await import(pathToFileURL(req.resolve('vite').replace(/index\.cjs$/, 'dist/node/index.js')));
const [dist, jobFile, outDir] = process.argv.slice(2);
const job = JSON.parse(readFileSync(jobFile, 'utf8'));
const server = await preview({ configFile: false, root: cwd, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
const { writeFileSync, mkdirSync } = await import('node:fs');
if (outDir) mkdirSync(outDir, { recursive: true });
const pic = (name, url) => {
  const b = url.split(',')[1], ext = /image\/(\w+)/.exec(url)[1].replace('jpeg', 'jpg');
  if (outDir) return writeFileSync(`${outDir}/${name}.${ext}`, Buffer.from(b, 'base64'));
  console.log(`@@@pic ${name}.${ext}\n${b.match(/.{1,900}/g).join('\n')}\n@@@endpic`);
};
let bad = 0;
for (const p of job.pages) {
  const browser = await launchGpuBrowser(p.backend === 'webgl' ? 'swiftshader' : 'vulkan');
  try {
    const context = await browser.newContext({ viewport: p.view ?? { width: 852, height: 393 }, deviceScaleFactor: p.dpr ?? 3, isMobile: p.tier !== 'high', hasTouch: p.tier !== 'high', serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(400_000);
    page.on('pageerror', (e) => { bad++; log('PAGE ERROR', e.message.split('\n').slice(0, 3).join(' | ')); });
    page.on('console', (m) => { if (m.type() === 'error' || /TSL|THREE/.test(m.text())) { log('console', m.type(), m.text().slice(0, 700)); } });
    await page.addInitScript(() => {
      window.__made = 0;
      const count = (o, k) => { const f = o?.[k]; if (f) o[k] = function (...a) { window.__made++; return f.apply(this, a); }; };
      for (const k of ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline']) if (window.GPUDevice) count(GPUDevice.prototype, k);
      count(WebGL2RenderingContext.prototype, 'linkProgram');
    });
    await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
    await page.goto(`${server.resolvedUrls.local[0]}${job.path ?? ''}?map=${p.map}&tier=${p.tier ?? 'phone'}&play=1&seed=7&governor=0${p.backend === 'webgl' ? '&backend=webgl' : ''}${p.query ?? ''}`);
    await held(page);
    log('ready', p.map, p.tier ?? 'phone', p.backend, JSON.stringify(await page.evaluate(() => ({ ...window.__fresnel.stats(), made: window.__made, size: [window.curbsideDemo.pipeline.renderer.domElement.width, window.curbsideDemo.pipeline.renderer.domElement.height] }))));
    await page.evaluate(() => {
      const g = window.curbsideDemo, pl = g.pipeline, render = pl.render.bind(pl);
      window.__skip = false; window.__eye = null; window.__drive = null;
      pl.render = (...a) => {
        if (window.__skip) return;
        const c = window.__eye;
        if (!c) return render(...a);
        const at = g.camera.position.clone(), q = g.camera.quaternion.clone();
        g.camera.position.set(...c.from); g.camera.lookAt(...c.at); g.camera.updateMatrixWorld(true);
        render(...a);
        g.camera.position.copy(at); g.camera.quaternion.copy(q); g.camera.updateMatrixWorld(true);
      };
      // Quiet streets on request, and a steady hand on the wheel: heading and speed are given, the physics does the rest.
      const tick = () => {
        const d = window.__drive;
        if (d) {
          const s = g.playerPhys; d.t = (d.t ?? 0) + 1;
          if (d.turn) s.heading += d.turn;
          s.vx = Math.sin(s.heading) * d.speed; s.vz = Math.cos(s.heading) * d.speed;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      window.__shot = (type, q, crop, width) => new Promise((done) => requestAnimationFrame(() => {
        const from = pl.renderer.domElement, c = crop ?? [0, 0, from.width, from.height];
        const to = document.createElement('canvas'), w = width ?? c[2];
        to.width = w; to.height = Math.round(c[3] * w / c[2]);
        const x = to.getContext('2d'); x.imageSmoothingQuality = 'high'; if (width > c[2]) x.imageSmoothingEnabled = false;
        x.drawImage(from, c[0], c[1], c[2], c[3], 0, 0, to.width, to.height);
        done(to.toDataURL(type, q));
      }));
    });
    const made0 = await page.evaluate(() => window.__made);
    for (const s of p.shots) {
      if (s.fresh !== false) await reseed(page);
      await page.evaluate((s) => {
        const g = window.curbsideDemo;
        window.__drive = null; window.__eye = s.eye ?? null;
        if (s.pose !== false) {
          g.events?.stop?.();
          g.setAutoDemo(false); g.setHeat(0); g.setWeather(s.weather ?? 'clear'); g.setTime(s.hour ?? 13);
          if (g.onFoot) g.toggleOnFoot();
          g.setCameraMode(s.cam ?? 'chase');
          if (s.car) g.applyArchetypeVehicle(s.car);
          if (s.at) { g.teleport(s.at[0], s.at[1], s.at[2]); g.setLook(s.at[2] + Math.PI + (s.yaw ?? 0), s.pitch ?? 0.3); g.camRig.snap(); }
          if (s.dist) g.camRig.distance = s.dist;
        }
        if (s.drive) window.__drive = { ...s.drive };
        window.__skip = !!s.skip;
      }, s);
      if (s.js) log(s.name, 'js:', JSON.stringify(await page.evaluate(`(async()=>{${s.js}})()`)));
      if (s.skip) { await step(page, s.skip, s.ms ?? 1000 / 60); await page.evaluate(() => { window.__skip = false; }); }
      const n = s.series ?? 1;
      for (let k = 0; k < n; k++) {
        if (k) { await page.evaluate(() => { window.__skip = true; }); await step(page, s.every ?? 10, s.ms ?? 1000 / 60); await page.evaluate(() => { window.__skip = false; }); }
        await step(page, s.frames ?? 3, s.ms ?? 1000 / 60);
        const got = page.evaluate(([t, q, c, w]) => window.__shot(t, q, c, w), [s.png ? 'image/png' : 'image/webp', s.q ?? 0.82, s.crop ?? null, s.width ?? null]);
        await step(page, 1, 0);
        pic(`${p.tag ?? ''}${s.name}${n > 1 ? '-' + k : ''}`, await got);
      }
      log(s.name, JSON.stringify(await page.evaluate(() => { const g = window.curbsideDemo, q = g.pipeline.renderer.info.render, d = window.__fresnel.stats(); return { draws: d.draws ?? d.drawCalls ?? q.drawCalls, tris: d.triangles ?? q.triangles, made: window.__made, car: [g.playerPhys.x.toFixed(1), g.playerPhys.z.toFixed(1), g.playerPhys.heading.toFixed(2)], cam: g.camera.position.toArray().map((v) => +v.toFixed(1)), water: g.waterState(), bodies: g.phase6.bodies.length }; })));
      if (s.after) log(s.name, 'after:', JSON.stringify(await page.evaluate(`(async()=>{${s.after}})()`)));
    }
    log('compiled in play', (await page.evaluate(() => window.__made)) - made0);
  } catch (e) { bad++; log('FAILED', p.map, p.backend, String(e).slice(0, 600)); }
  await browser.close();
}
await server.close();
process.exit(bad ? 1 : 0);
