/** Run with vite-node. Publish the same watch twice and run it from disk without a network. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { guardAt } from '../examples/studio/shell/document';
import { prepareGame } from '../examples/studio/publish/game';
import { buildSite, presets } from '../examples/studio/publish/site';
import { player } from './studio-player.mjs';
import { launchGpuBrowser } from './headless-gpu.mjs';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const project = await workspaceStore(new MemoryProjectBackend()).create('Changing the watch');
const looks = ['harbour', 'station', 'gatehouse'] as const;
const parts = looks.map((_, i) => guardAt([(i - 1) * 0.74, -0.5, 1.15]));
async function publish(people: boolean) {
  if (people) {
    for (const [i, style] of looks.entries()) parts[i][0].watchStyle = style;
  }
  await project.commit('Set watch', async (d) => {
    const id = await d.add('scene', people ? 'People' : 'Blocks', { version: 1, nodes: parts.flat() });
    d.set({ entry: projectRef('scene', id) });
  });
  const game = await prepareGame(project.contents());
  assert.equal(game.hasMotion, people);
  const site = await buildSite(
    project.manifest,
    game.json,
    presets.find((p) => p.base === 'single')!,
    await player(false, game.hasMotion),
  );
  return Buffer.from(site.files.get('index.html')!);
}

const boxes = await publish(false),
  dressed = await publish(true);
console.log('Single files (bytes)', boxes.length, dressed.length, 'delta', dressed.length - boxes.length);
assert(dressed.length - boxes.length < 2_000_000);
const work = mkdtempSync(join(tmpdir(), 'uniforms-'));
const browser = await launchGpuBrowser();
try {
  for (const [name, data] of [
    ['boxes', boxes],
    ['uniforms', dressed],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      offline: true,
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 160));
    });
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    await page.addInitScript(() => {
      const seen = new Set<number>();
      (window as any).progress = seen;
      new MutationObserver(() => {
        const bar = document.querySelector<HTMLProgressElement>('progress[aria-label="Preparing night watch"]');
        if (bar) {
          if (!document.getElementById('start')?.hidden) throw Error('Early start');
          seen.add(bar.value);
        }
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    const file = join(work, name + '.html');
    writeFileSync(file, data);
    const start = performance.now();
    await page.goto(pathToFileURL(file).href);
    const go = page.getByRole('button', { name: 'Play', exact: true });
    await go.waitFor();
    const ready = performance.now();
    const values = await page.evaluate(() => Array.from((window as any).progress));
    assert.deepEqual(values, name === 'boxes' ? [] : [0, 1, 2, 3]);
    await go.tap();
    await page.getByLabel('Watch', { exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    );
    const drawing = performance.now();
    console.log(
      name,
      '4× CPU slowdown, ms to Play',
      Math.round(ready - start),
      'tap to two frames',
      Math.round(drawing - ready),
      'bar',
      values,
    );
    const first = await page.screenshot({ type: 'jpeg', quality: 94 });
    if (shots) writeFileSync(join(shots, name + '.jpg'), first);
    if (name === 'uniforms') {
      await page.waitForTimeout(1100);
      assert(!first.equals(await page.screenshot({ type: 'jpeg', quality: 94 })), 'Watch frozen');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
