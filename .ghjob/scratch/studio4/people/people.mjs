// Usage: node people.mjs <phone|desktop> <scenario...>. Run from the repository.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const repo = process.cwd();
const require = createRequire(repo + '/package.json');
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href.replace('index.cjs', 'dist/node/index.js')).catch(() => import(pathToFileURL(repo + '/node_modules/vite/dist/node/index.js').href));
const { launchGpuBrowser } = await import(pathToFileURL(repo + '/scripts/headless-gpu.mjs').href);
const [device, ...want] = process.argv.slice(2);
const phone = device === 'phone';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const host = await createServer({ root: repo + '/examples', configFile: repo + '/vite.config.ts', cacheDir: process.env.CACHE ?? '/tmp/vite-people-' + device, logLevel: 'error', server: { hmr: false, host: '127.0.0.1', port: 0 } });
await host.listen();
const base = host.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const say = (...a) => console.log(device, ...a);
async function open() {
  const context = await browser.newContext({ acceptDownloads: true, hasTouch: phone, isMobile: phone, viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 820 } });
  const page = await context.newPage();
  await context.addInitScript(() => { if (location.pathname.endsWith('/shell.html')) { const u = new URL(location.href); u.searchParams.set('backend', 'webgl'); history.replaceState(null, '', u); } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => say('PAGE ERROR', e.message));
  const t = (pg) => {
    const act = async (x) => (typeof x === 'string' ? pg.locator(x) : x)[phone ? 'tap' : 'click']();
    const btn = (name) => pg.getByRole('button', { name, exact: true });
    const ready = () => pg.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'));
    const shot = async (n) => { if (shots) await pg.screenshot({ path: shots + '/' + device + '-' + n + '.png' }); };
    const create = async (key, name) => { await pg.goto(base + 'studio/home.html'); await act('#project-new'); await pg.getByLabel('Name', { exact: true }).fill(name); await pg.getByLabel('Template', { exact: true }).selectOption(key); await act(btn('Create')); await btn('Edit in Studio').waitFor(); };
    const edit = async () => { await act(btn('Edit in Studio')); await ready(); };
    const hold = async (name, key) => {
      if (!phone) { await pg.keyboard.down(key); return () => pg.keyboard.up(key); }
      const p = await btn(name).boundingBox(); const cdp = await context.newCDPSession(pg);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x + p.width / 2, y: p.y + p.height / 2 }] });
      return async () => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach(); };
    };
    return { act, btn, ready, shot, create, edit, hold };
  };
  return { context, page, ...t(page), t };
}
const outputs = (page) => page.locator('output, .gameHud, #notice, dialog').evaluateAll((l) => l.filter((e) => e.offsetWidth).map((e) => (e.id || e.className || e.tagName) + ': ' + e.innerText.replace(/\s+/g, ' ').slice(0, 220)));
const S = {
  /** Finish both starters as a newcomer would: straight ahead. */
  async starters() {
    for (const [key, name] of [['walk', 'Trail'], ['drive', 'Sprint']]) {
      const u = await open(); const { page } = u;
      await u.create(key, name); await u.edit(); await u.shot(key + '-edit'); await u.act('#play'); await page.locator('#pad').waitFor(); await u.shot(key + '-play');
      const up = await u.hold('Forward', 'w'); let last = '';
      const t0 = Date.now();
      while (Date.now() - t0 < (Number(process.env.HOLD) || 90) * 1000) { const now = JSON.stringify(await outputs(page)); if (now !== last && (Date.now() - t0) % 5 < 5) last = now; if (/finish|complete|well done|★/i.test(now)) break; await page.waitForTimeout(700); if (!(await page.locator('#pad').isVisible())) break; }
      say(key, 'after holding forward', Math.round((Date.now() - t0) / 1000) + ' s', last); await u.shot(key + '-end'); await up().catch(() => {});
      await u.act('#play'); await u.ready(); say(key, 'stopped, undo label', await page.locator('#undo').getAttribute('title')); await u.context.close();
    }
  },
  /** A Windows script, a killed page and a second tab around the code editor. */
  async code() {
    const u = await open(); const { page } = u;
    await u.create('', 'Code'); await u.edit(); await u.act('#new'); await u.act(page.locator('dialog button', { hasText: 'Lift ride' })); await u.ready();
    if (phone) await u.act('[data-for=inspector]');
    await u.act(u.btn('Edit code')); const box = page.getByLabel('TypeScript source'); const src = await box.inputValue();
    say('LF script opens with', await page.locator('.behaviorDesk output').innerText());
    await u.act(page.locator('.behaviorDesk').getByRole('button', { name: 'Close', exact: true })); await u.ready();
    if (phone) await u.act('[data-for=assets]');
    const chooser = page.waitForEvent('filechooser'); await u.act('#import');
    await (await chooser).setFiles({ name: 'Windows.ts', mimeType: 'text/plain', buffer: Buffer.from(src.replace(/\r?\n/g, '\r\n')) });
    await page.locator('#files button', { hasText: 'Windows' }).waitFor(); await u.ready();
    if (phone && (await page.locator('#inspector').isVisible())) await u.act(u.btn('Close Inspect'));
    await page.locator('#docs').selectOption({ label: 'Windows' }); await box.waitFor();
    say('CRLF script, first time open:', await page.locator('.behaviorDesk output').innerText());
    await u.act(u.btn('Reset draft')); await page.waitForTimeout(600); say('after Reset draft:', await page.locator('.behaviorDesk output').innerText()); await u.shot('crlf');
    await u.act(page.locator('.behaviorDesk').getByRole('button', { name: 'Close', exact: true })); await u.ready();
    // draft, then the page dies
    await page.locator('#docs').selectOption({ label: 'Lift' }); await box.waitFor();
    await box.fill(src + '\n// my long evening of work\n'); await page.waitForTimeout(400);
    await page.reload(); await u.ready(); await page.locator('#docs').selectOption({ label: 'Lift' }).catch(() => {}); await box.waitFor();
    say('draft after a reload', (await box.inputValue()).includes('my long evening'), await page.locator('.behaviorDesk output').innerText());
    // a second tab saves the same script first
    const p2 = await u.context.newPage(); p2.setDefaultTimeout(60000); const v = u.t(p2);
    await p2.goto(page.url()); await v.ready(); await p2.locator('#docs').selectOption({ label: 'Lift' }).catch(() => {}); const b2 = p2.getByLabel('TypeScript source'); await b2.waitFor();
    await b2.fill(src + '\n// other tab\n'); await v.act(v.btn('Save behavior')); await b2.waitFor({ state: 'hidden' }); await v.ready(); await p2.close();
    await page.bringToFront(); await u.act(u.btn('Save behavior')); await page.waitForTimeout(1500);
    say('saving after the other tab:', await page.locator('.behaviorDesk output').innerText().catch(() => 'dialog closed'));
    await u.act(u.btn('Save behavior')).catch(() => {}); await page.waitForTimeout(800); say('second try:', await page.locator('.behaviorDesk output').innerText().catch(() => 'dialog closed'));
    await u.act(page.locator('.behaviorDesk').getByRole('button', { name: 'Close', exact: true })); await u.ready();
    await page.locator('#docs').selectOption({ label: 'Lift' }).catch(() => {}); await box.waitFor({ timeout: 8000 }).catch(async () => { await page.locator('#docs').selectOption({ index: 0 }); await u.ready(); await page.locator('#docs').selectOption({ label: 'Lift' }); await box.waitFor(); });
    const text = await box.inputValue(); say('opened again: my draft there', text.includes('my long evening'), 'other tab there', text.includes('other tab'), '|', await page.locator('.behaviorDesk output').innerText(), '| keys', await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('studio:draft')).map((k) => k.slice(0, 60))));
    await u.context.close();
  },
  /** The surface tool on the pier with a slower processor. */
  async slow() {
    const u = await open(); const { page } = u; const cdp = await u.context.newCDPSession(page);
    for (const world of [false, true]) {
      await page.goto(base + (world ? 'studio/world.html?world=pier' : 'studio/index.html?sample=pier') + '&proof&webgl');
      await page.waitForFunction(() => window.__pier?.read().length >= 17 && document.querySelector('.surfacePanel') && document.querySelector('canvas').clientWidth > 1);
      await page.waitForTimeout(1500);
      const screen = (...p) => page.evaluate((p) => window.__pier.screen(...p), p);
      const tap = async (x, y) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      const b = (n) => page.locator('.surfacePanel').getByRole('button', { name: n, exact: true });
      const out = () => page.locator('.surfacePanel output').innerText();
      const read = () => page.evaluate(() => JSON.stringify(window.__pier.read().map((n) => [n.id, n.position, n.rotation])));
      await u.act('#surface'); await tap(...(await screen(-3.3, 2.65, 1))); await u.act(b('Multi')); for (let i = 1; i < 5; i++) await tap(...(await screen((i - 2) * 1.65, 2.65, 1))); await u.act(b('Multi'));
      for (const rate of [1, 4, 6]) {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate }); const r = {};
        for (let i = 0; i < 8; i++) { const was = await read(); await u.act(b('Drop')); await page.waitForTimeout(250); const o = await out(); r[o] = (r[o] ?? 0) + 1; if ((await read()) !== was) { await u.act('#undo'); await page.waitForTimeout(200); if (!(await page.locator('.surfacePanel').isVisible())) await u.act('#surface'); } }
        say(world ? 'Worlds' : 'Scene', 'pier, 5 crates, Drop x8, processor /' + rate, JSON.stringify(r));
      }
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await u.shot('slow-' + (world ? 'world' : 'scene'));
    }
    await u.context.close();
  },
  /** Undo while a drag is held, Escape, D while typing, tool and Play. */
  async tool() {
    const u = await open(); const { page } = u;
    await u.create('empty', 'Tool'); await u.edit();
    if (phone) await u.act('[data-for=tree]');
    say('rows', (await page.locator('#rows').innerText()).replace(/\s+/g,' ').slice(0,300)); await u.act(page.locator('#rows button').filter({ hasText: /Finish\s*$/ }).first()); if (phone) { const c = page.getByRole('button', { name: /^Close/ }).first(); if (await c.isVisible()) await u.act(c); }
    await u.act('#focus'); await u.act('#surface'); await page.waitForTimeout(500); await u.shot('tool-open');
    const c = await page.locator('#canvas').boundingBox(); const panel = await page.locator('.surfacePanel').boundingBox(); say('canvas', JSON.stringify(c), 'panel', JSON.stringify(panel));
    const project = () => page.evaluate(async () => { const { workspaceStore } = await import('/studio/project/kinds.ts').catch(() => ({})); return !!workspaceStore; });
    say('store reachable', await project());
    await u.act(page.locator('.surfacePanel').getByRole('button', { name: 'Drop', exact: true })); await page.waitForTimeout(800); say('Drop of the finish beam:', await page.locator('.surfacePanel output').innerText()); await u.ready(); await u.shot('tool-dropped');
    await u.act('#undo'); await u.ready(); say('undo:', await page.locator('#undo').getAttribute('title'), 'panel still open', await page.locator('.surfacePanel').isVisible(), 'pressed', await page.locator('#surface').getAttribute('aria-pressed'));
    await u.context.close();
  },
  /** Another tab saves the script while this one holds a draft, and this one has heard of it. */
  async heard() {
    const u = await open(); const { page } = u;
    await u.create('', 'Code'); await u.edit(); await u.act('#new'); await u.act(page.locator('dialog button', { hasText: 'Lift ride' })); await u.ready();
    const box = page.getByLabel('TypeScript source'); const desk = page.locator('.behaviorDesk');
    const openIt = async (pg, r) => { await pg.locator('#docs').selectOption({ label: 'Lift ride' }).catch(() => {}); await r(); await pg.locator('#docs').selectOption({ label: 'Lift' }); await pg.getByLabel('TypeScript source').waitFor(); };
    await openIt(page, u.ready); const src = await box.inputValue();
    await box.fill(src + '\n// my long evening of work\n');
    const p2 = await u.context.newPage(); p2.setDefaultTimeout(60000); const v = u.t(p2); await p2.goto(page.url()); await v.ready();
    if (await p2.getByLabel('TypeScript source').isVisible()) await v.act(p2.locator('.behaviorDesk').getByRole('button', { name: 'Close', exact: true }));
    await openIt(p2, v.ready); const b2 = p2.getByLabel('TypeScript source'); await b2.fill(src + '\n// other tab\n'); await v.act(v.btn('Save behavior')); await b2.waitFor({ state: 'hidden' }); await v.ready(); await p2.close();
    await page.bringToFront(); await page.waitForTimeout(3000); await u.act(u.btn('Save behavior')); await page.waitForTimeout(1500);
    say('heard, save says:', await desk.locator('output').innerText().catch(() => 'dialog closed')); await u.shot('heard');
    await u.act(desk.getByRole('button', { name: 'Close', exact: true })); await u.ready(); await openIt(page, u.ready);
    const text = await box.inputValue(); say('opened again: my draft', text.includes('my long evening'), 'other tab', text.includes('other tab'), '|', await desk.locator('output').innerText());
    say('files', await page.locator('#docs option').allTextContents()); await u.shot('heard-again'); await u.context.close();
  },
  /** The page dies with a draft in it, another tab saves the script, the page comes back. */
  async died() {
    const u = await open(); const { page } = u;
    await u.create('', 'Code'); await u.edit(); await u.act('#new'); await u.act(page.locator('dialog button', { hasText: 'Lift ride' })); await u.ready();
    const box = page.getByLabel('TypeScript source'); const desk = page.locator('.behaviorDesk');
    await page.locator('#docs').selectOption({ label: 'Lift' }); await box.waitFor(); const src = await box.inputValue(); const url = page.url();
    await box.fill(src + '\n// my long evening of work\n'); await page.waitForTimeout(400); await page.goto('about:blank');
    const p2 = await u.context.newPage(); p2.setDefaultTimeout(60000); const v = u.t(p2); await p2.goto(url); await v.ready(); const b2 = p2.getByLabel('TypeScript source');
    if (!(await b2.isVisible())) await p2.locator('#docs').selectOption({ label: 'Lift' }); await b2.waitFor(); await b2.fill(src + '\n// other tab\n'); await v.act(v.btn('Save behavior')); await b2.waitFor({ state: 'hidden' }); await v.ready(); await p2.close();
    await page.goto(url); await u.ready(); if (!(await box.isVisible())) await page.locator('#docs').selectOption({ label: 'Lift' }); await box.waitFor(); await page.waitForTimeout(500); const text = await box.inputValue();
    say('died: my draft shown', text.includes('my long evening'), '| other tab', text.includes('other tab'), '|', await desk.locator('output').innerText(), '| files', await page.locator('#docs option').allTextContents(), '| still in storage', await page.evaluate(() => Object.values(sessionStorage).some((x) => x.includes('my long evening'))));
    await u.context.close();
  },
  /** Runs into the finish by itself and says what the screen says while passing it. */
  async finish() {
    for (const [key, name] of [['walk', 'Trail'], ['drive', 'Sprint']]) {
      const u = await open(); const { page } = u; await u.create(key, name); await u.edit(); await u.act('#play'); await page.locator('#pad').waitFor();
      const up = await u.hold('Forward', 'w'); const seen = [];
      for (let i = 0; i < 24; i++) { await page.waitForTimeout(500); const now = JSON.stringify([await outputs(page), await page.locator('.courseHint').innerText().catch(() => 'no hint')]); if (now !== seen.at(-1)) seen.push(now); if (i % 4 === 0) await u.shot('finish-' + key + '-' + i); }
      await up(); say(key, seen.length, 'states', seen.slice(0, 2).join(' '), '...', seen.slice(-2).join(' ')); await u.context.close();
    }
  },
  /** The solver with its own 32 ms on 3 x 3 real terrain tiles with 40 props each, first call in a fresh page included. */
  async budget() {
    for (const rate of [1, 4, 6]) for (const count of [1, 5, 10, 20, 40]) {
      const u = await open(); const { page } = u; await page.goto(base + 'studio/home.html'); await page.locator('#project-new').waitFor();
      const cdp = await u.context.newCDPSession(page); 
      const at = '/@fs' + repo + '/';
      await page.evaluate(async (at) => { window.M = { ...(await import(at + 'src/experimental/surfaceSnap.ts')), ...(await import(at + 'tools/editor/worldView.ts')), ...(await import(at + 'tools/editor/surfacePlacement.ts')), ...(await import(at + 'tools/editor/worldSamples.ts')), ...(await import(at + 'src/experimental/scene.ts')) }; }, at);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      const r = await page.evaluate((count) => { const { WorldView, stressWorld, box, placement, snapSurface } = window.M; const w = stressWorld(3); const t = w.tiles.find((t) => t.x === 0 && t.z === 0) ?? w.tiles[4]; const ids = [];
        for (let i = 0; i < count; i++) { const n = box('n' + i); n.position = [t.x * 40 - 18 + (i % 10) * 4, 30, t.z * 40 - 15 + Math.floor(i / 10) * 4]; t.nodes.push(n); ids.push('n' + i); }
        const v = new WorldView(undefined, { has: () => false }, {}); for (const x of w.tiles) v.show(x); v.root.updateMatrixWorld(true);
        const s0 = performance.now(); const s = placement(v.surfaceItems(), v.terrainMeshes(), ids); const begin = performance.now() - s0; const out = []; for (let i = 0; i < 20; i++) { try { out.push(Math.round(snapSurface(s.index, { bodies: s.bodies, lean: false }).ms)); } catch { out.push('x'); } } return { begin: Math.round(begin), out }; }, count);
      say('processor /' + rate, count, 'objects · pick up', r.begin, 'ms · 20 solves (x = limit reached):', r.out.join(' ')); await u.context.close();
    }
  },
  async beacon() {
    const u = await open(); const { page } = u;
    await u.create('', 'Radio'); await u.act(u.btn('Stories')); await u.act(page.locator('dialog button').filter({ hasText: 'Beacon Pass' }).first()); await page.getByLabel('Branch on').first().waitFor(); await u.shot('beacon-editor');
    await u.act(u.btn('Play')); const f = page.frameLocator('.missionPreview iframe'); await u.act(f.locator('#start')); await f.getByRole('button', { name: 'Repair the relay' }).waitFor(); await u.shot('beacon-choice');
    await u.act(u.btn('Back to story')); await u.act(u.btn('Done')); await page.waitForTimeout(800); say('project page after a story', (await page.locator('#status').innerText()), '| undo', await page.getByRole('button', { name: /undo/i }).first().getAttribute('title')); await u.shot('beacon-project'); await u.context.close();
  },
};
for (const w of want) { const t = Date.now(); try { await S[w](); say(w, 'done', Math.round((Date.now() - t) / 1000) + ' s'); } catch (e) { say(w, 'STOPPED', String(e.message).slice(0, 700)); } }
await browser.close(); await host.close(); process.exit(0);
