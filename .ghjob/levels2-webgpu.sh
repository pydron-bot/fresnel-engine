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
    // Real time for the GPU between frames: the light round the scene is baked a step each time it has finished.
    for (let i = 0; i < (v.settle ?? 0); i++) { await new Promise((r) => setTimeout(r, 1500)); await step(page, 3, 0); }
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
cat > /tmp/w/tools/levels.mjs <<'EOF_TOOL'
// node levels.mjs DIST BACKEND TIER...: every level the governor has, up and down, in play: nothing may compile.
const { serve } = await import(process.env.TREE + '/scripts/visual/run.mjs');
const { launchGpuBrowser } = await import(process.env.TREE + '/scripts/headless-gpu.mjs');
const [dist, backend, ...tiers] = process.argv.slice(2);
const server = await serve(dist), browser = await launchGpuBrowser('vulkan'); let bad = 0;
try {
  for (const tier of tiers) {
    const context = await browser.newContext({ viewport: { width: 400, height: 225 }, serviceWorkers: 'block' });
    await context.addInitScript((t) => localStorage.setItem('curbside.quality', JSON.stringify({ choice: t, ran: {}, starts: 0 })), tier);
    const page = await context.newPage();
    page.setDefaultTimeout(400_000);
    page.on('pageerror', (e) => { bad++; console.log('ERROR', e.message.slice(0, 200)); });
    await page.goto(`${server.url}curbside-city/index.html?map=city&play=1${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
    await page.waitForFunction(() => window.curbsideDemo && document.body.dataset.scene === 'play' && curbsideDemo.pipeline.stats.draws > 0, null, { polling: 500 });
    await new Promise((r) => setTimeout(r, 15000));
    const now = () => page.evaluate(() => { const p = curbsideDemo.pipeline, d = p.perf.snapshot(), c = p.renderer.domElement; return { tier: p.tier, on: p.governor.enabled, level: p.governor.level, scale: +p.governor.budget.renderScale.toFixed(2), canvas: `${c.width}x${c.height}`, inside: p.post?.nodes?.taau?.internalScale, compiled: d.pipelines + d.computePipelines + d.programs, rebuilds: d.postRebuilds }; });
    const first = await now(); console.log(backend, tier, 'start', JSON.stringify(first));
    // Frames far too slow until it steps down, then easy ones until it is back up.
    for (const [ms, to] of [[60, 5], [6, 0]]) for (let i = 0; i < 6; i++) {
      const before = (await now()).level; if (before === to) break;
      await page.evaluate(([ms, before]) => { const g = curbsideDemo.pipeline.governor; for (let k = 0; k < 60000 && g.level === before; k++) g.sample({ frameMs: ms / (g.level + 1) }); }, [ms, before]);
      await new Promise((r) => setTimeout(r, 6000));
      console.log(backend, tier, JSON.stringify(await now()));
    }
    // A processor that is what's slow: down to the last level, and back by trials, each level drawn for a while.
    const seq = [];
    await page.evaluate(() => curbsideDemo.pipeline.governor.pause());
    for (let i = 0; i < 12; i++) {
      seq.push(await page.evaluate(() => { const g = curbsideDemo.pipeline.governor, was = g.level; for (let k = 0; k < 400 && g.level === was; k++) g.sample({ frameMs: 40 }); return g.level; }));
      await new Promise((r) => setTimeout(r, 2500));
    }
    console.log(backend, tier, 'trials', seq.join(' '), JSON.stringify(await now()));
    const last = await now(), ok = last.compiled === first.compiled && last.rebuilds === first.rebuilds;
    if (!ok) bad++;
    console.log(ok ? 'ok   nothing compiled, no new chain' : 'FAIL compiled', tier);
    await context.close();
  }
} finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);

EOF_TOOL
before() { [ -d /tmp/w/before ] || { mkdir -p /tmp/w/before; git archive ${1:-008f780} | tar -x -C /tmp/w/before; ln -s $T/node_modules /tmp/w/before/node_modules; }; node /tmp/w/tools/build.mjs /tmp/w/before /tmp/w/dist-before; }
after() { node /tmp/w/tools/build.mjs $T /tmp/w/dist-after; }
after; timeout 1500 node /tmp/w/tools/levels.mjs /tmp/w/dist-after webgpu high ultra medium low
