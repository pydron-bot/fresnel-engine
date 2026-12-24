/**
 * Where Curbside's loading time goes, from a built `dist-demo/` in headless Chromium:
 *   node scripts/load-probe.mjs [--dist=dist-demo] [--backend=webgpu|webgl] [--tier=phone] [--query=instanceTwins=0] [--profile]
 * Prints the boot steps the game times itself, and with --profile the functions the main thread spent it in.
 * Software rendering: compare two builds with it, not with a phone.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';

const arg = (name, or) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? or;
const dist = resolve(arg('dist', 'dist-demo'));
const backend = arg('backend', 'webgpu');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    const body = await readFile(join(dist, path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 725, height: 331 } });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  const twins = {};
  page.on('console', (m) => {
    const t = m.text();
    if (!t.startsWith('[instanceTwins]')) return;
    const k = t.replace(/^\[instanceTwins\] same .*/, 'same');
    twins[k] = (twins[k] ?? 0) + 1;
  });
  const cdp = await page.context().newCDPSession(page);
  if (process.argv.includes('--profile')) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
  }
  const query = `?play=1&view=chase&tier=${arg('tier', 'phone')}&seed=17&backend=${backend}&${arg('query', '')}`;
  await page.goto(`http://127.0.0.1:${server.address().port}/curbside-city/index.html${query}`);
  await page.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 240000 });
  const boot = await page.evaluate(() => window.curbsideBootTimings[0]);
  console.log(`${backend}: ${(boot.total / 1000).toFixed(1)} s`, JSON.stringify(boot.notes));
  for (const s of boot.steps) if (s.ms > 30) console.log(`${(s.ms / 1000).toFixed(2).padStart(7)} s  ${s.parallel ? '| ' : ''}${s.step}`);
  if (Object.keys(twins).length) console.log('reused builds against three\'s own:', JSON.stringify(twins, null, 1));
  if (process.argv.includes('--profile')) {
    const { profile } = await cdp.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map((n) => [n.id, { ...n, self: 0 }]));
    profile.samples.forEach((id, i) => (nodes.get(id).self += profile.timeDeltas[i] / 1000));
    const self = {};
    const all = {};
    const name = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}:${n.callFrame.columnNumber}`;
    const walk = (n, seen) => {
      const k = name(n);
      const top = !seen.has(k);
      const next = top ? new Set(seen).add(k) : seen;
      let total = n.self;
      for (const c of n.children ?? []) total += walk(nodes.get(c), next);
      self[k] = (self[k] ?? 0) + n.self;
      if (top) all[k] = (all[k] ?? 0) + total;
      return total;
    };
    walk(nodes.get(profile.nodes[0].id), new Set());
    for (const [title, t] of [['self', self], ['with callees', all]]) {
      console.log(`\n${title}, ms:`);
      for (const [k, v] of Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`${v.toFixed(0).padStart(7)}  ${k}`);
    }
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
