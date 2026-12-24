import { open, opt } from './lib.mjs';
for (const touch of [false]) {
const t = await open(opt('dist', 'dist-tether'), touch ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } } : { viewport: { width: 960, height: 540 } });
const { page } = t;
await page.goto(`${t.url}index.html?seed=1&tier=phone&backend=webgl&map=yard`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
await page.addStyleTag({ content: '.tac-overlay{pointer-events:auto}' });
await page.evaluate(() => document.getElementById('deploy').click());
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 20);
await page.evaluate(() => { window.__c = []; document.addEventListener('click', (e) => window.__c.push(e.target.tagName + '.' + (e.target.getAttribute('class') ?? '')), true); });
if (touch) await page.touchscreen.tap(52, 177); else await page.keyboard.press('KeyM');
await page.waitForTimeout(700);
const press = async (sel, n = 0) => { const b = await page.locator(sel).nth(n).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; if (touch) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); } await page.waitForTimeout(800); return page.evaluate(() => ({ overlay: !document.querySelector('.tac-overlay').classList.contains('hidden'), war: !document.querySelector('.tac-war').classList.contains('hidden'), map: window.__tether.match.world.map.id, clicks: window.__c.splice(0) })); };
console.log(touch ? 'touch' : 'mouse', 'tab', JSON.stringify(await press('[data-tab="frontier"]')));
await page.waitForSelector('.lat-node', { timeout: 60000 });
for (const [i, hold] of [[0, 120], [1, 120], [2, 200], [3, 60], [4, 0]]) {
  const r = await page.evaluate((i) => { const e = document.querySelectorAll('.lat-node')[i], b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: e.getAttribute('data-map') }; }, i);
  await page.evaluate(() => { window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; if (!window.__fr) { window.__fr = 1; requestAnimationFrame(f); } });
  await page.mouse.move(r.x, r.y); const f0 = await page.evaluate(() => window.__f); await page.mouse.down(); await page.waitForTimeout(hold); await page.mouse.up(); const f1 = await page.evaluate(() => window.__f); await page.waitForTimeout(1500);
  console.log('sector', r.id, 'held ms', hold, 'frames between', f1 - f0, JSON.stringify(await page.evaluate(() => ({ overlay: !document.querySelector('.tac-overlay').classList.contains('hidden'), map: window.__tether.match.world.map.id, clicks: window.__c.splice(0) }))));
  if (!(await page.evaluate(() => !document.querySelector('.tac-overlay').classList.contains('hidden')))) break;
}
await t.end();
}
