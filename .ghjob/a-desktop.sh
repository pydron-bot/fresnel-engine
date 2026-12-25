cat > scripts/zz-audit.mjs <<'ZZEND'
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const out = process.env.OUT; mkdirSync(out, { recursive: true });
const only = (process.argv[2] ?? 'phone,desktop').split(','), parts = (process.argv[3] ?? 'key,park,pass').split(',');
const host = await createServer({ cacheDir: 'node_modules/.vite-audit3', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen();
const browser = await launchGpuBrowser();
const audit = (top) => {
  const seen = [];
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (!(r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05)) return false; const x = r.x + r.width / 2, y = r.y + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false; const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h) || h.contains(e) && getComputedStyle(e).pointerEvents === 'none'); };
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40);
  if (document.documentElement.scrollWidth > innerWidth + 1) seen.push('PAGE WIDER ' + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('button,select,input,textarea,[role=button],summary')) {
    if (!vis(e)) continue; const r = e.getBoundingClientRect();
    if (Math.min(r.width, r.height) < 40) seen.push('small ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + name(e));
    if (e.tagName === 'BUTTON' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) seen.push('text over ' + name(e));
    if (r.right > innerWidth + 1 || r.left < -1) seen.push('off side ' + name(e));
  }
  for (const e of document.querySelectorAll('strong,span,small,output,h1,h2,p,label')) {
    if (!vis(e) || e.children.length) continue; const s = getComputedStyle(e);
    if (s.overflow !== 'visible' && e.scrollWidth > e.clientWidth + 1) seen.push('cut ' + name(e));
  }
  return [...new Set(seen)];
};
async function run(device) {
  const phone = device !== 'desktop';
  const size = { phone: [360, 640], wide: [740, 360], desktop: [1220, 790] }[device];
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, ...(phone && { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }) });
  const page = await ctx.newPage(); page.setDefaultTimeout(40000);
  page.on('pageerror', (e) => console.log(device, 'PAGE ERROR', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log(device, 'console', m.text().slice(0, 200)));
  const act = (el) => (typeof el === 'string' ? page.locator(el).first() : el)[phone ? 'tap' : 'click']();
  const btn = (n) => page.getByRole('button', { name: n, exact: true });
  let n = 0;
  const look = async (label) => { await page.waitForTimeout(250); await page.screenshot({ path: `${out}/${device}-${label}.png` }); const a = await page.evaluate(audit); console.log('--', device, ++n, label, a.length ? '\n     ' + a.join('\n     ') : 'ok'); };
  const ready = () => page.waitForFunction(() => document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'));
  const fresh = async (name) => {
    await page.goto(host.resolvedUrls.local[0] + 'studio/home.html'); await act('#project-new');
    await page.getByLabel('Name', { exact: true }).fill(name); await page.getByLabel('Template', { exact: true }).selectOption(''); await act(btn('Create'));
  };
  const hold = async (name, ms) => { const b = await btn(name).boundingBox(); const cdp = await ctx.newCDPSession(page); if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] }); else await page.keyboard.down('w'); await page.waitForTimeout(ms); if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await page.keyboard.up('w'); };
  const memory = async (label) => {
    const url = new URL(page.url()); url.searchParams.set('check', '1'); await page.goto(url.href); await ready();
    const seen = [];
    for (let i = 0; i < 4; i++) { await act('#play'); if (await btn('Allow and play').isVisible().catch(() => false)) await act(btn('Allow and play')); await page.locator('#pad').waitFor(); await page.waitForTimeout(900); await act('#play'); await ready(); await page.waitForTimeout(500); seen.push(await page.evaluate(() => { const m = window.studioMemory(); return [m.geometries, m.textures, m.programs ?? 0].join('/') })); }
    console.log('MEMORY', device, label, 'geometries/textures after each Stop', seen.join('  '));
  };
  try {
    if (parts.includes('key')) {
      await fresh('Overlook'); await act(btn('Edit in Studio')); await ready(); await act('#new'); await look('key-1-new');
      await act(page.locator('dialog button', { hasText: 'Key walk' })); await ready(); await look('key-2-scene');
      if (phone) { await act('[data-for=inspector]'); await page.getByLabel('radius', { exact: true }).scrollIntoViewIfNeeded(); }
      await look('key-3-inspector'); if (phone) await act(btn('Close Inspect'));
      await page.locator('#docs').selectOption({ label: 'Key gate' }); const src = page.getByLabel('TypeScript source'); await src.waitFor(); await look('key-4-code');
      await act(btn('Complete')); await look('key-5-complete'); await act(btn('Close'));
      await act('#play'); await btn('Allow and play').waitFor(); await look('key-6-ask'); await act(btn('Allow and play')); await page.locator('#pad').waitFor(); await look('key-7-play');
      await hold('Forward', 1500); await look('key-8-open'); await act('#play'); await ready(); await memory('key');
      await act('#project'); await page.waitForURL('**/project.html?id=p-*'); await btn('Publish game').waitFor(); await look('key-9-files'); await act(btn('Publish game')); await page.locator('dialog button', { hasText: 'Single file' }).waitFor(); await look('key-10-publish');
    }
    if (parts.includes('park')) {
      await fresh('Park'); await act(btn('Edit in Studio')); await ready(); await act('#new'); await act(page.locator('dialog button', { hasText: 'Park walk' })); await ready(); await look('park-1-scene');
      await act('#play'); await btn('Walk to seat').waitFor(); await look('park-2-play'); await act(btn('Walk to seat')); await btn('Get up').waitFor(); await look('park-3-sit'); await act('#play'); await ready(); await memory('park');
      await page.locator('#docs').selectOption({ label: 'Walk and sit' }); await btn('Save graph').waitFor(); await look('park-4-states');
      for (const t of ['Transitions', 'Layers', 'Parameters']) { await act(btn(t)); await look('park-5-' + t); } await act(btn('Close graph'));
      if (phone) await act('[data-for=assets]'); await act(btn('Park bench')); await look('park-6-asset'); await act(btn('Parts and points')); await page.getByLabel('New point name').waitFor(); await look('park-7-parts'); await act(btn('Cancel'));
      const pick = page.waitForEvent('filechooser'); await act(btn('Replace file')); await (await pick).setFiles('examples/public/studio-samples/park-bench-wide.glb'); await page.locator('.reviewModel [role=status]', { hasText: 'matched' }).waitFor(); await look('park-8-review'); await act(btn('Replace model')); await ready(); await look('park-9-replaced');
    }
    if (parts.includes('pass')) {
      await fresh('Trail'); await act(btn('Stories')); await look('pass-1-stories'); await act(page.locator('dialog button', { hasText: 'Beacon Pass' })); await page.getByLabel('Branch on').first().waitFor(); await look('pass-2-editor');
      await page.getByLabel('Wait beyond (m)').scrollIntoViewIfNeeded(); await look('pass-3-guide'); await act(btn('Edit mission').first()); await page.locator('.missionEditor nav').last().waitFor(); await look('pass-4-mission'); await page.locator('.missionEditor').last().getByRole('button', { name: 'Done' }).last()[phone ? 'tap' : 'click'](); await page.waitForTimeout(400);
      await act(btn('Play')); const f = page.frameLocator('.missionPreview iframe'); await f.locator('#start').waitFor(); await look('pass-5-cover'); await act(f.locator('#start')); await f.getByRole('button', { name: 'Repair the relay' }).waitFor(); await look('pass-6-choice'); await act(f.getByRole('button', { name: 'Repair the relay' })); await page.waitForTimeout(2500); await look('pass-7-walk'); await act(f.getByRole('button', { name: 'Pause' })); await look('pass-8-pause');
      await act(btn('Back to mission')); await act(btn('Done')); await look('pass-9-files');
    }
  } catch (e) { console.log(device, 'STOPPED', e.message.slice(0, 600)); await page.screenshot({ path: `${out}/${device}-stopped.png` }); }
  await ctx.close();
}
try { for (const d of only) await run(d); } finally { await browser.close(); await host.close(); }
ZZEND
OUT=/tmp/shots node scripts/zz-audit.mjs desktop
