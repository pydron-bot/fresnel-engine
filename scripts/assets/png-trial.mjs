// Measure PNG re-packing separately. Both sides take the native image path.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { cache, root } from './inventory.mjs';
import { repackPng } from './png.mjs';
import { pixels } from './texture.mjs';
const names = ['curbside/vehicle_decals.png', ...['room', 'weather', 'burn'].map((n) => 'signoff/' + n + '-light.png')];
const files = new Map(),
  rows = {};
const digest = (b) => createHash('sha256').update(b).digest('hex');
mkdirSync(cache, { recursive: true });
for (const name of names) {
  const a = readFileSync(join(root, name)),
    b = repackPng(a);
  const before = await pixels(a),
    after = await pixels(b);
  if (!before.data.equals(after.data)) throw Error('Decoded pixels differ for ' + name);
  const gzip = [a, b].map((bytes) => gzipSync(bytes, { level: 9 }));
  gzip.forEach((data, i) => files.set('/' + i + '/' + name, data));
  let bytes = 0,
    w = before.width,
    h = before.height;
  while (true) {
    bytes += w * h * 4;
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  rows[name] = {
    hash: [digest(a), digest(b)],
    source: a.length,
    packed: b.length,
    gzip: gzip.map((x) => x.length),
    bytes,
    ms: [[], []],
  };
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<link rel="icon" href="data:,">');
    return;
  }
  const file = files.get(path);
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Encoding': 'gzip',
    'Content-Length': file.length,
    'Cache-Control': 'no-store',
  });
  res.end(file);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ headless: true });
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await p.goto('http://127.0.0.1:' + server.address().port);
  const session = await p.context().newCDPSession(p);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 45,
    downloadThroughput: 1250000,
    uploadThroughput: 250000,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (let round = 0; round < 6; round++)
    for (const [name, row] of Object.entries(rows)) {
      const values = await p.evaluate(
        async ({ name, round }) => {
          const images = [],
            ms = [];
          for (const i of round % 2 ? [1, 0] : [0, 1]) {
            const im = (images[i] = new Image()),
              t = performance.now();
            im.src = '/' + i + '/' + name + '?round=' + round;
            await im.decode();
            ms[i] = Math.round(performance.now() - t);
          }
          if (round === 0) {
            const data = images.map((im) => {
              const g = new OffscreenCanvas(im.width, im.height).getContext('2d');
              g.drawImage(im, 0, 0);
              return g.getImageData(0, 0, im.width, im.height).data;
            });
            if (data[0].length !== data[1].length) throw Error(name);
            for (let i = 0; i < data[0].length; i++)
              if (data[0][i] !== data[1][i]) throw Error('Browser pixel differs ' + name);
          }
          return ms;
        },
        { name, round },
      );
      values.forEach((x, i) => row.ms[i].push(x));
      console.log(name, round, ...values);
    }
  writeFileSync(join(cache, 'png-trial.json'), JSON.stringify(rows, null, 2));
} finally {
  await browser.close();
  server.close();
}
