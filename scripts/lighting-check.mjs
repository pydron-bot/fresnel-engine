#!/usr/bin/env node
/**
 * Are standard materials still lit after the GPU lost what they are lit through? (Run after `npm run build:site`.)
 *
 *   node scripts/lighting-check.mjs [--backend=webgpu|webgl] [--only=clock,table,bake] [--shots=dir] [--site=http://…]
 *
 * Opens the starter scene (standard and physical materials under a `GameSky`) on both renderers and looks at the
 * ground in the picture:
 *  - `clock`: the hour runs on through eight re-bakes of the sky's environment. Each was read back and found good, the
 *    materials kept the same texture, nothing was compiled, and the ground is lit.
 *  - `table`: the first upload of three's table for shiny surfaces is dropped on its way to the GPU. The ground is lit
 *    all the same, the table is sent again, and the page says so.
 *  - `bake`: two re-bakes in a row come out as NaN. The ground stays lit, the bakes are refused, the page says so, and
 *    the next good one is used.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? 'true']; }));
const only = args.only?.split(',');
const WAIT = { timeout: 120_000, polling: 100 };

const site = args.site ? null : await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const url = `${args.site ?? `http://127.0.0.1:${site.httpServer.address().port}`}/gpu-starter/index.html?tier=phone&adaptive=0&hour=15.2`;
let failed = 0;

/** In the page, before anything else: the first 16 × 16 upload of two half floats goes nowhere. */
function loseTable() {
  window.lost = 0;
  if (window.GPUQueue) {
    const write = GPUQueue.prototype.writeTexture;
    GPUQueue.prototype.writeTexture = function (to, ...rest) {
      const t = to.texture;
      if (t.format === 'rg16float' && t.width === 16 && t.height === 16 && !window.lost++) return undefined;
      return write.call(this, to, ...rest);
    };
  }
  const gl = WebGL2RenderingContext.prototype;
  for (const name of ['texSubImage2D', 'texImage2D']) {
    const send = gl[name];
    gl[name] = function (...a) {
      if (a.includes(16) && a.includes(this.RG) && a.includes(this.HALF_FLOAT) && a.at(-1) && !window.lost++) return undefined;
      return send.apply(this, a);
    };
  }
}

/** In the page: what the next `n` bakes leave behind is NaN throughout. */
function spoilBakes(n) {
  const { sky, pipeline } = window.__fresnel;
  const { backend } = pipeline.renderer;
  const look = sky.env.look;
  window.spoilt = 0;
  // Between the last step of a bake and the look at it.
  sky.env.look = function (target) {
    if (window.spoilt >= n) return look.call(this, target);
    window.spoilt++;
    const { width, height } = target;
    const nan = new Uint16Array(width * height * 4).fill(0x7e00);
    if (backend.device) backend.device.queue.writeTexture({ texture: backend.get(target.texture).texture }, nan, { bytesPerRow: width * 8 }, [width, height]);
    else {
      const { gl } = backend;
      // (A cube since three r187: one face of it, as above. Bound as a flat picture it takes nothing, and nothing is spoilt.)
      const cube = target.texture.isCubeTexture;
      backend.state.bindTexture(cube ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, backend.get(target.texture).textureGPU);
      gl.texSubImage2D(cube ? gl.TEXTURE_CUBE_MAP_POSITIVE_X : gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.HALF_FLOAT, nan);
      if (gl.getError()) throw Error('the bake could not be spoilt');
    }
    return look.call(this, target);
  };
}

/** How bright the ground (the picture's lowest third) is, 0–255. In daylight 110 to 155, and 16 when it is black behind the haze. */
async function ground(page, name) {
  const png = await page.screenshot({ clip: { x: 0, y: 180, width: 480, height: 90 }, timeout: 120_000 });
  if (args.shots) writeFileSync(`${args.shots}/${name}.png`, png);
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0);
    const p = g.getImageData(0, 0, image.width, image.height).data;
    let sum = 0;
    for (let i = 0; i < p.length; i += 4) sum += p[i] + p[i + 1] + p[i + 2];
    return Math.round(sum / (p.length / 4) / 3);
  }, png.toString('base64'));
}

async function lit(what, page, name, expect) {
  const light = await ground(page, name);
  expect(what, light > 60, light);
}

