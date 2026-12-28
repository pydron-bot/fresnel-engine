#!/usr/bin/env node
/**
 * Writes the book of Curbside's shaders (`examples/public/assets/curbside/shaders/<tier>.json`): every pipeline each
 * town compiles, noted while a browser loads the town. The game compiles from it behind its loading screen, so that
 * none is left for the road (`examples/curbside-city/roadShaders.ts`). Again after a change to a shader: an old book
 * does no harm, but what has changed is compiled on the road.
 *
 *   npx vite build --config vite.curbside.config.ts --outDir DIR
 *   npx vite-node scripts/curbside-shader-book.mjs --dir=DIR [--tier=phone] [--maps=city,sterling,...] [--check]
 *
 * Each town is noted twice: as a GPU that filters 32-bit float textures has it, and as one that doesn't (many phones).
 * --check writes nothing, and says how many of each town's shaders are in the book as it is; it fails below nine in ten.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { serve } from './curbside-drive.mjs';
import { bookOf, NO_FLOAT_FILTER } from '../src/webgpu/core/shaderBook.ts';

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || 'true']; }));
const tier = args.tier ?? 'phone';
const maps = (args.maps ?? 'city,sterling,palmera,lowkey,northridge,northpass').split(',');
/** What the second GPU lacks: the first of these is what counts, the others go with it. */
const WITHOUT = ['float32-filterable', 'float32-blendable', 'subgroups', 'texture-formats-tier1', 'texture-formats-tier2', 'texture-compression-bc', 'dual-source-blending'];
const file = args.out ?? `examples/public/assets/curbside/shaders/${tier}.json`;

/** In the page, before its scripts: notes what every render pipeline is made of. */
function note() {
  const proto = window.GPUDevice?.prototype, codes = new WeakMap(), entries = new WeakMap(), groups = new WeakMap();
  window.__noted = [];
  if (!proto) return;
  const wrap = (name, after) => { const f = proto[name]; proto[name] = function (d) { const r = f.call(this, d); after(d, r); return r; }; };
  wrap('createShaderModule', (d, m) => codes.set(m, d.code));
  wrap('createBindGroupLayout', (d, l) => entries.set(l, [...d.entries]));
  wrap('createPipelineLayout', (d, l) => groups.set(l, [...d.bindGroupLayouts].map((g) => entries.get(g))));
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) wrap(name, (d) => {
    const { label: _, ...rest } = d;
    const of = groups.get(d.layout);
    if (of) window.__noted.push({ vertex: codes.get(d.vertex.module), fragment: d.fragment ? codes.get(d.fragment.module) : null, groups: of, state: JSON.parse(JSON.stringify({ ...rest, layout: 0, vertex: { ...d.vertex, module: 0 }, ...(d.fragment ? { fragment: { ...d.fragment, module: 0 } } : {}) })) });
  });
}

const { server, origin } = await serve(args.dir ?? 'dist-curbside');
const levels = {};
for (const map of maps) for (const without of [[], WITHOUT]) {
  const level = map + (without.length ? NO_FLOAT_FILTER : '');
  // (A browser each: nothing a town leaves behind is counted as the next one's, and its memory is given back.)
  const browser = await launchGpuBrowser('vulkan');
  try {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 0.5 });
    const page = await context.newPage();
    await page.addInitScript(note);
    if (without.length) await page.addInitScript((names) => {
      const proto = window.GPUAdapter?.prototype, { get } = Object.getOwnPropertyDescriptor(proto, 'features');
      Object.defineProperty(proto, 'features', { get() { return new Set([...get.call(this)].filter((f) => !names.includes(f))); } });
    }, without);
    await page.goto(`${origin}${args.page ?? '/index.html'}?map=${map}&play=1&tier=${tier}&hour=14&rain=0&shaderBook=0`, { waitUntil: 'load', timeout: 120_000 });
    await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 500 });
    await page.waitForTimeout(3000);
    levels[level] = await page.evaluate(() => window.__noted);
    console.log(`${level}: ${levels[level].length} pipelines, ${Math.round(levels[level].reduce((s, p) => s + p.vertex.length + (p.fragment?.length ?? 0), 0) / 1000)}k of code`);
  } finally {
    await browser.close().catch(() => {});
  }
}
server.close();
const book = bookOf(levels);
if (args.check) {
  const old = JSON.parse(await readFile(file, 'utf8'));
  const pages = (b, map) => (b.levels[map] ?? []).map((i) => { const [v, f, g, s] = b.pipelines[i], code = (k) => (k < 0 ? '' : b.codes[k].map((l) => b.lines[l]).join('\n')); return JSON.stringify([code(v), code(f), g.map((k) => b.layouts[k]), s]); });
  let bad = false;
  for (const map of Object.keys(levels)) {
    const had = new Set(pages(old, map)), want = pages(book, map), n = want.filter((p) => had.has(p)).length;
    console.log(`${map}: ${n} of ${want.length} are in the book`);
    bad ||= n < want.length * 0.9;
  }
  if (bad) console.log('FAILED: the book is an old one; write it again');
  process.exit(bad ? 1 : 0);
}
await mkdir(dirname(file), { recursive: true });
const text = JSON.stringify(book);
await writeFile(file, text);
console.log(`${file}: ${book.pipelines.length} pipelines, ${book.codes.length} shaders, ${book.lines.length} lines, ${Math.round(text.length / 1000)} KB`);
process.exit(0);
