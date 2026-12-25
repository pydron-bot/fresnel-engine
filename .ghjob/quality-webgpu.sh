set -e
mkdir -p /tmp/w/tools /tmp/scratch/out
export T=$PWD TREE=$PWD OUT=/tmp/scratch/out
cat > /tmp/w/tools/build.mjs <<'EOF_TOOL'
// node build.mjs TREE OUT: builds only the Curbside page (and the hub, which the bench's server check asks for).
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
const [tree, out] = process.argv.slice(2);
process.chdir(tree);
const { build, loadConfigFromFile } = await import(createRequire(tree + '/package.json').resolve('vite').replace('index.cjs', 'dist/node/index.js'));
const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, resolve(tree, 'vite.config.ts'));
config.build.rollupOptions.input = { curbside: resolve(tree, 'examples/curbside-city/index.html'), hub: resolve(tree, 'examples/index.html') };
config.build.outDir = out; config.build.minify = false; config.build.emptyOutDir = true;
await build({ ...config, configFile: false, logLevel: 'warn' });

EOF_TOOL
cat > /tmp/w/tools/look.mjs <<'EOF_TOOL'
// node look.mjs DIST LABEL BACKEND TIER MAP VIEWS.mjs [WxH] [--nopics]: held-clock views: pictures, draws, triangles, pipelines.
// VIEWS.mjs exports `default` = [{ name, hour, weather, x, z, heading, look, pitch, camera, speed, frames, before, after, foot }].
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const R = (process.env.TREE ?? '/home/runner/work/fresnel-engine/fresnel-engine') + '/scripts/';
const { serve, open, studio } = await import(R + 'visual/run.mjs');
const { grab, reseed, step } = await import(R + 'visual/still.mjs');
const { launchGpuBrowser } = await import(R + 'headless-gpu.mjs');
const args = process.argv.slice(2), nopics = args.includes('--nopics');
const [dist, label, backend, tier, map, viewsFile, size = '960x540'] = args.filter((a) => !a.startsWith('--'));
const [width, height] = size.split('x').map(Number);
const views = (await import(pathToFileURL(resolve(viewsFile)))).default;
const OUT = `${process.env.OUT ?? '/tmp/claude-0/s/330879238384/scratchpad/richer2'}/${label}`; mkdirSync(OUT, { recursive: true });
const server = await serve(dist), browser = await launchGpuBrowser('vulkan'), pics = await studio(browser), t0 = Date.now(), rows = [];
const s = () => Math.round((Date.now() - t0) / 1000);
try {
  const { page, errors } = await open(browser, server.url, { path: 'curbside-city/index.html', query: `map=${map}&tier=${tier}&play=1&fresneldev=1${process.env.QUERY ?? ''}`, ready: () => window.__fresnel?.stats?.().frames >= 1, context: { viewport: { width, height } } }, backend);
  console.log(label, backend, tier, map, 'loaded', s());
  const numbers = () => page.evaluate(() => {
    const p = curbsideDemo.pipeline, d = p.perf.snapshot();
    return { tier: p.tier, draws: p.stats.draws, tris: p.stats.triangles, pipelines: d.pipelines + d.computePipelines, rebuilds: d.postRebuilds, speed: +Math.hypot(curbsideDemo.playerPhys.vx, curbsideDemo.playerPhys.vz).toFixed(1) };
  });
  const start = await numbers();
  for (const v of views) {
    if (v.maps && !v.maps.includes(map)) continue;
    await reseed(page);
    await page.evaluate((v) => {
      const g = curbsideDemo, q = g.playerPhys;
      g.setAutoDemo(false); g.setHeat(0); g.setWeather(v.weather ?? 'clear'); if (v.hour !== undefined) g.setTime(v.hour);
      if (!!g.onFoot !== !!v.foot) g.toggleOnFoot();
      g.setCameraMode(v.camera ?? 'chase');
      if (v.x !== undefined) g.teleport(v.x, v.z, v.heading);
      if ((v.camera ?? 'chase') === 'chase') { g.setLook(v.look ?? (v.heading + Math.PI), v.pitch ?? 0.1); g.camRig.snap(); }
      window.__push = v.speed ? () => { q.vx = Math.sin(q.heading) * v.speed; q.vz = Math.cos(q.heading) * v.speed; } : null;
    }, v);
    const frames = v.frames ?? 24;
    if (v.speed) for (let i = 0; i < frames; i++) { await page.evaluate(() => window.__push?.()); await step(page, 1); }
    else await step(page, frames);
    if (v.before) await page.evaluate(`(${v.before})(curbsideDemo)`);
    if (!v.speed) await step(page, 6, 0);
    if (v.after) await step(page, v.after);
    const row = { view: v.name, ...(await numbers()), s: s(), ...(v.read ? { read: await page.evaluate(`(${v.read})(curbsideDemo)`) } : {}) };
    row.compiled = row.pipelines - start.pipelines;
    if (!nopics) { const pic = await grab(page, width); row.backend = pic.backend; await pics.write(`${OUT}/${map}-${tier}-${backend}-${v.name}.png`, pic); }
    if (process.env.RAW) { const pic = await grab(page, width); writeFileSync(`${OUT}/${map}-${tier}-${backend}-${v.name}.raw`, Buffer.from(pic.data, 'base64')); row.backend = pic.backend; }
    rows.push(row); console.log(JSON.stringify(row));
  }
  if (errors.length) console.log('ERRORS', errors);
  writeFileSync(`${OUT}/${map}-${tier}-${backend}.json`, JSON.stringify({ start, rows, errors }, null, 1));
} finally { await browser.close(); await server.close(); }

