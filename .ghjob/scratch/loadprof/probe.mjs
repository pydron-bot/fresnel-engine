// node probe.mjs --dist= --backend= --map= --mode=plain|profile [--parallel] --out=
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.env.REPO;
const { launchGpuBrowser } = await import(pathToFileURL(join(root, 'scripts/headless-gpu.mjs')));
const arg = (n, or) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? or;
const dist = resolve(arg('dist')), backend = arg('backend'), map = arg('map'), mode = arg('mode', 'plain'), fake = process.argv.includes('--parallel'), out = arg('out');
const here = new URL('.', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try { const body = await readFile(join(dist, path)); res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(body); } catch { res.writeHead(404).end(); }
});
await new Promise((d) => server.listen(0, '127.0.0.1', d));
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /^\[(Curbside|prof)/.test(m.text())) console.log(`console ${m.type()}:`, m.text().slice(0, 300)); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  let profile = null, metrics = null;
  if (mode === 'profile') {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await page.exposeBinding('__profStart', async () => { await cdp.send('Profiler.start'); });
    await page.exposeBinding('__profStop', async () => { ({ profile } = await cdp.send('Profiler.stop')); metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])); });
  }
  await page.addInitScript(`window.__optIn = ${JSON.stringify({ records: mode === 'profile', fakeParallel: fake, whatIf: process.argv.includes('--whatif') })};\n${readFileSync(join(here, 'inpage.js'), 'utf8')}`);
  await page.goto(`http://127.0.0.1:${server.address().port}/curbside-city/index.html?map=${map}&tier=high&backend=${backend}&play=1&view=chase&fresneldev=1`);
  await page.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 900000, polling: 1000 });
  const boot = await page.evaluate(() => window.curbsideBootTimings[0]);
  console.log(`RUN ${backend} ${map} ${mode}${fake ? ' parallel-stub' : ''}${process.argv.includes('--whatif') ? ' WHAT-IF' : ''}: total ${boot.total.toFixed(0)}`, JSON.stringify(boot.notes));
  console.log('  steps', boot.steps.filter((s) => s.ms > 30).map((s) => `${s.step.trim()}=${s.ms.toFixed(0)}`).join('; '));
  const ext = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const d = g?.getExtension('WEBGL_debug_renderer_info'); return { parallel: !!g?.getSupportedExtensions()?.includes('KHR_parallel_shader_compile'), gl: g && d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : null, ua: navigator.userAgent }; });
  console.log('  browser', JSON.stringify(ext));
  if (profile) {
    const sum = await page.evaluate(() => window.__summary());
    if (arg('texts')) { const n = await page.evaluate(() => window.__texts.length); const t = []; for (let i = 0; i < n; i += 100) t.push(...await page.evaluate((i) => window.__texts.slice(i, i + 100), i)); writeFileSync(arg('texts'), JSON.stringify(t)); }
    console.log('  what-if skipped', sum.skipped);
    const raw = { backend, map, fake, boot, metrics, sum, profile: compact(profile) };
    writeFileSync(out, gzipSync(JSON.stringify(raw), { level: 9 }));
    console.log(`  samples ${profile.samples.length} nodes ${profile.nodes.length} builds ${sum.builds.length} texts ${sum.texts.length}; ${out}`);
  }
} finally { await browser.close(); server.closeAllConnections(); server.close(); }

function compact(p) {
  const fns = new Map(), F = [], index = new Map(), N = [];
  p.nodes.forEach((n, i) => { index.set(n.id, i); const c = n.callFrame, k = `${c.functionName}|${c.url}|${c.lineNumber}|${c.columnNumber}`; let f = fns.get(k); if (f === undefined) { fns.set(k, (f = F.length)); F.push([c.functionName, c.url.split('/').pop(), c.lineNumber, c.columnNumber]); } N.push([f, -1]); });
  p.nodes.forEach((n, i) => { for (const c of n.children ?? []) N[index.get(c)][1] = i; });
  return { F, f: N.map((n) => n[0]), up: N.map((n) => n[1]), s: p.samples.map((s) => index.get(s)), d: p.timeDeltas, start: p.startTime, end: p.endTime };
}
