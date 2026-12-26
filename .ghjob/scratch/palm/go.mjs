// node go.mjs <engine> <backend> <from title|play> <hops a,b,c> [near]
import { createRequire } from 'node:module';
const pw = createRequire(process.cwd() + '/')('playwright');
const [, , engine, backend, start, hops, secs = '8'] = process.argv;
const list = hops.split(','), t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const say = (...a) => console.log(at(), ...a);
const b = await pw[engine].launch(engine === 'chromium' ? { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'] } : {});
const c = await b.newContext({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, ...(engine === 'webkit' ? { userAgent: pw.devices['iPhone 15 Pro landscape'].userAgent } : {}) });
const p = await c.newPage(); let quiet = 0;
p.on('pageerror', (e) => say('PAGEERROR', e.message.slice(0, 300), (e.stack || '').split('\n').slice(0, 5).join(' < ').slice(0, 600)));
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' && quiet++ < 25 || /\[Curbside\]/.test(t)) say(m.type(), t.slice(0, 500)); });
p.on('requestfailed', (r) => say('failed', r.url(), r.failure()?.errorText)); p.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()));
p.on('crash', () => { say('CRASH'); process.exit(3); }); p.on('framenavigated', (f) => f === p.mainFrame() && say('navigated', f.url()));
await p.goto(`https://deeek.org/fresnel-engine/curbside/?tier=phone&backend=${backend}&map=${list[0]}${start === 'play' ? '&play=1' : ''}`, { waitUntil: 'commit' });
await p.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 420000 }); say('booted', list[0]);
const press = async (find) => { const r = await p.waitForFunction(find, null, { timeout: 60000 }); const q = await r.jsonValue(); await p.touchscreen.tap(q[0], q[1]); };
let bad = 0;
for (const to of list.slice(1)) {
  await p.waitForTimeout(+secs * 1000);
  if (await p.evaluate(() => document.body.dataset.scene === 'play' || !!document.querySelector('.hud-pause')?.offsetParent)) {
    await press(() => { const e = document.querySelector('.hud-pause'); const r = e?.getBoundingClientRect(); return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; }); say('pause'); await p.waitForTimeout(1500);
  }
  await press(() => { for (const e of document.querySelectorAll('button,[role=button],a')) if (/World map/i.test(e.textContent) && e.offsetParent) { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; } return null; }); say('world map'); await p.waitForTimeout(1500);
  const r = await p.evaluate((to) => { const e = document.querySelector(`#world-map .wm-pin[data-place="${to}"]`); const r = e?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2, e.className]; }, to); say('pin', JSON.stringify(r)); await p.touchscreen.tap(r[0], r[1]); await p.waitForTimeout(800);
  say('go', JSON.stringify(await p.evaluate(() => { const g = document.querySelector('#world-map .wm-go'); const r = g.getBoundingClientRect(); return [g.textContent, g.disabled, r.x, r.y, r.width, r.height, document.querySelector('#world-map .wm-place')?.textContent.slice(0, 160)]; })));
  await press(() => { const r = document.querySelector('#world-map .wm-go').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const s = Date.now(); let last = '', ok = false;
  while (Date.now() - s < 300000) {
    await p.waitForTimeout(1000);
    const q = await p.evaluate(() => { const e = document.querySelector('#passage'); return [new URLSearchParams(location.search).get('map'), e ? e.className + ' ' + Math.round(100 * parseFloat(e.style.getPropertyValue('--far') || 0)) + '%' : 'no passage', !!window.curbsideDemo, document.body.dataset.scene]; }).catch((e) => ['?', e.message.slice(0, 80)]);
    if (JSON.stringify(q) !== last) say(to, last = JSON.stringify(q));
    if (q[0] === to && q[1] === 'no passage') { ok = true; break; }
  }
  say(ok ? 'ARRIVED' : 'NEVER ARRIVED', to, Math.round((Date.now() - s) / 1000) + 's'); if (!ok) { bad++; break; }
  await p.waitForTimeout(3000); say(JSON.stringify(await p.evaluate(() => ({ draws: window.curbsideDemo?.pipeline?.stats?.draws, tris: window.curbsideDemo?.pipeline?.stats?.triangles, cross: window.curbsidePage?.crossings?.slice?.(-1) })).catch((e) => e.message)));
}
await p.screenshot({ path: 'x.png', timeout: 60000 }).catch(() => {}); await Promise.race([b.close(), new Promise((r) => setTimeout(r, 5000))]); process.exit(bad ? 1 : 0);
