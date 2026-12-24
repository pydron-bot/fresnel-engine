import { open, opt } from './lib.mjs';
const touch = process.argv.includes('--touch');
const t = await open(opt('dist', 'dist-tether'), touch ? { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } } : { viewport: { width: 960, height: 540 } });
const { page } = t;
await page.goto(`${t.url}index.html?seed=1&tier=phone&backend=webgl&map=yard`);
await page.waitForFunction(() => window.__tether && !window.__tether.renderer.busy);
const st = () => page.evaluate(() => ({ screen: document.body.dataset.screen, overlay: !document.querySelector('.tac-overlay').classList.contains('hidden'), war: !document.querySelector('.tac-war').classList.contains('hidden'), spawn: window.__tether.match.world.players[window.__tether.match.human]?.spawnTarget, map: window.__tether.match.world.map.id }));
const hit = async (sel) => page.evaluate((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, h = document.elementFromPoint(x, y); return { x, y, hits: h === e || e.contains(h), top: h && (h.id || h.className || h.tagName), pe: getComputedStyle(e).pointerEvents }; }, sel);
const press = async (sel) => { const h = await hit(sel); if (touch) await page.touchscreen.tap(h.x, h.y); else await page.mouse.click(h.x, h.y); await page.waitForTimeout(700); return `${sel} ${JSON.stringify(h)} -> ${JSON.stringify(await st())}`; };
console.log('MENU opener', await press('#frontier-open'));
for (const s of ['.tac-close', '[data-tab="frontier"]', '.tac-reset']) console.log('MENU', await press(s));
await page.evaluate(() => { document.querySelector('.tac-close').click(); document.getElementById('deploy').click(); });
await page.waitForFunction(() => !window.__tether.renderer.busy && window.__tether.match.world.tick > 20);
if (touch) console.log('MATCH opener', await press('.minimap canvas')); else { await page.keyboard.press('KeyM'); await page.waitForTimeout(700); console.log('MATCH M', JSON.stringify(await st())); }
for (const s of ['.tac-close', '[data-tab="frontier"]', '.tac-spawns button:nth-child(2)', '.tac-canvas-wrap canvas']) console.log('MATCH', await press(s));
if (!touch) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); console.log('MATCH Escape', JSON.stringify(await st())); }
await t.end();
