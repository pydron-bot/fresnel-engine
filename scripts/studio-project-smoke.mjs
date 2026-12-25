#!/usr/bin/env node
/**
 * A project from end to end, on a phone and a desktop: work made in each of the six editors goes into one project, out
 * as one file, and into a clean browser where every reference still holds and every editor opens its part. Then what
 * goes wrong: a page that dies in the middle of a save, two tabs, a missing score, a hostile file and a folder edited
 * by hand. The editors draw with WebGL 2 where the work is made, and with whatever they choose by themselves
 * (WebGPU here) where it is opened again.
 *
 *   node scripts/studio-project-smoke.mjs [--shots=dir]
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { gpuLaunchOptions, launchGpuBrowser } from './headless-gpu.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const files = mkdtempSync(join(tmpdir(), 'studio-project-'));
const started = Date.now();
const step = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s  ${text}`);
const server = await createServer({ root: join(repo, 'examples'), configFile: join(repo, 'vite.config.ts'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
const errors = [];
let browser, second;
try {
  await server.listen();
  const studio = server.resolvedUrls.local[0] + 'studio/';
  browser = await launchGpuBrowser();
  const PHONE = { viewport: { width: 393, height: 700 }, isMobile: true, hasTouch: true, deviceScaleFactor: shots ? 2 : 1 };
  const DESK = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
  async function tab(context, url, name = 'page') {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('dialog', (d) => d.accept(d.defaultValue()));
    await page.goto(url);
    return page;
  }
  const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready') && !document.body.classList.contains('busy'));
  const status = (page, text) => page.locator('#status', { hasText: text }).waitFor();
  const show = (page) => page.evaluate(() => __project.current().manifest);
  const broken = async (page) => page.evaluate(async () => (await __project.current().references()).filter((r) => r.state !== 'ok' && r.state !== 'external'));
  const idOf = (m, name) => Object.entries(m.documents).find(([, d]) => d.name === name)?.[0];
  /** Fits the screen, and every control can be hit with a thumb. */
  async function comfortable(page, name) {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${name} scrolls sideways by ${wide}px`);
    for (const b of await page.locator('button:visible, a.button:visible').evaluateAll((all) => all.map((e) => ({ text: e.ariaLabel || e.textContent, w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height }))))
      assert.ok(b.h >= 44 && b.w >= 44, `${name}: “${b.text}” is ${b.w} × ${b.h}`);
  }
  /** Everything the six editors keep, to prove that nothing was touched. */
  const stores = (page) =>
    page.evaluate(async () => {
      const out = {};
      const digest = async (v) => {
        const plain = JSON.stringify(v, (_, x) => (x instanceof Map ? [...x] : x instanceof ArrayBuffer ? [...new Uint8Array(x.slice(0, 64)), x.byteLength] : x));
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain))), (b) => b.toString(16)).join('');
      };
      for (const [key, value] of Object.entries(localStorage)) out[key] = await digest(value);
      for (const name of ['fresnel-studio', 'fresnel-worlds', 'fresnel-studio-prefabs']) {
        if (!(await indexedDB.databases()).some((d) => d.name === name)) continue;
        const db = await new Promise((ok, no) => Object.assign(indexedDB.open(name), { onsuccess: (e) => ok(e.target.result), onerror: no }));
        for (const table of db.objectStoreNames) {
          const all = db.transaction(table).objectStore(table);
          const read = (r) => new Promise((ok) => (r.onsuccess = () => ok(r.result)));
          const [keys, values] = await Promise.all([read(all.getAllKeys()), read(all.getAll())]);
          // Looking for prefabs makes an empty library, as opening Worlds does.
          if (keys.length) out[`${name}/${table}`] = await digest([keys, values]);
        }
        db.close();
      }
      return out;
    });

  // ---- six editors ---------------------------------------------------------------------------
  const first = await browser.newContext({ ...PHONE, acceptDownloads: true });
  const work = await Promise.all([
    (async () => {
      const page = await tab(first, studio + 'curbside.html?map=city', 'Curbside');
      await page.locator('#catalog button').first().waitFor();
      await page.waitForURL('**/curbside.html?map=city');
      await page.waitForFunction(() => !document.querySelector('main').inert);
      await page.tap('#jobs');
      await page.getByLabel('Reward').fill('577');
      await page.getByLabel('Reward').blur();
      await page.waitForFunction(() => localStorage.getItem('studio:curbside:1:city'));
      await page.close();
      // The campaign is made on the edited city.
      const director = await tab(first, studio + 'director.html?map=city', 'Director');
      await director.waitForFunction(() => /Edited map/.test(document.querySelector('#status').textContent));
      await director.getByLabel('Title').first().fill('Late shift');
      await director.getByLabel('Title').first().blur();
      await director.waitForFunction(() => localStorage.getItem('studio:director:1:city')?.includes('Late shift'));
      await director.close();
      step('Curbside and Director');
    })(),
    (async () => {
      const page = await tab(first, studio + '../tethered/editor.html?map=terminal', 'TETHER');
      await page.waitForFunction(() => window.__editor);
      await page.evaluate(() => {
        const { st, save } = window.__editor;
        st.doc.name = 'Dry Dock';
        st.doc.id = 'custom:dry-dock';
        st.dirty = true;
        st.emit('doc');
        save();
      });
      await page.waitForFunction(() => localStorage.getItem('tethered.maps')?.includes('Dry Dock'));
      // The designer notes its session a moment later.
      await page.waitForFunction(() => localStorage.getItem('tethered.editor.autosave')?.includes('"dirty":false'));
      await page.close();
      step('TETHER');
    })(),
    (async () => {
      const page = await tab(first, studio + 'world.html?world=models&webgl', 'Worlds');
      await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
      await page.evaluate(async () => {
        const w = window.__world;
        w.apply({ kind: 'spawn', x: 6, z: 7 });
        await w.save();
      });
      await page.close();
      step('Worlds');
    })(),
    (async () => {
      const music = await tab(first, studio + 'music.html', 'Music');
      await music.locator('.se-roll').waitFor();
      await music.fill('#tempo', '96');
      await music.locator('#tempo').blur();
      await music.waitForFunction(() => localStorage.getItem('fresnel:studio:music:1')?.includes('"pulseRate":96'));
      await music.close();
      // The scene uses that score, and a model.
      const page = await tab(first, studio + 'index.html?webgl', 'Scene');
      await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'), null, { timeout: 120_000 });
      await page.setInputFiles('#glb', join(repo, 'examples/public/studio-samples/trail-windmill.glb'));
      await page.waitForFunction(() => /windmill/i.test(document.querySelector('#nodes').textContent + document.querySelector('#assets').textContent));
      await page.evaluate(() => document.querySelector('#useMusic').click());
      await page.waitForFunction(() => /Night Ferry/.test(document.querySelector('#track').textContent) && /Autosaved locally/.test(document.querySelector('#draft').textContent));
      await page.waitForTimeout(700);
      await page.close();
      step('Music and Scene');
    })(),
  ]);
  assert.equal(work.length, 4);

  // ---- into one project ----------------------------------------------------------------------
  const page = await tab(first, studio + 'home.html', 'Studio home');
  await page.getByText('No projects yet').waitFor();
  await comfortable(page, 'Home');
  await shot(page, 'home-phone-empty');
  const before = await stores(page);
  await page.tap('#project-new');
  await shot(page, 'sheet-phone-new');
  await page.getByLabel('Name').fill('Harbour Nights');
  await page.getByRole('button', { name: 'Create' }).tap();
  await page.waitForURL('**/project.html?id=p-*');
  await ready(page);
  await comfortable(page, 'New project');
  await shot(page, 'project-phone-new');
  await page.getByRole('button', { name: /^Add all/ }).tap();
  await status(page, 'They also stay in their editors.');
  await ready(page);
  let m = await show(page);
  const kinds = Object.values(m.documents).map((d) => d.kind).sort();
  assert.deepEqual(kinds, ['campaign', 'curbside-map', 'music', 'scene', 'tether-map', 'world'], 'one document from each editor: ' + kinds);
  assert.equal(Object.keys(m.assets).length, 1, 'the scene and the world share one model');
  assert.deepEqual(await broken(page), []);
  assert.deepEqual(await stores(page), before, 'the editors’ own stores are as they were');
  await comfortable(page, 'Project');
  await shot(page, 'project-phone');
  const names = Object.fromEntries(Object.entries(m.documents).map(([id, d]) => [d.kind, { id, name: d.name }]));
  step('six editors in one project');

  // ---- out, and into a clean browser ---------------------------------------------------------
  const exported = async (p) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).click()]);
    const path = join(files, d.suggestedFilename());
    await d.saveAs(path);
    await ready(p);
    return path;
  };
  const file = await exported(page);
  assert.match(file, /Harbour Nights\.fresnel\.zip$/);
  // A profile of its own on disk: a private window can't remember a folder.
  second = await chromium.launchPersistentContext(join(files, 'profile'), { ...gpuLaunchOptions(), ...DESK, acceptDownloads: true });
  const desk = await tab(second, studio + 'home.html', 'second browser');
  await desk.getByText('No projects yet').waitFor();
  const choose = async (p, path, press) => {
    const [c] = await Promise.all([p.waitForEvent('filechooser'), press()]);
    await c.setFiles(path);
  };
  await choose(desk, file, () => desk.click('#project-import'));
  await desk.waitForURL('**/project.html?id=p-*');
  await ready(desk);
  assert.deepEqual((await show(desk)).documents, m.documents);
  const all = await desk.evaluate(async () => (await __project.current().references()).map((r) => r.state));
  assert.ok(all.length >= 4 && all.every((s) => s === 'ok'), 'every reference: ' + all);
  assert.equal(await desk.locator('#broken').count(), 0);
  await comfortable(desk, 'Project on a desktop');
  await shot(desk, 'project-desktop');
  step('every reference holds in a clean browser');
  // Each editor there opens its part of it, in a tab of its own.
  const page2 = desk.url();
  const opens = [
    [names['curbside-map'], (p) => p.waitForFunction(() => /Reward|Choose|restored/.test(document.body.textContent) && !document.querySelector('main').inert)],
    [names.campaign, (p) => p.waitForFunction(() => /Bundled map/.test(document.querySelector('#status').textContent) && document.body.textContent.includes('Late shift'))],
    [names['tether-map'], (p) => p.waitForFunction(() => window.__editor?.st.doc.name === 'Dry Dock')],
    [names.world, (p) => p.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined && window.__world.doc.manifest.assets.length === 1 && /WebGPU/.test(window.__world.backend()), null, { timeout: 120_000 })],
    [names.music, (p) => p.waitForFunction(() => document.querySelector('#tempo').value === '96')],
    [names.scene, (p) => p.waitForFunction(() => /Night Ferry/.test(document.querySelector('#track').textContent) && /windmill/i.test(document.querySelector('#assets').textContent) && document.querySelector('#perf').dataset.backend === 'WebGPU', null, { timeout: 120_000 })],
  ];
  for (const [{ name }, opened] of opens) {
    const p = await tab(second, page2, name);
    await ready(p);
    await p.getByRole('button', { name: `Open ${name}`, exact: true }).click();
    await p.waitForURL((u) => !u.href.includes('project.html'));
    await opened(p).catch(async (e) => {
      throw Error(`“${name}” did not open in ${p.url()}: ${await p.evaluate(() => document.body.innerText.slice(0, 300))}\n${e.message}`);
    });
    // Only looked at: back in the project, nothing counts as changed.
    await p.goBack();
    await ready(p);
    await p.waitForTimeout(300);
    await ready(p);
    assert.deepEqual((await show(p)).documents, m.documents, `opening “${name}” changed the project`);
    assert.equal(await p.locator('#notices').innerText(), '', name);
    await p.close();
  }
  step('six editors open their part of it');
  // And both games play it: the campaign on its own map with WebGPU, the map alone with WebGL 2.
  for (const [kind, context, from, webgl] of [['campaign', second, page2, ''], ['curbside-map', first, page.url(), '&webgl'], ['tether-map', second, page2, '']]) {
    const p = await tab(context, from, 'Play ' + kind);
    await ready(p);
    if (webgl) await p.route(/curbside-city\/index\.html\?(?!.*webgl)/, (r) => r.fulfill({ status: 302, headers: { location: r.request().url() + webgl } }));
    await p.getByRole('button', { name: `Play ${names[kind].name}`, exact: true }).last().click();
    await p.waitForURL((u) => !u.href.includes('project.html'));
    if (kind === 'tether-map') await p.getByText('Dry Dock').first().waitFor({ state: 'attached' });
    else await p.waitForFunction(() => window.__fresnel?.stats?.().frames > 4, null, { timeout: 240_000 });
    if (kind === 'campaign') {
      assert.equal(await p.locator('.directorSheet h2').innerText(), 'Late shift');
      await p.locator('.directorSheet').getByRole('button', { name: 'Start', exact: true }).click();
      await p.locator('.directorHud').waitFor({ state: 'attached' });
    }
    await shot(p, 'play-' + kind);
    await p.close();
  }
  step('both games play it');

  // ---- edited in an editor after it went in --------------------------------------------------
  const music = await tab(first, studio + 'music.html', 'Music again');
  await music.locator('.se-roll').waitFor();
  await music.fill('#tempo', '101');
  await music.locator('#tempo').blur();
  await music.waitForFunction(() => localStorage.getItem('fresnel:studio:music:1')?.includes('"pulseRate":101'));
  await page.reload();
  await ready(page);
  await page.getByText('was changed in the Music editor').waitFor();
  const tempo = (p, id) => p.evaluate(async (d) => (await __project.current().read(d)).pulseRate, id);
  assert.equal(await tempo(page, names.music.id), 101);
  // Changed on both sides: somebody has to choose, and both can stay.
  await page.evaluate((id) => __project.current().commit('Slower', async (d) => d.write(id, { ...(await d.read(id)), pulseRate: 60 })), names.music.id);
  await music.fill('#tempo', '150');
  await music.locator('#tempo').blur();
  await music.waitForFunction(() => localStorage.getItem('fresnel:studio:music:1')?.includes('"pulseRate":150'));
  await music.close();
  await page.reload();
  await ready(page);
  await page.getByText(`Which “${names.music.name}”?`).waitFor();
  await shot(page, 'project-phone-conflict');
  await page.getByRole('button', { name: 'Keep both' }).tap();
  await status(page, 'Both versions are in the project now.');
  await ready(page);
  m = await show(page);
  assert.equal(await tempo(page, names.music.id), 60);
  assert.equal(await tempo(page, idOf(m, `${names.music.name} (Music editor)`)), 150);
  step('an editor and the project disagree, and nothing is lost');

  // ---- something goes missing, and is mended -------------------------------------------------
  await page.getByRole('button', { name: `More for ${names.music.name}`, exact: true }).tap();
  await shot(page, 'sheet-phone-menu');
  await page.getByRole('button', { name: /Remove from the project/ }).tap();
  await page.locator('#broken').waitFor();
  await ready(page);
  assert.equal((await broken(page))[0].name, names.music.name);
  await shot(page, 'project-phone-broken');
  await page.getByRole('button', { name: `Mend “${names.music.name}”` }).tap();
  await shot(page, 'sheet-phone-mend');
  await page.getByRole('button', { name: /Bring it back/ }).tap();
  await status(page, 'Mended.');
  await ready(page);
  assert.deepEqual(await broken(page), []);
  assert.equal(await tempo(page, names.music.id), 60);
  step('a missing score is mended');

  // ---- the page dies in the middle of a save -------------------------------------------------
  const url = page.url();
  async function dieAt(where, change) {
    const doomed = await tab(first, url, 'doomed');
    await ready(doomed);
    await doomed.evaluate((at) => {
      __project.store.onStep = (s) => (s === at ? new Promise(() => (window.stopped = true)) : undefined);
    }, where);
    void doomed.evaluate(change, names.music.id).catch(() => {});
    await doomed.waitForFunction(() => window.stopped);
    const cdp = await first.newCDPSession(doomed);
    const gone = doomed.waitForEvent('crash');
    void cdp.send('Page.crash').catch(() => {});
    await gone;
    await doomed.close();
    const next = await tab(first, url, 'after the crash');
    await ready(next);
    return next;
  }
  let next = await dieAt('commit', (id) => __project.current().commit('Faster', async (d) => d.write(id, { ...(await d.read(id)), pulseRate: 77 })));
  await next.getByText('It was complete enough to finish').waitFor();
  assert.equal(await tempo(next, names.music.id), 77);
  await shot(next, 'project-phone-recovered');
  await next.close();
  next = await dieAt('asset', (id) =>
    __project.current().commit('A voice', async (d) => {
      await d.write(id, { ...(await d.read(id)), pulseRate: 88 });
      const wav = new Uint8Array(400);
      wav.set(new TextEncoder().encode('RIFF----WAVE'));
      await d.addAsset('audio', 'Voice', wav.buffer, 'wav');
    }),
  );
  await next.getByText('The project is as it was before that').waitFor();
  assert.equal(await tempo(next, names.music.id), 77);
  assert.equal(Object.keys((await show(next)).assets).length, 1);
  await next.close();
  step('two saves cut off: one finished, one taken back whole');

  // ---- two tabs ------------------------------------------------------------------------------
  const [a, b] = await Promise.all([tab(first, url, 'tab A'), tab(first, url, 'tab B')]);
  await Promise.all([ready(a), ready(b)]);
  await a.bringToFront();
  // Both start from the same state, as when neither has heard of the other yet.
  const edit = (p, tempo) => p.evaluate(([id, t]) => {
    const project = __project.current();
    window.saved = project.commit('Tempo ' + t, async (d) => {
      const track = await d.read(id);
      window.reading = true;
      await new Promise((go) => (window.go = go));
      await d.write(id, { ...track, pulseRate: t });
    });
  }, [names.music.id, tempo]);
  await Promise.all([edit(a, 111), edit(b, 222)]);
  await Promise.all([a, b].map((p) => p.waitForFunction(() => window.go)));
  await a.evaluate(() => (go(), saved));
  const conflict = await b.evaluate(() => (go(), saved));
  assert.equal(conflict.merged, true);
  assert.equal(conflict.conflicts.length, 1);
  await a.waitForFunction((copy) => __project.current().manifest.documents[copy], conflict.conflicts[0].copy);
  assert.deepEqual(await Promise.all([tempo(a, names.music.id), tempo(a, conflict.conflicts[0].copy)]), [111, 222], 'both versions, and the first tab sees them without a reload');
  await a.getByText('(other version)').first().waitFor();
  await Promise.all([a.close(), b.close()]);
  step('two tabs save the same score, and both versions stay');

  // ---- files that are not what they seem -----------------------------------------------------
  const hostile = join(files, 'hostile.fresnel.zip');
  const bytes = readFileSync(file);
  // A name in both headers that climbs out of the folder, of the same length.
  const target = Buffer.from('Assets/Animations/');
  for (let at = bytes.indexOf(target); at >= 0; at = bytes.indexOf(target, at + 1)) Buffer.from('../../../etc/cron.d').copy(bytes, at, 0, target.length);
  writeFileSync(hostile, bytes);
  await page.goto(studio + 'home.html');
  await page.getByRole('link', { name: 'Open Harbour Nights' }).waitFor();
  const held = await page.locator('#projects').innerText();
  await choose(page, hostile, () => page.tap('#project-import'));
  await status(page, 'points outside the project');
  assert.equal(await page.locator('#projects').innerText(), held);
  // The same project again asks what to do, and an old scene file still goes in.
  await choose(page, file, () => page.tap('#project-import'));
  await page.getByText('is already here').waitFor();
  await shot(page, 'sheet-phone-import');
  await page.getByRole('button', { name: /Bring the changes together/ }).tap();
  await page.waitForURL('**/project.html?id=p-*');
  await ready(page);
  await choose(page, join(repo, 'tests/fixtures/formats/project-v2.json'), () => page.getByRole('button', { name: 'Add a file' }).tap());
  await status(page, 'Added “project-v2”.');
  await ready(page);
  m = await show(page);
  assert.equal(m.documents[idOf(m, 'project-v2')].kind, 'scene');
  assert.deepEqual(await broken(page), []);
  await page.goto(studio + 'home.html');
  await page.getByRole('link', { name: 'Open Harbour Nights' }).waitFor();
  await shot(page, 'home-phone');
  await comfortable(page, 'Home with a project');
  step('a hostile file is refused, and an old scene goes in');

  // ---- a real folder -------------------------------------------------------------------------
  await desk.evaluate(async () => {
    // A real folder needs a person to choose it. This one belongs to the page.
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Harbour', { create: true });
    window.showDirectoryPicker = async () => root;
    window.folder = root;
  });
  const folderButton = async (name) => {
    await desk.getByRole('button', { name: 'More', exact: true }).click();
    await desk.getByRole('button', { name }).click();
  };
  await folderButton(/^Save to a folder/);
  await status(desk, 'Saved to the folder “Harbour”.');
  await ready(desk);
  const path = m.documents[names.music.id].path;
  await desk.evaluate(async (p) => {
    let dir = window.folder;
    const parts = p.split('/');
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    const handle = await dir.getFileHandle(parts.at(-1));
    const text = await (await handle.getFile()).text();
    const out = await handle.createWritable();
    await out.write(text.replace(/"pulseRate": \d+/, '"pulseRate": 123'));
    await out.close();
  }, path);
  await folderButton(/^Save to “Harbour”/);
  await desk.getByText('Changed outside Studio').waitFor();
  await ready(desk);
  assert.equal(await tempo(desk, names.music.id), 123);
  await shot(desk, 'project-desktop-folder');
  await desk.keyboard.press('Control+z');
  await status(desk, 'Undone: Took over changes from the folder');
  await ready(desk);
  assert.equal(await tempo(desk, names.music.id), 96);
  await desk.goto(studio + 'home.html');
  await desk.getByRole('link', { name: 'Open Harbour Nights' }).waitFor();
  await comfortable(desk, 'Home on a desktop');
  await shot(desk, 'home-desktop');
  step('a folder edited by hand comes back');

  assert.deepEqual(errors, []);
  console.log('Studio projects ok');
} catch (e) {
  if (errors.length) console.error('Page errors:\n' + errors.join('\n'));
  throw e;
} finally {
  await second?.close();
  await browser?.close();
  await server.close();
  rmSync(files, { recursive: true, force: true });
}
