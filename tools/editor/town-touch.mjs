// Run the same task against two built Studio trees. Supply --before with
// STUDIO_BASE pointing at a checkout of 3ff183e8 after npm run build:studio.
import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const before = process.argv.includes('--before'),
  label = before ? 'before' : 'after';
const root = resolve(before ? process.env.STUDIO_BASE : '.', 'tools/editor');
const server = await preview({
  root,
  configFile: false,
  build: { outDir: 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  const viewport = { width: 390, height: 780 };
  const page = await browser.newPage({
    viewport,
    hasTouch: true,
    recordVideo: folder ? { dir: folder, size: viewport } : undefined,
  });
  page.on('pageerror', (e) => console.error(e.message));
  const session = await page.context().newCDPSession(page);
  await page.goto(server.resolvedUrls.local[0] + 'world.html?world=town&probe&webgl');
  await page.waitForFunction(() => window.__roads?.view.metrics.ready);
  await page.evaluate(() => {
    const marker = document.createElement('div');
    marker.style.cssText =
      'position:fixed;pointer-events:none;z-index:9999;width:30px;height:30px;border-radius:50%;border:3px solid #ffb141;background:#ffb14147;transform:translate(-50%,-50%)';
    let timer;
    function point(e) {
      clearTimeout(timer);
      (document.querySelector('dialog[open]') ?? document.body).append(marker);
      marker.style.left = e.clientX + 'px';
      marker.style.top = e.clientY + 'px';
      timer = setTimeout(() => marker.remove(), 400);
    }
    document.addEventListener('pointerdown', point, true);
    document.addEventListener('pointermove', point, true);
  });
  let taps = 0,
    strokes = 0;
  async function tap(selector) {
    await page.tap(selector);
    taps++;
  }
  const at = (x, z) =>
    page.evaluate(
      (p) => {
        const { view } = window.__roads,
          [x, y] = view.screen(p),
          r = view.canvas.getBoundingClientRect();
        return { x: x + r.left, y: y + r.top };
      },
      { x, z, y: 0 },
    );
  const start = Date.now();
  if (before) {
    await tap('#edit');
    for (let i = 0; i < 3; i++) {
      await tap('#style');
      await tap('#delete');
    }
    await tap('#town');
    await tap('summary:text-is("Woodland")');
    await tap('#clearWood');
  } else {
    await tap('#town');
    await tap('#newTown');
  }
  for (const road of [
    [
      [-53, 27],
      [54, 27],
    ],
    [
      [-16, 48],
      [-16, -50],
    ],
  ]) {
    await tap('#new');
    for (const [x, z] of road) {
      const p = await at(x, z);
      await page.touchscreen.tap(p.x, p.y);
      taps++;
    }
    await tap('#new');
    if (before) {
      await tap('#town');
      await tap('#front summary');
      await tap('#saveTown');
    }
  }
  if (before) {
    await tap('#town');
    await tap('summary:text-is("Woodland")');
    await tap('#plant');
  } else {
    await tap('#wood');
    for (let i = 0; i <= 16; i++) {
      const t = (i * Math.PI) / 8;
      const p = await at(30 + 14 * Math.cos(t), -35 + 14 * Math.sin(t));
      await session.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [p] });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    strokes++;
  }
  await tap('#play');
  await page.waitForFunction(() => window.__roads.view.metrics.ready && window.__roads.view.metrics.time > 0);
  const elapsed = Date.now() - start;
  const facts = await page.evaluate(() => {
    const { project } = window.__roads;
    const { layout, houses, props } = project.plan;
    return [
      layout.roads.length,
      layout.crossings.length,
      layout.roads[0].line.some((p) => p.section === 'bridge'),
      project.town.fronts.length,
      project.town.woods.length,
      houses.length,
      props.length,
    ];
  });
  console.log({ label, taps, strokes, elapsed, facts });
  assert.deepEqual(facts.slice(0, 5), [2, 1, true, 2, 1]);
  assert.ok(facts[5] > 8);
  await page.waitForTimeout(1000);
  const video = page.video();
  await page.close();
  if (video) {
    await video.saveAs(resolve(folder, label + '.webm'));
    await video.delete();
  }
} finally {
  await browser.close();
  await server.close();
}