EOF_TOOL
cat > /tmp/w/tools/diff.mjs <<'EOF_TOOL'
// node diff.mjs A B WIDTH: how two folders of .raw pictures differ: mean, share over 8/255 and 32/255, and where (a 6x4 grid).
import { readdirSync, readFileSync } from 'node:fs';
const [a, b, w] = process.argv.slice(2), W = +w;
for (const f of readdirSync(a).filter((f) => f.endsWith('.raw')).sort()) {
  let x, y; try { x = readFileSync(`${a}/${f}`); y = readFileSync(`${b}/${f}`); } catch { console.log(f, 'missing'); continue; }
  const n = x.length / 4, H = n / W, grid = new Array(24).fill(0); let sum = 0, o8 = 0, o32 = 0;
  for (let i = 0; i < n; i++) { const d = Math.max(Math.abs(x[i * 4] - y[i * 4]), Math.abs(x[i * 4 + 1] - y[i * 4 + 1]), Math.abs(x[i * 4 + 2] - y[i * 4 + 2])); sum += d; if (d > 8) { o8++; grid[Math.floor(Math.floor(i / W) / H * 4) * 6 + Math.floor((i % W) / W * 6)]++; } if (d > 32) o32++; }
  console.log(f, `mean ${(sum / n).toFixed(2)}, over 8: ${(o8 / n * 100).toFixed(2)}%, over 32: ${(o32 / n * 100).toFixed(2)}%`, grid.map((g) => Math.round(g / n * 2400)).join(' '));
}

