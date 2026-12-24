// look.mjs <out>: the install UI as each visitor sees it
import { preview } from 'vite'; import { mkdirSync } from 'node:fs'; import { launchGpuBrowser } from './headless-gpu.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true }); const only = process.argv[3]?.split(',');
const server = await preview({ configFile: false, base: '/fresnel-engine/', build: { outDir: 'dist-demo' }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
const site = server.resolvedUrls.local[0]; const browser = await launchGpuBrowser();
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const V = { phone: [852, 393, IPHONE, true], upright: [393, 852, IPHONE, true], ipad: [1180, 820, MAC, true], insta: [852, 393, IPHONE.replace(/Version.*$/, 'Mobile/15E148 Instagram 390.0'), true], mac: [1280, 720, MAC, false], chrome: [1280, 720, undefined, false] };
const G = { curbside: [() => document.querySelector('.title-modes')?.offsetHeight > 0 && document.getElementById('cs-loader').classList.contains('done'), 'tier=phone&map=city'], tether: [() => window.__tether, 'tier=phone'], 'storm-rescue': [() => document.documentElement.dataset.ready === 'true', 'tier=phone'] };
for (const g of Object.keys(G)) await Promise.all([Object.entries(V).slice(0, 3), Object.entries(V).slice(3)].map(async (set) => { for (const [v, [width, height, userAgent, touch]] of set) {
  if (only && !only.includes(g) && !only.includes(v)) continue;
  const c = await browser.newContext({ viewport: { width, height }, userAgent, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  await c.addInitScript(([w]) => { if (w) Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }); }, [touch]);
  const p = await c.newPage(); p.setDefaultTimeout(200000); p.on('pageerror', (e) => console.log(g, v, 'ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(g, v, 'console', m.text().slice(0, 200)));
  try {
    await p.goto(`${site}${g}/?${G[g][1]}&backend=${v === 'ipad' ? 'webgpu' : 'webgl'}`); await p.waitForFunction(G[g][0]);
    if (v === 'chrome') await p.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.asked = true; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); dispatchEvent(e); });
    await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/${g}-${v}.jpg`, type: 'jpeg', quality: 55 });
    const r = await p.evaluate(() => ({ text: [...document.querySelectorAll('.a2hs,#install-card')].filter((e) => e.offsetHeight).map((e) => e.innerText), box: [...document.querySelectorAll('.a2hs,#install-card')].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.right, b.bottom].map(Math.round); }), offline: [...document.querySelectorAll('.title-offline,#offline-state,#offline,.offline-state')].map((e) => e.textContent), launch: document.querySelectorAll('link[rel=apple-touch-startup-image]').length }));
    console.log(g, v, JSON.stringify(r));
    if (v === 'phone' || v === 'mac') { // open the install entry, then dismiss for good
      if (g === 'tether') { await p.evaluate(() => { let e = document.getElementById('btn-install'); for (let d = e.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; }); await p.click('#settings-open'); await p.waitForTimeout(500); await p.locator('#btn-install').scrollIntoViewIfNeeded().catch((e) => console.log('hidden install', e.message.slice(0, 90))); await p.locator('#btn-install').click({ timeout: 5000 }).catch((e) => console.log(g, v, 'click', e.message.slice(0, 200))); await p.waitForTimeout(800); await p.screenshot({ path: `${out}/${g}-${v}-options.jpg`, type: 'jpeg', quality: 55 }); }
      else if (v === 'mac') { await p.locator(g === 'curbside' ? '.title-install' : '#install').first().click({ timeout: 5000 }).catch((e) => console.log(g, v, 'click', e.message.slice(0, 200))); await p.waitForTimeout(800); await p.screenshot({ path: `${out}/${g}-${v}-open.jpg`, type: 'jpeg', quality: 55 }); }
    }
  } catch (e) { console.log(g, v, 'FAILED', e.message.slice(0, 300)); await p.screenshot({ path: `${out}/${g}-${v}-failed.jpg`, type: 'jpeg', quality: 50 }).catch(() => {}); }
  await c.close();
} }));
await browser.close(); await server.close();