const lighting = (page) => page.evaluate(() => ({ ...window.__fresnel.pipeline.lighting }));
const frames = (page, n) => page.evaluate(() => window.__fresnel.stats().frames).then((f) => page.waitForFunction((to) => window.__fresnel.stats().frames >= to, f + n, WAIT));
/** Move the clock on until `good` environments were found good. */
async function runClock(page, good) {
  await page.evaluate((to) => {
    let seen = -1;
    window.clock = setInterval(() => {
      const now = window.__fresnel.pipeline.lighting.good;
      if (now >= to) return clearInterval(window.clock);
      // The next 3° once the last re-bake is in: the clock never outruns the check.
      if (now !== seen) window.__fresnel.sky.hour += 0.25;
      seen = now;
    }, 50);
  }, good);
  await page.waitForFunction((to) => window.__fresnel.pipeline.lighting.good >= to, good, WAIT);
}

const CASES = {
  async clock(page, expect, name) {
    const before = await page.evaluate(() => ({ id: window.__fresnel.sky.scene.environment.uuid, built: window.__fresnel.pipeline.perf.totals.pipelines }));
    await runClock(page, 9);
    await frames(page, 2);
    const after = await page.evaluate(() => ({ id: window.__fresnel.sky.scene.environment.uuid, built: window.__fresnel.pipeline.perf.totals.pipelines }));
    const l = await lighting(page);
    expect('no bake refused, the table is there', l.refused === 0 && l.table === 'good' && l.tableResent === 0, l);
    expect('one texture and no new pipeline', before.id === after.id && before.built === after.built, { before, after });
    await lit('the ground is lit', page, name, expect);
  },
  async table(page, expect, name, said) {
    expect('the upload was dropped', (await page.evaluate(() => window.lost)) > 0);
    await lit('the ground is lit', page, name, expect);
    await page.waitForFunction(() => window.__fresnel.pipeline.lighting?.table === 'good', null, WAIT).catch(() => {});
    const l = await lighting(page);
    expect('the table was sent again', l.table === 'good' && l.tableResent > 0, l);
    expect('the page says so', said.some((t) => t.includes('sent again')), said);
  },
  async bake(page, expect, name, said) {
    const from = await lighting(page);
    await page.evaluate(spoilBakes, 2);
    await page.evaluate(() => { window.__fresnel.sky.hour += 0.25; });
    await page.waitForFunction(() => window.spoilt > 0, null, WAIT);
    await frames(page, 1);
    await lit('the ground is lit after a bad bake', page, name, expect);
    await page.waitForFunction((n) => window.__fresnel.pipeline.lighting?.good > n, from.good, WAIT).catch(() => {});
    await frames(page, 1);
    const l = await lighting(page);
    expect('both were refused and the next good one used', l.refused === 2 && l.good === from.good + 1, l);
    await lit('and still lit', page, `${name}-after`, expect);
    expect('the page says so', said.some((t) => t.includes('refused')), said);
  },
};

async function run(browser, backend, name) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
  const said = [];
  const errors = [];
  page.on('console', (m) => { if (m.text().includes('[lighting]')) said.push(m.text()); else if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(e.message));
  const problems = [];
  const expect = (what, ok, seen) => { if (!ok) problems.push(seen === undefined ? what : `${what}: ${JSON.stringify(seen)}`); };
  const t = Date.now();
  try {
    if (name === 'table') await page.addInitScript(loseTable);
    await page.goto(`${url}&backend=${backend}`);
    await page.addStyleTag({ content: 'body > :not(canvas):not(:has(canvas)) { visibility: hidden !important }' });
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 3, null, WAIT);
    if (name !== 'table') await page.waitForFunction(() => !window.__fresnel.pipeline.lighting || window.__fresnel.pipeline.lighting.good > 0, null, WAIT);
    await CASES[name](page, expect, `${backend}-${name}`, said);
  } catch (e) {
    problems.push(String(e.message).split('\n')[0]);
  }
  problems.push(...errors);
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${backend} ${name} (${((Date.now() - t) / 1000).toFixed(0)} s)${problems.map((p) => `\n       ${p}`).join('')}`);
  await page.close();
}

if (args.shots) mkdirSync(args.shots, { recursive: true });
try {
  for (const backend of args.backend ? [args.backend] : ['webgpu', 'webgl']) {
    const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
    try {
      for (const name of Object.keys(CASES)) if (!only || only.includes(name)) await run(browser, backend, name);
    } finally {
      await browser.close();
    }
  }
} finally {
  await site?.close();
}
process.exit(failed ? 1 : 0);
