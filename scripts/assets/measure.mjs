import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { root, cache, inGroup, selectedGroup } from './inventory.mjs';
const group = selectedGroup();
const js = (
  await build({
    entryPoints: ['scripts/assets/rig.mjs'],
    write: false,
    bundle: true,
    format: 'iife',
    minify: true,
  })
).outputFiles[0].contents;
const rows = JSON.parse(readFileSync(join(cache, 'models.json'))).filter(
  (r) => inGroup(r, group) && r.gzip - r.rounded > 10000,
);
if (!rows.length) throw Error('No candidate models for group ' + group + '. Run inventory.mjs first.');
const data = new Map();
const hashes = {};
for (const { name } of rows)
  for (const dir of ['source', 'rounded']) {
    const buf = readFileSync(join(dir === 'source' ? root : join(cache, dir), name));
    (hashes[name] ??= []).push(createHash('sha256').update(buf).digest('hex'));
    data.set('/' + dir + '/' + name, gzipSync(buf, { level: 9 }));
  }
const server = createServer((req, res) => {
  const file = data.get(req.url);
  if (file) {
    res.writeHead(200, {
      'Content-Type': 'model/gltf-binary',
      'Content-Encoding': 'gzip',
      'Content-Length': file.length,
      'Cache-Control': 'no-store',
    });
    res.end(file);
  } else if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<link rel="icon" href="data:,">');
  } else res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const prefix = group === 'first' ? '' : group + '-';
const browser = await launchGpuBrowser('vulkan');
try {
  for (const mode of ['phone', 'webgl', 'webgpu']) {
    if (mode === 'phone' && process.argv.includes('--visual-only')) continue;
    const report = join(cache, prefix + mode + '.json'),
      results = {};
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    p.on('pageerror', (e) => console.log(e.message));
    await p.goto('http://127.0.0.1:' + server.address().port);
    await p.addScriptTag({ content: new TextDecoder().decode(js) });
    const local = mode === 'phone';
    if (local) {
      const session = await p.context().newCDPSession(p);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 45,
        downloadThroughput: 1250000,
        uploadThroughput: 250000,
      });
      await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await p.evaluate((url) => window.bench(url), '/source/' + rows[0].name);
    } else await p.evaluate((gl) => window.init(gl), mode === 'webgl');
    for (const { name } of rows) {
      try {
        if (local) {
          const times = { source: [], rounded: [] };
          for (let i = 0; i < 4; i++)
            for (const dir of i % 2 ? ['rounded', 'source'] : ['source', 'rounded']) {
              times[dir].push(await p.evaluate((url) => window.bench(url), '/' + dir + '/' + name));
            }
          results[name] = times;
        } else results[name] = await p.evaluate((s) => window.compare(s), name);
      } catch (e) {
        results[name] = { error: e.message.slice(0, 180) };
        process.exitCode = 1;
      }
      results[name].hashes = hashes[name];
      writeFileSync(report, JSON.stringify(results, null, 2));
      console.log(mode, name, JSON.stringify(results[name]).slice(0, 145));
    }
    await p.close();
  }
} finally {
  await browser.close();
  server.close();
}