EOF_TOOL
cat > /tmp/w/tools/quality.mjs <<'EOF_TOOL'
// node quality.mjs DIST BACKEND [SHOTS]: the picture-quality choice in the real game, as a player uses it.
import { existsSync, mkdirSync } from 'node:fs';
const R = (process.env.TREE ?? '/home/runner/work/fresnel-engine/fresnel-engine') + '/scripts/';
const { serve } = await import(R + 'visual/run.mjs');
const { launchGpuBrowser } = await import(R + 'headless-gpu.mjs');
const [dist, backend, shots] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const server = await serve(dist), browser = await launchGpuBrowser('vulkan'), t0 = Date.now();
const log = (...a) => console.log(Math.round((Date.now() - t0) / 1000) + 's', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const bad = [];
const check = (name, ok, more) => { log(ok ? 'ok  ' : 'FAIL', name, more ?? ''); if (!ok) bad.push(name); };
const context = await browser.newContext({ viewport: { width: 400, height: 225 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
const page = await context.newPage(), errors = [];
page.setDefaultTimeout(300_000);
page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
const start = async (query) => {
  await page.goto(`${server.url}curbside-city/index.html?${query}${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
  await page.waitForFunction(() => window.curbsideDemo && document.body.dataset.scene === 'play' && curbsideDemo.pipeline.stats.draws > 0, null, { polling: 500 });
};
const now = () => page.evaluate(() => {
  const p = curbsideDemo.pipeline, d = p.perf.snapshot(), c = p.renderer.domElement;
  return { tier: p.tier, backend: p.backendName, on: p.governor.enabled, level: p.governor.level, scale: p.governor.budget.renderScale, ms: Math.round(p.governor.emaMs), canvas: `${c.width}x${c.height}`, draws: p.stats.draws, tris: p.stats.triangles, compiled: d.pipelines + d.computePipelines + d.programs, rebuilds: d.postRebuilds, kept: localStorage.getItem('curbside.quality') };
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = () => page.waitForFunction(() => !curbsideDemo.pipeline.isApplying && !document.querySelector('[data-curbside-applying]')?.checkVisibility(), null, { polling: 500 });
const press = async (key, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await wait(250); } };
const row = () => page.evaluate(() => { const r = document.querySelector('.ui-settings-sheet [data-setting=quality]'); return { at: r.classList.contains('is-focused') || r.matches('.focus, .is-focus, .active, [data-focus]') || r.className, chosen: r.querySelector('.is-selected')?.textContent, line: r.querySelector('small').textContent }; });
const pressText = (text) => page.evaluate((text) => { const b = [...document.querySelectorAll('button')].find((b) => b.checkVisibility() && b.textContent.trim() === text); if (!b) throw Error('no ' + text); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, text);
try {
  await start('map=city&play=1');
  const a = await now();
  log('started', a);
  check('a computer starts on High with the governor on', a.tier === 'high' && a.on);
  for (let i = 0; i < 12; i++) await wait(5000);
  const b = await now();
  log('a minute on', b);
  check('nothing compiled and no chain rebuilt while it adapted', b.compiled === a.compiled && b.rebuilds === a.rebuilds, [a.compiled, b.compiled, a.rebuilds, b.rebuilds]);
  // Another town: the same governor.
  await page.evaluate(() => { window.__gov = curbsideDemo.pipeline.governor; });
  await page.evaluate(() => curbsidePage.switchMap('lowkey'));
  await page.waitForFunction(() => curbsidePage.map === 'lowkey' && !curbsidePage.switching, null, { polling: 500, timeout: 900_000 });
  await wait(3000);
  const c = await now();
  log('Low Key', c, await page.evaluate(() => curbsidePage.crossings.map((x) => x.how)));
  check('the governor came along', await page.evaluate(() => window.__gov === curbsideDemo.pipeline.governor && window.__gov.enabled), [b.level, c.level]);
  // Settings with the keyboard.
  await press('Escape');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.checkVisibility() && b.textContent.trim() === 'Settings'));
  await page.mouse.click(...(await pressText('Settings')));
  await page.waitForSelector('.ui-settings-sheet [data-setting=quality]', { state: 'visible' });
  log('settings', await row());
  await page.evaluate(() => document.querySelector('.ui-settings-sheet [data-setting=quality]').scrollIntoView({ block: 'center' }));
  if (shots) await page.screenshot({ path: `${shots}/settings-${backend}.png` });
  await page.mouse.click(...(await pressText('Medium')));
  log('medium pressed', await row());
  check('nothing changes while Settings is open', (await now()).tier === 'high');
  await page.mouse.click(...(await pressText('Low')));
  await press('Escape');
  await wait(1500);
  await idle();
  await press('Escape');
  const d = await now();
  log('closed', d);
  check('Low is on after closing Settings', d.tier === 'low', d.tier);
  check('Low has its shadows', await page.evaluate(() => { let n = 0; curbsideDemo.scene?.traverse?.((o) => { if (o.isDirectionalLight && o.castShadow && o.visible) n++; }); return !curbsideDemo.scene || (n > 0 && curbsideDemo.pipeline.renderer.shadowMap.enabled); }));
  await wait(20000);
  const e = await now();
  check('nothing compiles once it is on', e.compiled === d.compiled, [d.compiled, e.compiled]);
  // Ultra scales inside its own chain: the governor has to reach it there, with nothing compiled.
  await page.evaluate(() => curbsideDemo.applyTier?.('ultra'));
  await wait(3000);
  await idle();
  const u = await now();
  await wait(45000);
  const v = await now();
  log('Ultra', u, v);
  if (v.tier === 'ultra') check('Ultra adapts without compiling or a new chain', v.compiled === u.compiled && v.rebuilds === u.rebuilds, [u.compiled, v.compiled, u.rebuilds, v.rebuilds]);
  await start('map=city&play=1');
  check('the next start is on Low', (await now()).tier === 'low');
  await start('map=city&play=1&tier=high');
  const f = await now();
  check('an address with ?tier= wins, and nothing adapts there', f.tier === 'high' && !f.on, [f.tier, f.on]);
  if (errors.length) { bad.push('page errors'); log('ERRORS', errors); }
} finally { await browser.close(); await server.close(); }
if (bad.length) { console.log('FAILED', bad); process.exit(1); }
console.log('ALL OK');

EOF_TOOL
before() { [ -d /tmp/w/before ] || { mkdir -p /tmp/w/before; git archive ${1:-008f780} | tar -x -C /tmp/w/before; ln -s $T/node_modules /tmp/w/before/node_modules; }; node /tmp/w/tools/build.mjs /tmp/w/before /tmp/w/dist-before; }
after() { node /tmp/w/tools/build.mjs $T /tmp/w/dist-after; }
after
timeout 2400 node /tmp/w/tools/quality.mjs /tmp/w/dist-after webgpu
