import { preview } from 'vite';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const site = process.argv.includes('--site');
const server = await preview(site ? { configFile: 'vite.config.ts', build: { outDir: '../dist-demo' }, preview: { host: '127.0.0.1', port: 0 } } : { configFile: 'tools/editor/vite.config.ts', preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0] + (site ? 'studio/' : '');
const browser = await launchGpuBrowser();
const out = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const count = () => {
  const P = WebGL2RenderingContext.prototype, live = (window.__live = {});
  for (const k of ['Buffer', 'Texture', 'Program', 'Framebuffer', 'VertexArray', 'Renderbuffer']) {
    live[k] = 0; const c = P['create' + k], d = P['delete' + k];
    P['create' + k] = function (...a) { live[k]++; return c.apply(this, a); };
    P['delete' + k] = function (x) { if (x) live[k]--; return d.call(this, x); };
  }
};
async function open(opt, q) {
  const ctx = await browser.newContext(opt), page = await ctx.newPage();
  page.on('pageerror', (e) => out('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && out('console', m.text().slice(0, 200)));
  await page.addInitScript(count);
  await page.goto(base + 'world.html?' + q + '&probe&webgl');
  const ready = () => page.waitForFunction(() => window.__roads?.view.metrics.ready && window.__roads.view.metrics.draws > 0, null, { timeout: 120000 });
  await ready(); return { ctx, page, ready };
}
const state = (page) => page.evaluate(() => { const vis = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }; return { mode: __roads.view.mode, dataWalk: document.body.hasAttribute('data-walk'), tools: vis('#tools'), actions: vis('#actions'), pad: vis('.townPad'), msg: document.querySelector('#msg')?.textContent, undo: __roads.project.canUndo, people: __roads.project.town.people }; });
const part = async (n, f) => { try { out('== ' + n); await f(); } catch (e) { out('PART FAILED', n, e.message.slice(0, 600)); } };
await part('css and start of the drawn worlds', async () => {
  for (const w of ['town', 'blank', 'dockside', 'roads']) { const { ctx, page } = await open({ viewport: { width: 1120, height: 740 } }, 'world=' + w); await page.evaluate(() => { if (__roads.view.mode === 'play') document.querySelector('#edit').click(); }); await page.click('#town');
    out(w, await page.evaluate(() => { const d = document.querySelector('.town-sheet'), c = getComputedStyle(d); return { title: document.title, sheetRadius: c.borderRadius, width: c.width, header: getComputedStyle(d.querySelector('header')).position }; })); await ctx.close(); }
});
await part('Escape and Ctrl+Z on foot', async () => {
  for (const key of ['Escape', 'Control+z']) {
    const { ctx, page, ready } = await open({ viewport: { width: 1120, height: 740 } }, 'world=town');
    await page.click('#town'); await page.fill('#people', '9'); await page.click('#saveTown'); await ready(); await page.click('#play'); out('before', await state(page));
    await page.click('#walk'); await page.waitForTimeout(500); out('on foot', await state(page));
    await page.keyboard.press(key); await page.waitForTimeout(1500); out('after ' + key, await state(page));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500); out('Escape again', await state(page)); await ctx.close();
  }
});
if (!site) {
  await part('memory over many undos of a whole town', async () => {
    const { ctx, page, ready } = await open({ viewport: { width: 844, height: 390 } }, 'world=town');
    await page.click('#town'); await page.click('#newTown'); await ready(); const cdp = await ctx.newCDPSession(page);
    const mem = async () => { await cdp.send('HeapProfiler.collectGarbage'); return { ...(await page.evaluate(() => __live)), heapMB: Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e5) / 10 }; };
    for (let i = 0; i < 24; i++) { await page.click('#undo'); await page.waitForTimeout(50); await ready(); await page.waitForTimeout(150); if (i % 4 === 0) out('town', i, await mem()); await page.click('#redo'); await page.waitForTimeout(50); await ready(); await page.waitForTimeout(150); if (i % 4 === 0) out('empty', i, await mem()); }
    out('walking and stopping'); await page.click('#undo'); await ready(); await page.click('#play');
    for (let i = 0; i < 20; i++) { await page.click('#walk'); await page.waitForTimeout(120); await page.click('#leaveTown'); await page.waitForTimeout(60); if (i % 5 === 0) out('walk', i, await mem()); }
    await ctx.close();
  });
  const look = (page, name, scope = 'body') => page.evaluate(([name, scope]) => { const W = innerWidth, H = innerHeight, bad = []; let n = 0;
      for (const b of document.querySelector(scope).querySelectorAll('button,select,input,a')) { const r = b.getBoundingClientRect(); if (!r.width || getComputedStyle(b).visibility === 'hidden') continue; const dlg = document.querySelector('dialog[open]'); if (dlg && !dlg.contains(b)) continue; n++; const id = (b.id || b.textContent.trim().slice(0, 14)), why = [];
        if (r.left < -1 || r.right > W + 1) why.push(`x ${Math.round(r.left)}..${Math.round(r.right)}`); if (!dlg && (r.top < -1 || r.bottom > H + 1)) why.push(`y ${Math.round(r.top)}..${Math.round(r.bottom)}`);
        if (Math.min(r.width, r.height) < 36 && b.type !== 'checkbox' && b.type !== 'range') why.push(`small ${Math.round(r.width)}x${Math.round(r.height)}`);
        if (!dlg && !why.length) { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (t && !b.contains(t)) why.push('covered by ' + (t.id || t.className || t.tagName)); }
        if (why.length) bad.push(id + ': ' + why.join(', ')); }
      const v = document.querySelector('#viewport').getBoundingClientRect(); return `${name} ${W}x${H}: ${n} controls, view ${Math.round(v.width)}x${Math.round(v.height)}; ` + (bad.join(' | ') || 'all reachable'); }, [name, scope]).then(out);
  await part('phone layout', async () => {
    for (const viewport of [{ width: 390, height: 780 }, { width: 852, height: 393 }]) {
      const { ctx, page, ready } = await open({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, 'world=town');
      await look(page, 'play'); await page.tap('#edit'); await look(page, 'edit'); await page.tap('#new'); await look(page, 'draft'); await page.tap('#edit');
      await page.tap('#town'); await look(page, 'town sheet'); await page.tap('#front summary'); await page.waitForTimeout(300); await look(page, 'town sheet, along'); await page.tap('#closeTown');
      await page.tap('#land'); await look(page, 'land sheet'); await page.tap('#saveLand'); await look(page, 'land drawing'); await page.tap('#landActions button');
      const h = await page.evaluate(() => { const h = __roads.project.plan.houses[3], r = document.querySelector('#viewport canvas').getBoundingClientRect(), [x, y] = __roads.view.screen({ x: h.x, y: 0, z: h.z }); return { x: x + r.x, y: y + r.y }; }); await page.touchscreen.tap(h.x, h.y); await page.waitForTimeout(200); await look(page, 'house picked');
      await page.tap('#play'); await page.tap('#walk'); await page.waitForTimeout(400); await look(page, 'on foot'); await page.tap('#townDoor'); await page.waitForTimeout(200); await look(page, 'in the car'); await ctx.close();
    }
  });
}
await part('export', async () => {
  const { ctx, page } = await open({ viewport: { width: 1120, height: 740 }, acceptDownloads: true }, 'world=town'); await page.click('#town'); await page.click('summary:text-is("Town files")');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#exportTown')]); const p = await d.path(); const { statSync } = await import('node:fs'); out(d.suggestedFilename(), statSync(p).size); await ctx.close();
});
await browser.close(); await server.close();
