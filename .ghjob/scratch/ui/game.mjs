// The real game: node game.mjs <backend> <dir> <map> [size] [device]
import { open } from './lib.mjs';
import { mkdirSync } from 'node:fs';
const [backend = 'webgl', dir = 'g1', map = 'city', size = 'phone', device = 'touch'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const { page, errors, t, done } = await open(`map=${map}`, { size, touch: device === 'touch', backend });
const log = (...a) => console.log(((Date.now() - t) / 1000).toFixed(1), ...a);
const shot = async (name) => { await page.screenshot({ path: `${dir}/${backend}-${map}-${size}-${name}.png`, timeout: 60000 }).catch((e) => log('shot failed', name, e.message.slice(0, 90))); };
const frames = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); }, n);
const stats = async (name) => {
  const s = await page.evaluate(() => { const f = window.__fresnel; const s = f.stats(); return { backend: s.backend, draws: s.draws, tris: s.triangles, seq: f.pipeline?.perf?.compileSequence }; });
  log(name, JSON.stringify(s)); return s;
};
const step = async (name, fn, arg) => { try { const r = await page.evaluate(fn, arg); await frames(3); await stats(name); await shot(name); return r; } catch (e) { log('FAIL', name, e.message.slice(0, 260)); } };
try {
  await page.waitForTimeout(2500); await shot('loading');
  await page.waitForFunction(() => document.body.dataset.scene === 'title' && document.querySelector('#cs-loader.done'));
  await frames(4); await page.waitForTimeout(1500);
  const first = await stats('title'); await shot('title');
  let most = [0, 0];
  for (let i = 0; i < 5; i++) {
    const s = await step('title-cut' + i, () => { const c = window.curbsideDemo.titleCamera; if (c) c.t = 13; });
    if (s) most = [Math.max(most[0], s.draws), Math.max(most[1], s.tris)];
  }
  await page.evaluate(async () => { for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame); });
  await step('worldmap', () => curbsideDemo.frontDoor.openWorldMap());
  await page.keyboard.press('Escape'); await frames(2);
  await step('settings', () => curbsideDemo.frontDoor.openSettings()); await page.keyboard.press('Escape'); await frames(2);
  log('scene', await page.evaluate(() => document.body.dataset.scene));
  await page.evaluate(() => document.querySelector('.title-play').click()); await page.waitForTimeout(800);
  await step('opening', () => {});
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (b.offsetParent && /skip/i.test(b.textContent)) b.click(); });
  await page.waitForTimeout(2500);
  await step('play', () => {});
  const before = await page.evaluate(() => window.__fresnel.pipeline?.perf?.compileSequence);
  await step('play-heat', () => { curbsideDemo.setHeat(3); });
  await page.keyboard.down('w'); await page.waitForTimeout(2500); await page.keyboard.up('w');
  await step('play-driving', () => {});
  await step('town', () => curbsideDemo.worldMap.toggle()); await page.evaluate(() => curbsideDemo.worldMap.toggle()); await frames(2);
  await step('pause', () => curbsideDemo.frontDoor.openPause());
  await step('hub', () => { curbsideDemo.parityModal.open('modes'); });
  await page.evaluate(() => curbsideDemo.parityModal.close());
  log('compiled in play:', await page.evaluate((s) => (window.__fresnel.pipeline?.perf?.compileEventsSince?.(s) ?? []).map((e) => `${e.kind}:${e.label}`), before));
} catch (e) { log('FAIL', e.message.slice(0, 400)); await shot('fail'); }
log('page errors', errors.length, errors.slice(0, 5));
await done();
