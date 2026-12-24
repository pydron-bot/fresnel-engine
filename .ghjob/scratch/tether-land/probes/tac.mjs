import { open, opt } from './lib.mjs';
const touch = process.argv.includes('--touch'), O = opt('out');
const t = await open(opt('dist', 'dist-tether'), touch ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } } : { viewport: { width: 960, height: 540 } });
const { page } = t, shot = (n) => O && page.screenshot({ path: `${O}/tac-${touch ? 'touch' : 'mouse'}-${n}.png` });
await page.goto(`${t.url}index.html?seed=1&tier=phone&backend=webgl`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
await shot('menu0');
const box = await page.evaluate(() => { const e = document.getElementById('frontier-open'), b = e.getBoundingClientRect(); return { shown: e.checkVisibility(), x: b.x, y: b.y, w: b.width, h: b.height }; });
console.log('menu button', JSON.stringify(box));
if (box.shown) { await (touch ? page.locator('#frontier-open').tap() : page.locator('#frontier-open').click()); await page.waitForTimeout(3000); }
const st = () => page.evaluate(() => ({ screen: document.body.dataset.screen, overlay: !document.querySelector('.tac-overlay').classList.contains('hidden'), war: !document.querySelector('.tac-war').classList.contains('hidden'), nodes: document.querySelectorAll('.lat-node').length, map: window.__tether.match.world.map.id, tick: window.__tether.match.world.tick, locked: !!document.pointerLockElement }));
console.log('3 s after pressing it', JSON.stringify(await st())); await shot('menu-open');
await page.evaluate(() => document.querySelector('.tac-close').click());
await (touch ? page.locator('#deploy').tap() : page.locator('#deploy').click());
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 20);
const opener = async () => { if (touch) await page.locator('.minimap, .mm, canvas[class*=mini]').first().tap({ timeout: 5000 }).catch((e) => console.log('no minimap tap', e.message.split('\n')[0])); else await page.keyboard.press('KeyM'); await page.waitForTimeout(700); };
await opener();
console.log('in match, map opened', JSON.stringify(await st()));
await page.evaluate(() => { window.ev = []; for (const e of ['mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) document.addEventListener(e, (v) => window.ev.push(e + ':' + (v.target.closest?.('.lat-node')?.dataset.map ?? (v.target.className?.baseVal ?? v.target.className) ?? v.target.tagName)), true); });
const press = async (at, ms = 90) => { if (touch) { const c = (window_cdp ??= await t.ctx.newCDPSession(page)); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] }); await page.waitForTimeout(ms); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); } };
let window_cdp = null;
const mid = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
await press(await mid('[data-tab="frontier"]')); await page.waitForTimeout(600);
console.log('frontier tab pressed', JSON.stringify(await st()), JSON.stringify(await page.evaluate(() => window.ev.splice(0)))); await shot('match-frontier');
for (const map of ['railhead', 'yard', 'basin']) {
  for (const ms of [90, 250]) {
    const s0 = await st(); if (!s0.overlay || !s0.war || !s0.nodes) { console.log('lattice not up', JSON.stringify(s0)); break; }
    await press(await mid(`.lat-node[data-map="${map}"] circle`), ms); await page.waitForTimeout(1200);
    const s = await st();
    console.log(`press ${map} for ${ms} ms: ticks passed ${s.tick - s0.tick}`, JSON.stringify(await page.evaluate(() => window.ev.splice(0))), JSON.stringify(s));
    if (s.map !== s0.map) { console.log('it worked'); break; }
  }
}
await t.end();
