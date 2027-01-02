// Run locally by default. Only an explicitly requested hardware run writes into public.
import { createHash } from 'node:crypto';
import { createServer, preview } from 'vite';
import { launchGpuBrowser, realGpu } from './headless-gpu.mjs';
import {
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
const option = (key, fallback) =>
  process.argv.find((a) => a.startsWith('--' + key + '='))?.slice(key.length + 3) ?? fallback;
const publish = process.argv.includes('--publish');
const root = resolve(publish ? 'examples/public/quality' : option('out', 'node_modules/.quality'));
if (!publish && root.startsWith(resolve('examples/public')))
  throw Error('A preview belongs outside the public folder');
if (publish && (!realGpu || !option('machine', '')))
  throw Error('Use FRESNEL_GPU=1 and --machine=... on the reference GPU');
const built = process.argv.includes('--built');
// Cache raw samples outside the gallery only for an opt-in, repeatable software build.
const resume = process.argv.includes('--resume');
if (resume && (!built || publish || realGpu || process.argv.includes('--time')))
  throw Error('Resume requires --built with untimed software previews');
const server = built
  ? await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  : await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
if (!built) await server.listen();
const browser = await launchGpuBrowser();
const width = publish ? 960 : Number(option('width', '640')),
  height = Math.round((width * 9) / 16);
const first = ['open-water', 'grass', 'fur', 'fire-volume', 'clustered-lighting'];
const json = (file, data) => {
  writeFileSync(file + '.part', JSON.stringify(data) + '\n');
  renameSync(file + '.part', file);
};
const bytes = (path) =>
  readdirSync(path).reduce((n, f) => {
    const p = join(path, f),
      s = statSync(p);
    return n + (s.isDirectory() ? bytes(p) : s.size);
  }, 0);
let failures = 0;
try {
  const modules = built
    ? await createServer({
        server: { middlewareMode: true, hmr: false },
        optimizeDeps: { noDiscovery: true },
        logLevel: 'error',
      })
    : server;
  const { FEATURES } = await modules.ssrLoadModule('/features/catalog.ts');
  const { levels, runQuery, offSwitch, detailRect } =
    await modules.ssrLoadModule('/features/compare/data.ts');
  const { ENGINE_VERSION: version } = await modules.ssrLoadModule(
    '/@fs/' + process.cwd() + '/src/version.ts',
  );
  if (built) await modules.close();
  const request = option('page', 'all');
  const slugs = FEATURES.map((f) => f.slug);
  const softwarePages = () => {
    if (publish || realGpu) throw Error('Use --page=software for software previews only');
    const file = 'examples/public/quality/index.json';
    const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    return slugs.filter((slug) => Object.values(current[slug] ?? {}).every((pair) => pair.on?.software));
  };
  const pages =
    request === 'all'
      ? slugs
      : request === 'first'
        ? first
        : request === 'software'
          ? softwarePages()
          : request.split(',');
  if (!pages.every((s) => slugs.includes(s))) throw Error('Unknown feature');
  const tiers = publish ? levels : option('levels', levels.join(',')).split(',');
  if (!tiers.every((s) => levels.includes(s))) throw Error('Unknown quality');
  mkdirSync(root, { recursive: true });
  const indexFile = join(root, 'index.json');
  const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
  for (const slug of pages) {
    const dir = join(root, slug);
    mkdirSync(dir, { recursive: true });
    const report = {
      device: publish ? option('machine') : 'Software preview',
      date: new Date().toISOString().slice(0, 10),
      version,
      size: width + ' × ' + height,
      rows: {},
    };
    const pictures = new Map();
    const cache = join(root + '.progress', slug);
    if (resume) mkdirSync(cache, { recursive: true });
    const area = detailRect(slug, width, height);
    const buildKey = resume
      ? createHash('sha256')
          .update(readFileSync(join('dist-demo/features', slug, 'index.html')))
          .update(
            JSON.stringify([
              'frame-counts-1',
              width,
              height,
              version,
              process.argv.includes('--webgl'),
              ...(area ? [area] : []),
            ]),
          )
          .digest('hex')
      : '';
    let last;
    for (const tier of tiers) {
      const pair = (report.rows[tier] = {});
      for (const off of offSwitch[slug] ? [false, true] : [false]) {
        const key = off ? 'off' : 'on',
          picture = tier + '-' + key + '.webp';
        const save = (buffer, sample, reading) => {
          const same =
            last &&
            !off &&
            sample.reduce((s, v, i) => s + Math.abs(v - last.sample[i]), 0) / sample.length < 1.4
              ? last.tier
              : undefined;
          if (!off) last = { tier, sample };
          pair[key] = { ...reading, picture, same, software: !realGpu || undefined };
          pictures.set(picture, buffer);
        };
        const checkpoint = join(cache, picture + '.json');
        if (resume && existsSync(checkpoint)) {
          const cached = JSON.parse(readFileSync(checkpoint, 'utf8'));
          if (cached.buildKey === buildKey) {
            save(Buffer.from(cached.data, 'base64'), cached.sample, cached.reading);
            console.log(slug, tier, key, 'resumed');
            continue;
          }
        }
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
        page.setDefaultTimeout(Number(option('timeout', '90000')));
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
        page.on('console', (m) => {
          if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico'))
            errors.push(m.location().url.slice(-110) + ' ' + m.text().slice(0, 180));
        });
        try {
          const run = async (mode) => {
            const q = runQuery(slug, tier, off, mode);
            if (!publish && process.argv.includes('--webgl')) q.set('backend', 'webgl');
            await page.goto(server.resolvedUrls.local[0] + 'features/' + slug + '/index.html?' + q, {
              waitUntil: 'domcontentloaded',
            });
            const result = await page.waitForFunction(() => window.__qualityResult, null, { polling: 150 });
            const r = await result.jsonValue();
            if (errors.length || r.error) throw Error(errors[0] || r.error);
            return r;
          };
          const photo = await run('photo');
          // Keep overlays, hidden texture canvases and diagnostics out of the reference.
          await page.evaluate(() => {
            const area = (c) => c.getBoundingClientRect().width * c.getBoundingClientRect().height;
            const largest = [...document.querySelectorAll('canvas')].sort((a, b) => area(b) - area(a))[0];
            if (!largest || !area(largest)) throw Error('No visible scene canvas');
            largest.dataset.reference = '1';
          });
          const canvas = page.locator('canvas[data-reference]');
          await page.addStyleTag({
            content:
              'html,body{overflow:hidden!important}body *{visibility:hidden!important}body canvas[data-reference]{visibility:visible!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important}',
          });
          await canvas.waitFor();
          const png = await page.screenshot({ type: 'png' });
          const { data, sample, range } = await page.evaluate(
            async ({ encoded, area }) => {
              const image = new Image();
              image.src = 'data:image/png;base64,' + encoded;
              await image.decode();
              const c = document.createElement('canvas');
              c.width = image.width;
              c.height = image.height;
              const ctx = c.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(image, 0, 0);
              let data;
              for (let q = 0.91; q > 0.29; q -= 0.08) {
                data = c.toDataURL('image/webp', q).split(',')[1];
                if (data.length <= 200000) break;
              }
              c.width = 96;
              c.height = 54;
              if (area) ctx.drawImage(image, area.x, area.y, area.w, area.h, 0, 0, 96, 54);
              else ctx.drawImage(image, 0, 0, 96, 54);
              const sample = [...ctx.getImageData(0, 0, 96, 54).data].filter((_, i) => i % 4 !== 3);
              const ranges = [0, 1, 2].map((channel) => {
                const values = sample.filter((_, i) => i % 3 === channel);
                return Math.max(...values) - Math.min(...values);
              });
              return { data, sample, range: Math.max(...ranges) };
            },
            { encoded: png.toString('base64'), area },
          );
          if (range < 12) throw Error('Flat picture');
          const buffer = Buffer.from(data, 'base64');
          if (buffer.length > 150000) throw Error('Picture exceeds 150 kB');
          if (publish) {
            const device = await page.evaluate(async () => {
              const a = await navigator.gpu?.requestAdapter();
              return JSON.stringify([a?.info?.vendor, a?.info?.architecture, a?.info?.description]);
            });
            if (
              (photo.backend !== 'WebGPU' && !(slug === 'sound-studio' && photo.backend === 'Canvas 2D')) ||
              !device ||
              /swiftshader|software|llvmpipe|null,null,null/i.test(device)
            )
              throw Error('Hardware WebGPU required');
          }
          // Software previews can describe the work in the exact captured frame.
          // Keep the hardware-only publishing path and all clock readings separate.
          const { backend, resolution, draws, triangles, memory, shaders } = photo;
          const reading =
            publish || process.argv.includes('--time')
              ? await run('test')
              : { backend, resolution, draws, triangles, memory, shaders };
          save(buffer, sample, reading);
          if (resume) json(checkpoint, { buildKey, sample, data, reading });
          console.log(
            slug,
            tier,
            key,
            photo.backend,
            buffer.length,
            pair[key].same ? 'looks like ' + pair[key].same : '',
          );
        } catch (e) {
          pair[key] = { error: String(errors[0] || e.message).slice(0, 150) };
          console.error(slug, tier, key, pair[key].error);
          failures++;
        } finally {
          await page.close();
        }
      }
    }
    if (publish && Object.values(report.rows).some((p) => p.on?.error || p.off?.error)) {
      console.error('Incomplete capture, preserving previous reference for ' + slug);
      continue;
    }
    for (const [picture, buffer] of pictures) writeFileSync(join(dir, picture), buffer);
    json(join(dir, 'report.json'), report);
    index[slug] = report.rows;
    json(indexFile, index);
  }
  const size = bytes(root);
  console.log(root, size, 'bytes');
  if (size > 25 * 1024 * 1024) throw Error('Comparison data over 25 MiB');
  if (failures) process.exitCode = 1;
} finally {
  await browser.close();
  if (built) server.httpServer.close();
  else await server.close();
}
