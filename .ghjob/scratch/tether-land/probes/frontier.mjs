import { open, opt } from './lib.mjs';
const touch = process.argv.includes('--touch');
const t = await open(opt('dist', 'dist-tether'), touch ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } } : { viewport: { width: 1280, height: 720 } });
const { page } = t;
await page.goto(`${t.url}index.html?seed=1&tier=phone&backend=webgl`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
console.log('map at start', await page.evaluate(() => window.__tether.match.world.map.id));
await page.evaluate(() => { window.clicks = []; for (const e of ['mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) document.addEventListener(e, (v) => window.clicks.push(`${e}:${v.target.closest?.('.lat-node')?.dataset.map ?? v.target.className?.baseVal ?? v.target.id ?? v.target.tagName}`), true); });
const read = () => page.evaluate(() => { const c = window.clicks.splice(0); return { events: c, map: window.__tether.match.world.map.id, open: !document.querySelector('.tac-war-graph').closest('.hidden') && window.__tether.match.world.map.id, screen: document.body.dataset.screen }; });
await page.locator('#frontier-open').scrollIntoViewIfNeeded().catch(() => {});
await page.evaluate(() => document.getElementById('frontier-open').click());
await page.waitForTimeout(1000);
const target = async (map) => page.evaluate((m) => { const b = document.querySelector(`.lat-node[data-map="${m}"] circle`).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, map);
let maps = await page.evaluate(() => [...document.querySelectorAll('.lat-node')].map((n) => n.dataset.map));
console.log('opened from the main menu: panel shown', await page.evaluate(() => document.body.dataset.screen + ' ' + !document.querySelector('.tac-war').classList.contains('hidden')), 'sectors drawn', maps.length, 'html', JSON.stringify(await page.evaluate(() => document.querySelector('.tac-war-graph').innerHTML)));
if (opt('shot')) await page.screenshot({ path: opt('shot') });
await page.evaluate(() => { document.querySelector('.tac-close').click(); document.getElementById('deploy').click(); });
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 30);
await page.evaluate(() => document.getElementById('frontier-open').click());
await page.waitForTimeout(800);
maps = await page.evaluate(() => [...document.querySelectorAll('.lat-node')].map((n) => n.dataset.map));
console.log('opened in a match: sectors', maps.join(','));
await read();
const cdp = await t.ctx.newCDPSession(page);
for (const [n, map] of maps.filter((m) => m !== 'terminal').slice(0, 4).entries()) {
  const at = await target(map);
  const frames = await page.evaluate(() => { window.f0 = window.__tether.renderer.pipeline.renderer.info.frame; return window.f0; });
  if (touch) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] });
    await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.waitForTimeout(120);
    await page.mouse.up();
  }
  await page.waitForTimeout(1500);
  const f1 = await page.evaluate(() => window.__tether.renderer.pipeline.renderer.info.frame);
  console.log(`press ${n} on ${map}`, JSON.stringify(at), 'frames meanwhile', f1 - frames, JSON.stringify(await read()), 'top element', await page.evaluate(({ x, y }) => document.elementsFromPoint(x, y).slice(0, 3).map((e) => e.tagName + '.' + (e.className?.baseVal ?? e.className)).join(' > '), at));
  await page.evaluate(() => { if (document.querySelector('.tac-war-graph').closest('.hidden')) document.getElementById('frontier-open').click(); });
  await page.waitForTimeout(500);
  await read();
}
// Control: a click with no frame in between, sent by script.
const c = await page.evaluate((m) => { document.querySelector(`.lat-node[data-map="${m}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })); return m; }, maps[2]);
await page.waitForTimeout(1500);
console.log('scripted click on', c, JSON.stringify(await read()));
await t.end();
