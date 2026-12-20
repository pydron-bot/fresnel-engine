import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
const gpu = process.argv.includes('--webgpu');
const backend = gpu ? 'WebGPU' : 'WebGL 2';
const errors = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-angle=vulkan',
      '--enable-features=Vulkan,VulkanFromANGLE',
      '--disable-features=Vaapi,VaapiVideoDecoder',
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
  const open = async () => {
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => {
      console.warn(e);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'warning' && m.text().includes('Studio')) console.log(m.text());
    });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(server.resolvedUrls.local[0] + (gpu ? '' : '?webgl'));
    await ready(page);
    return page;
  };
  async function ready(page) {
    await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'));
    assert.equal(await page.getAttribute('#perf', 'data-backend'), backend);
  }
  const main = (page) => page.locator('#draftList [data-kind=main]');
  const copy = (page) => page.locator('#draftList [data-kind=copy]');
  const button = (card, name) => card.getByRole('button', { name, exact: true });
  const edited = (page) =>
    page.waitForFunction(() =>
      /Autosaved locally|saved a recovery copy/.test(document.getElementById('draft').textContent),
    );
  const a = await open(),
    b = await open();
  console.log('Ready', backend);
  // Both tabs explicitly open the same revision, including a real Curbside mesh.
  await a.setInputFiles(
    '#glb',
    fileURLToPath(new URL('../../examples/public/assets/curbside/crow.glb', import.meta.url)),
  );
  await a.waitForFunction(() => document.getElementById('msg').textContent.startsWith('Imported'));
  console.log('Asset import done');
  await edited(a);
  console.log('First save');
  await b.click('#restore');
  await b.waitForFunction(() => document.getElementById('msg').textContent.includes('Restored local autosave'));
  assert.equal(await b.locator('#assets button').count(), 1);
  await Promise.all([a.click('#light'), b.click('#add')]);
  await Promise.all([edited(a), edited(b)]);
  console.log('Both saved');
  const [winner, loser] = (await a.textContent('#draft')) === 'Autosaved locally' ? [a, b] : [b, a];
  assert.match(await loser.textContent('#draft'), /recovery copy/);
  await loser.click('#add');
  await edited(loser);
  await loser.click('#draftReview');
  await copy(loser).waitFor();
  assert.match(await main(loser).textContent(), /3 nodes/);
  assert.match(await copy(loser).textContent(), /4 nodes/);
  // Change the main under the confirmation dialog. A stale promotion must fail.
  await winner.click('#add');
  await winner.click('#add');
  await edited(winner);
  await button(copy(loser), 'Make main').click();
  await loser.waitForFunction(() => document.getElementById('draftNotice').textContent.includes('changed'));
  await loser.click('#draftRefresh');
  await loser.waitForFunction(() => document.querySelector('[data-kind=main]').textContent.includes('5 nodes'));
  const [saved] = await Promise.all([loser.waitForEvent('download'), button(copy(loser), 'Export').click()]);
  const archive = JSON.parse(await readFile(await saved.path(), 'utf8'));
  assert.equal(archive.scene.nodes.length, 4);
  assert.equal(archive.assets[0].name, 'crow.glb');
  await button(copy(loser), 'Make main').click();
  await loser.waitForFunction(() => document.querySelector('[data-kind=main]').textContent.includes('4 nodes'));
  assert.match(await copy(loser).textContent(), /5 nodes/);
  if (process.env.STUDIO_SHOTS) {
    await loser.setViewportSize({ width: 390, height: 690 });
    await loser.screenshot({ path: process.env.STUDIO_SHOTS + '/' + backend.replaceAll(' ', '') + '-drafts.png' });
    assert.ok(await loser.locator('#draftPanel').evaluate((e) => e.scrollWidth <= e.clientWidth));
  }
  await loser.click('#draftClose');
  await loser.setViewportSize({ width: 1120, height: 700 });
  await loser.click('#add');
  await edited(loser);
  assert.equal(await loser.textContent('#draft'), 'Autosaved locally');
  await winner.reload();
  await ready(winner);
  await winner.click('#draftReview');
  await button(copy(winner), 'Restore').click();
  await winner.waitForFunction(() => document.getElementById('msg').textContent === 'Restored recovery copy');
  assert.equal(await winner.locator('#nodes button').count(), 5);
  assert.equal(await winner.locator('#assets button').count(), 1);
  await winner.click('#draftReview');
  await button(copy(winner), 'Delete').click();
  await copy(winner).waitFor({ state: 'detached' });
  assert.equal(await main(winner).count(), 1);
  await winner.click('#draftClose');
  console.log(backend, 'concurrent edits, stale promotion, GLB export, promotion, reload and recover verified');
  const legacy = await winner.evaluate(async () => {
    const { DraftWriter, readDraft, listDrafts } = await import('/autosave.ts');
    const slot = 'old-editor';
    const saved = { scene: { version: 1, nodes: [] }, models: new Map() };
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('fresnel-studio', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('drafts', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore('drafts').put(saved, slot);
    });
    db.close();
    const original = await readDraft(slot);
    const untouched = await new DraftWriter(slot).save(saved);
    const writer = new DraftWriter(slot, original.info.version);
    const updated = await writer.save(saved);
    // An uncloneable payload aborts the write. The index and project must both survive.
    let failed = false;
    try {
      await writer.save({ ...saved, uncloneable: () => {} });
    } catch {
      failed = true;
    }
    const unchanged = (await readDraft(slot)).info.version === updated.version;
    const queued = await Promise.all([writer.save(saved), writer.save(saved)]);
    return {
      legacy: original.info.version,
      separate: untouched.id !== 'main',
      failed,
      unchanged,
      oneCopy: (await listDrafts(slot)).copies.length,
      ids: queued.map((i) => i.id),
    };
  });
  assert.deepEqual(legacy, {
    legacy: 'legacy',
    separate: true,
    failed: true,
    unchanged: true,
    oneCopy: 1,
    ids: ['main', 'main'],
  });
  console.log('Legacy restore, failed transaction and queued saves passed');
  const stress = await winner.evaluate(
    async (scenePath) => {
      const { DraftWriter, listDrafts, readDraft, removeCopy, promoteCopy } = await import('/autosave.ts');
      const { box } = await import(scenePath);
      const slot = 'stress';
      const project = {
        scene: { version: 1, nodes: Array.from({ length: 2000 }, (_, i) => box('Building ' + i)) },
        models: new Map(),
      };
      const bytes = new Uint8Array(8 * 1024 * 1024);
      bytes[bytes.length - 1] = 73;
      project.models.set('block', { name: 'Block.glb', data: bytes.buffer });
      project.scene.nodes[0].model = 'block';
      const start = performance.now();
      const first = new DraftWriter(slot),
        second = new DraftWriter(slot);
      const [one, two] = await Promise.all([first.save(project), second.save(project)]);
      const { main, copies } = await listDrafts(slot);
      const writer = one.id === 'main' ? second : first;
      const changed = await writer.save(project);
      let blocked = false;
      try {
        await removeCopy(slot, copies[0]);
      } catch {
        blocked = true;
      }
      const promoted = await promoteCopy(slot, changed, main.version);
      const restored = await readDraft(slot);
      const snapshot = new Uint8Array(restored.project.models.get('block').data);
      return {
        blocked,
        split: one.id !== two.id,
        copyCount: (await listDrafts(slot)).copies.length,
        bytes: promoted.bytes,
        end: snapshot.at(-1),
        nodes: restored.project.scene.nodes.length,
        ms: Math.round(performance.now() - start),
      };
    },
    '/@fs/' + fileURLToPath(new URL('../../src/experimental/scene.ts', import.meta.url)),
  );
  const { ms, ...result } = stress;
  assert.deepEqual(result, { blocked: true, split: true, copyCount: 1, bytes: 8388608, end: 73, nodes: 2000 });
  console.log('Storage stress', stress);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
