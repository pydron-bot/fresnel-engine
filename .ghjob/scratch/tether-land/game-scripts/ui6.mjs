import { preview } from 'vite';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const [w, h] = process.argv[2].split('x').map(Number), phone = process.argv[3] === 'phone';
const server = await preview({ configFile: false, root: process.cwd(), build: { outDir: 'dist-tether' }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--disable-features=Vaapi,VaapiVideoDecoder'] });
const log = (...a) => console.log('UI', w + 'x' + h, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const base = server.resolvedUrls.local[0] + 'index.html?tier=phone' + (phone ? '&touch=1' : '');
const open = async (saves) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); if (saves) await ctx.addInitScript((s) => { if (!localStorage.getItem('zz')) { localStorage.setItem('zz', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } }, saves); const page = await ctx.newPage(); page.on('pageerror', (e) => log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && log('console', m.text().slice(0, 200))); page.setDefaultTimeout(60000); await page.goto(base); await page.waitForFunction(() => !!window.__tether, null, { timeout: 180000 }); await page.waitForTimeout(2500); return page; };
let page = await open();
const cdp = await page.context().newCDPSession(page);
const press = async (x, y, ms) => { if (phone) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await page.waitForTimeout(ms); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); } await page.waitForTimeout(600); };
const at = (sel) => page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, e = document.elementFromPoint(x, y); return { x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height), hit: e === el || el.contains(e), top: e && e.tagName + '#' + e.id + '.' + (e.className?.baseVal ?? e.className) }; }, sel);
const tac = () => page.evaluate(() => !document.querySelector('.tac-overlay').classList.contains('hidden'));
const pic = async (n) => { const b = await page.screenshot({ type: 'jpeg', quality: 45, scale: 'css' }).catch(() => null); if (b) console.log('PIC ' + n + '-' + w + 'x' + h + ' ' + b.toString('base64')); };
const step = async (n, f) => { try { await f(); } catch (e) { log('FAILED', n, String(e.message).replace(/\s+/g, ' ').slice(0, 500)); } };
const outside = (root) => page.evaluate((root) => { const w = innerWidth, h = innerHeight; const bs = [...document.querySelectorAll(root + ' button, ' + root + ' select, ' + root + ' input')].map((b) => [b.dataset?.action || b.id || b.textContent.trim().slice(0, 18), b, b.getBoundingClientRect()]).filter(([, b, r]) => r.width > 0 && getComputedStyle(b).visibility !== 'hidden'); const off = bs.filter(([, , r]) => r.right > w + 1 || r.x < -1 || r.bottom > h + 1 || r.y < -1).map(([n, , r]) => n + '@' + [r.x, r.y, r.right, r.bottom].map(Math.round)); const over = []; bs.forEach(([a, , r], i) => bs.slice(i + 1).forEach(([b, , s]) => { if (Math.min(r.right, s.right) - Math.max(r.x, s.x) > 3 && Math.min(r.bottom, s.bottom) - Math.max(r.y, s.y) > 3) over.push(a + ' x ' + b); })); return { n: bs.length, off, over }; }, root);
const deadline = setTimeout(() => { log('gave up at 14 min'); process.exit(3); }, 840000);

const hits = (sels) => page.evaluate((sels) => Object.fromEntries(sels.map((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.getBoundingClientRect().width > 0); if (!el) return [s, 'none']; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [s, (e === el || el.contains(e) ? 'reaches it' : 'goes to ' + e?.tagName + '#' + e?.id) + ', pointer-events ' + getComputedStyle(el).pointerEvents]; })), sels);
const waitFor = async (f, ms = 15000) => page.waitForFunction(f, null, { timeout: ms }).then(() => true, () => false);
const tap = async (sel) => { const o = await at(sel); if (!o || !o.w) return 'none'; await press(o.x, o.y, 100); await page.waitForTimeout(2500); return o; };
const SELS = ['.tac-close', '[data-tab=sector]', '[data-tab=frontier]', '.tac-reset', '.tac-canvas-wrap canvas', '.tac-spawns button', '.tac-calls button', '.lat-node circle'];

await step('trapped', async () => {
  await page.evaluate(() => document.querySelector('#deploy').click()); await page.waitForFunction(() => document.body.dataset.screen === 'playing' && __tether.match.world.time > 0.5, null, { timeout: 300000 });
  await page.evaluate(() => { const w = __tether.match.world; for (const q of w.players) w.invulnerable.add(q.id); w.dev.freezeBots = true; });
  const st = () => page.evaluate(() => ({ screen: document.body.dataset.screen, open: !document.querySelector('.tac-overlay').classList.contains('hidden'), weapon: __tether.match.world.players[__tether.match.human].weapon, y: +__tether.match.world.players[__tether.match.human].pos.y.toFixed(2) }));
  await tap('.minimap canvas'); log('TRAP map open by a tap on the minimap', await st()); await tap('.tac-close'); log('TRAP after a tap on its close button', await st()); await press(8, h - 8, 100); await page.waitForTimeout(1500); log('TRAP after a tap beside the card', await st());
  await tap('[data-action=swap]'); log('TRAP after a tap on Swap', await st()); await tap('[data-action=pause]'); log('TRAP after a tap on Pause', await st()); await pic('trap-paused');
  const r = await at('#btn-resume'); log('TRAP resume', r); if (r && r.w) await tap('#btn-resume'); log('TRAP after Resume', await st()); await tap('[data-action=swap]'); log('TRAP after Swap again', await st()); await pic('trap');
});
clearTimeout(deadline); await browser.close(); await server.close(); process.exit(0);
