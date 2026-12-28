/**
 * Curbside's screens at every size, without starting the game: the title, the maps, the menus, the cards and the
 * driving display, from the game's own markup and classes (scripts/curbside-screens/page.ts).
 *
 *   node scripts/curbside-screens.mjs                        check them all
 *   node scripts/curbside-screens.mjs --shots out            and save a picture of each
 *   node scripts/curbside-screens.mjs --only title,pause --sizes phone,desk
 *   node scripts/curbside-screens.mjs --query text=larger    with a setting on (text, markers, subtitles, hand, map)
 *
 * On a touch screen every control has to be at least 44 px each way and clear of the others, and at every size nothing
 * may hang off the side or lie on top of another part of the display. A run of them all also checks where the town map
 * opens and that a menu keeps the focus.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback = '') => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : (process.argv[i + 1] ?? '');
};
const list = (name) => arg(name).split(',').filter(Boolean);

/** Name: width, height, device, safe area at the sides, at the bottom, and whether it is open from an iPhone's Home Screen. */
const SIZES = {
  narrow: [320, 568, 'touch', 0, 0],
  portrait: [390, 844, 'touch', 0, 34],
  phone: [852, 393, 'touch', 59, 21],
  small: [640, 360, 'touch', 0, 0],
  home: [852, 393, 'touch', 59, 21, true],
  // The sizes at which the way back to Studio lay on the menu: for its own screens (`drive-`).
  'drive-se': [667, 331, 'touch', 0, 0],
  'drive-mid': [740, 360, 'touch', 0, 0],
  'drive-wide': [844, 390, 'touch', 0, 0],
  'drive-desk': [1280, 720, 'keyboard', 0, 0],
  tablet: [1024, 768, 'touch', 0, 20],
  desk: [1920, 1080, 'keyboard', 0, 0],
  ultra: [3840, 1600, 'keyboard', 0, 0],
};
const shots = arg('shots');
const only = list('only');
const sizes = Object.entries(SIZES).filter(([name]) => !list('sizes').length || list('sizes').includes(name));
if (shots) mkdirSync(shots, { recursive: true });

/** In the page: what is wrong with what is showing. */
function faults(touch) {
  const out = [];
  const shown = (el) => el.getClientRects().length > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = (el) => (el.id ? '#' + el.id : '.' + [...el.classList].join('.')) + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '"';
  const rect = (el) => el.getBoundingClientRect();
  /** The part of it its scrolling parents let through. */
  const seen = (el) => {
    let { left, top, right, bottom } = rect(el);
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowY === 'visible' && o.overflowX === 'visible') continue;
      const r = rect(p);
      left = Math.max(left, r.left); top = Math.max(top, r.top); right = Math.min(right, r.right); bottom = Math.min(bottom, r.bottom);
    }
    return { left, top, right, bottom };
  };
  const hit = (a, b, by = 1) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
  const top = [...document.querySelectorAll('.ui-overlay, .title-screen, #parity-modal.open, #world-map, #town-map, dialog[open]')].filter(shown).at(-1);
  const controls = [...document.querySelectorAll('button, a[href], [role=button], input, .nav-item')].filter((el) => shown(el) && !el.closest('#engine-bar, #hud') && (!top || top.contains(el) || el.id === 'edit-town'));
  const boxes = controls.map((el) => ({ el, r: rect(el), s: seen(el) })).filter(({ s }) => s.right - s.left > 2 && s.bottom - s.top > 2);
  if (touch)
    for (const { el, r } of boxes)
      if (el.tagName !== 'INPUT' && (r.width < 43.5 || r.height < 43.5)) out.push(`small ${Math.round(r.width)}x${Math.round(r.height)} ${name(el)}`);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1))
      if (!a.el.contains(b.el) && !b.el.contains(a.el) && hit(a.s, b.s)) out.push(`overlap ${name(a.el)} and ${name(b.el)}`);
    if (a.s.right > innerWidth + 1 || a.s.left < -1) out.push(`off the side ${name(a.el)}`);
  });
  if (document.body.dataset.scene === 'play') {
    // iOS gives no touches along the very top of the glass there.
    if (touch && document.documentElement.hasAttribute('data-home-screen') && innerWidth > innerHeight)
      for (const { el, r } of boxes) if (r.top < 19.5) out.push(`starts at y = ${Math.round(r.top)}, where touches are lost: ${name(el)}`);
    const parts = [...document.querySelectorAll('#hud-stage .hs > *, .touch-layer .tbtn, .touch-layer .pedal')].filter((el) => shown(el) && rect(el).width > 1);
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) if (!a.contains(b) && !b.contains(a) && hit(rect(a), rect(b))) out.push(`overlap ${name(a)} and ${name(b)}`);
      const r = rect(a);
      if (r.right > innerWidth + 1 || r.left < -1 || r.top < -1 || r.bottom > innerHeight + 1) out.push(`off the screen ${name(a)}`);
    });
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('the page is wider than the screen');
  return [...new Set(out)];
}

