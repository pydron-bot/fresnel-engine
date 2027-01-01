// Capture the unmodified visitor URL at ten seconds. Keep a separate settled frame for slow starts.
import { preview } from 'vite';
import { existsSync, readdirSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { launchGpuBrowser } from './headless-gpu.mjs';

const option = (name, initial = '') =>
  process.argv.find((s) => s.startsWith('--' + name + '='))?.split('=')[1] ?? initial;
const timeout = Number(option('timeout', '180000'));
const backend = option('backend');
const folder = process.env.ROADMAP_SHOTS;
const build = option('build', 'dist-demo');
if (!folder) throw Error('Set ROADMAP_SHOTS to a local directory');
const paths = { home: 'index.html', catalog: 'features/index.html' };
for (const slug of readdirSync(join(build, 'features')).sort()) {
  const path = 'features/' + slug + '/index.html';
  if (existsSync(join(build, path))) paths[slug] = path;
}
// Compare only the document and direct startup dependencies. An in-game
// download or graphics driver delay belongs in the browser results instead.
if (option('baseline')) {
  const sizes = new Map();
  function startup(file) {
    const files = new Set([file]);
    for (const [tag] of readFileSync(file, 'utf8').matchAll(/<(?:link|script)\b[^>]*>/g)) {
      const url = tag.match(/\b(?:src|href)="([^"]+)"/)?.[1];
      if (url?.startsWith('.') && /\.(?:js|css)$/.test(url)) files.add(resolve(dirname(file), url));
    }
    let bytes = 0;
    for (const f of files) {
      if (!sizes.has(f)) sizes.set(f, gzipSync(readFileSync(f)).length);
      bytes += sizes.get(f);
    }
    return { files: files.size, bytes };
  }
  const delta = Object.entries(paths).map(([name, path]) => {
    const before = startup(join(option('baseline'), path)),
      after = startup(join(build, path));
    return { name, before, after, requests: after.files - before.files, bytes: after.bytes - before.bytes };
  });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'startup.json'), JSON.stringify(delta, null, 2) + '\n');
  console.log(
    delta.length,
    'pages, request delta',
    Math.min(...delta.map((d) => d.requests)),
    Math.max(...delta.map((d) => d.requests)),
  );
  console.log(
    'Largest byte deltas',
    delta
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 5)
      .map((d) => [d.name, d.bytes]),
  );
  process.exit(0);
}
const sizes = { phone: [390, 844], desktop: [1280, 800] };
const wanted = option('page') ? option('page').split(',') : Object.keys(paths);
const devices = option('device') ? [option('device')] : Object.keys(sizes);
async function visit(browser, base, name, device) {
  const directory = join(folder, device);
  mkdirSync(directory, { recursive: true });
  const prefix = join(directory, name);
  if (process.argv.includes('--resume') && existsSync(prefix + '.json')) return;
  const [width, height] = sizes[device],
    phone = device === 'phone';
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: phone,
    isMobile: phone,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  const start = Date.now();
  try {
    const url = new URL(paths[name], base);
    if (backend) url.searchParams.set('backend', backend);
    await page.goto(url.href, { waitUntil: 'commit' });
    await page.waitForTimeout(Math.max(0, 10000 - (Date.now() - start)));
    const shot = async (suffix) => page.screenshot({ path: prefix + suffix + '.jpg', quality: 85, timeout });
    // The loader can finish while the compositor waits for GPU work.
    const atDeadline = page
      .evaluate(() =>
        document.querySelector('#lab-loader, #loading:not(.hidden):not([hidden])')?.textContent?.trim().slice(-120),
      )
      .catch(() => undefined);
    await shot('');
    const captureMs = Date.now() - start;
    const screen = () =>
      page.evaluate(() => {
        const loading = document.querySelector('#lab-loader:not(.ll-hide), #loading:not(.hidden):not([hidden])');
        const clipped = [];
        for (const el of document.querySelectorAll('button,select,label,h1,h2,p,a,.pill,output')) {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height || box.top > innerHeight || box.bottom < 0 || el.closest('.collapsed,[hidden]'))
            continue;
          if (
            box.left < -1 ||
            box.right > innerWidth + 1 ||
            (el.scrollWidth > el.clientWidth + 2 && el.clientWidth && getComputedStyle(el).overflowX === 'hidden')
          )
            clipped.push(el.id || el.title || el.textContent.trim().slice(0, 42));
        }
        const nav = performance.getEntriesByType('navigation')[0];
        return {
          title: document.title,
          loading: loading?.innerText.slice(-120),
          overflow: document.documentElement.scrollWidth - innerWidth,
          clipped: [...new Set(clipped)].slice(0, 8),
          panel: !!document.querySelector('.lab-panel:not(.collapsed)'),
          bar: document.querySelector('.lab-bar')?.innerText.slice(0, 100),
          loadMs: Math.round(nav.loadEventEnd),
          firstPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
          requests: performance.getEntriesByType('resource').length,
          bytes: performance
            .getEntriesByType('resource')
            .reduce((sum, r) => sum + r.encodedBodySize, nav.encodedBodySize),
        };
      });
    const initial = await screen();
    initial.loading ??= await atDeadline;
    if (initial.loading !== undefined || process.argv.includes('--ready')) {
      await page
        .waitForSelector('#lab-loader, #loading:not(.hidden):not([hidden])', { state: 'hidden', timeout })
        .catch(() => {});
      await page.waitForTimeout(400);
      await shot('-ready');
    }
    const final = existsSync(prefix + '-ready.jpg') ? await screen() : initial;
    const result = {
      name,
      device,
      url: url.pathname + url.search,
      captureMs,
      settledMs: Date.now() - start,
      initial,
      final,
      errors: [...new Set(errors)].slice(0, 6),
    };
    writeFileSync(prefix + '.json', JSON.stringify(result, null, 2) + '\n');
    console.log(
      device,
      name,
      captureMs,
      initial.loading !== undefined ? 'loading' : '',
      final.clipped.join(','),
      result.errors.length ? 'errors ' + result.errors.length : '',
    );
  } finally {
    await page.close().catch(() => {});
  }
}
async function sheet(device) {
  const dir = join(folder, device);
  const entries = wanted.filter((n) => existsSync(join(dir, n + '.json')));
  const phone = device === 'phone',
    w = phone ? 151 : 290,
    h = phone ? 327 : 181,
    columns = phone ? 10 : 6;
  const rows = Math.ceil(entries.length / columns),
    images = [],
    log = [];
  if (!entries.length) return;
  for (const [index, n] of entries.entries()) {
    const prefix = join(dir, n);
    const data = JSON.parse(readFileSync(prefix + '.json', 'utf8'));
    const left = (index % columns) * w,
      top = Math.floor(index / columns) * (h + 23);
    const label = n + (data.initial.loading !== undefined ? ' *' : '');
    const flag = data.errors.length || data.final.loading !== undefined;
    const image = prefix + (option('at') === 'ready' && existsSync(prefix + '-ready.jpg') ? '-ready' : '') + '.jpg';
    images.push({
      left,
      top,
      input: Buffer.from(
        `<svg width="${w}" height="23"><text x="4" y="16" font-family="sans-serif" font-size="12" fill="${flag ? '#ff9b65' : '#ffffff'}">${label}</text></svg>`,
      ),
    });
    images.push({
      left,
      top: top + 23,
      input: await sharp(image)
        .resize(w - 2, h, { fit: 'fill' })
        .png()
        .toBuffer(),
    });
    log.push(data);
  }
  const filename = join(folder, device + '-' + option('at', 'ten'));
  await sharp({ create: { width: w * columns, height: (h + 23) * rows, channels: 3, background: '#121b26' } })
    .composite(images)
    .jpeg({ quality: 92 })
    .toFile(filename + '.jpg');
  writeFileSync(filename + '.json', JSON.stringify(log, null, 2) + '\n');
  console.log(device, entries.length, 'of', Object.keys(paths).length);
}
if (!process.argv.includes('--sheet')) {
  const server = await preview({
    build: { outDir: resolve(build) },
    preview: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  let browser;
  try {
    for (const n of wanted) {
      if (!paths[n]) throw Error('Unknown page ' + n);
      for (const device of devices) {
        if (!browser?.isConnected()) browser = await launchGpuBrowser();
        try {
          await visit(browser, server.resolvedUrls.local[0], n, device);
        } catch (e) {
          console.error(n, device, e.message.slice(0, 220));
          process.exitCode = 1;
          await browser.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}
for (const device of devices) await sheet(device);