const server = await createServer({
  configFile: false, root, logLevel: 'error', cacheDir: arg('cache') || undefined,
  optimizeDeps: { entries: ['scripts/curbside-screens/index.html'] },
  define: { 'import.meta.env.VITE_APP_VERSION': '"9.0.0"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/scripts/curbside-screens/index.html?${arg('query')}`;
const browser = await chromium.launch();
let checked = 0;
let bad = 0;
try {
  for (const device of ['touch', 'keyboard']) {
    const group = sizes.filter(([, s]) => s[2] === device);
    if (!group.length) continue;
    const context = await browser.newContext({ viewport: { width: 852, height: 393 }, hasTouch: device === 'touch', isMobile: device === 'touch', serviceWorkers: 'block', reducedMotion: 'no-preference' });
    const first = await context.newPage();
    const url = `${base}&device=${device}`;
    first.on('pageerror', (e) => console.error('page error:', e.message));
    await first.goto(url);
    await first.waitForSelector('html[data-ready]', { state: 'attached', timeout: 60000 });
    const names = (await first.evaluate(() => window.screens.names)).filter((n) => !only.length || only.includes(n));
    if (!only.length) {
      for (const f of await first.evaluate(() => window.screens.behaviour())) {
        bad++;
        console.error(`${device}: ${f}`);
      }
    }
    const queue = [...names];
    const work = async (page) => {
      for (let screen = queue.shift(); screen; screen = queue.shift()) {
        // Start at the first size, not turned the way the last screen ended.
        await page.setViewportSize({ width: group[0][1][0], height: group[0][1][1] });
        await page.goto(url);
        await page.waitForSelector('html[data-ready]', { state: 'attached' });
        await page.evaluate((n) => window.screens.show(n), screen);
        for (const [size, [width, height, , side, foot, home]] of group) {
          if (screen === 'rotate' && size !== 'portrait') continue;
          // The narrowest there is, for Settings: the game itself is played on its side.
          if (size === 'narrow' && screen !== 'settings') continue;
          if (size.startsWith('drive-') && !screen.startsWith('drive-')) continue;
          await page.setViewportSize({ width, height });
          await page.evaluate(([side, foot, home]) => {
            document.documentElement.toggleAttribute('data-home-screen', !!home);
            for (const [k, v] of [['l', side], ['r', side], ['b', foot]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px');
          }, [side, foot, home]);
          await page.evaluate(async () => {
            await document.fonts.ready;
            // (The countdown's numbers and the street's name fade away as they end.)
            for (const a of document.getAnimations()) {
              if (a.effect?.getComputedTiming().endTime === Infinity) continue;
              if (a.effect?.target?.closest('#countdown, .ui-area-card')) {
                a.pause();
                a.currentTime = 300;
              } else a.finish();
            }
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          });
          if (shots) await page.screenshot({ path: `${shots}/${screen}-${size}.png` });
          checked++;
          for (const f of await page.evaluate(faults, device === 'touch')) {
            bad++;
            console.error(`${screen} ${size}: ${f}`);
          }
        }
      }
    };
    const second = await context.newPage();
    second.on('pageerror', (e) => console.error('page error:', e.message));
    await Promise.all([work(first), work(second)]);
    await context.close();
  }
  console.log(`${checked} screens checked, ${bad} faults`);
  if (bad) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
