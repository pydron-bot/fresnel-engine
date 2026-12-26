/**
 * Curbside's buttons under real thumbs (Chromium's own touch input): presses that roll, last long, land a little
 * beside, are taken away by the phone, or come while the other thumb steers and the frames are slow. A person would call
 * each of them a press, so each must press its button, once. On the page of scripts/curbside-screens.
 *
 *   node scripts/curbside-press.mjs                          check it all
 *   node scripts/curbside-press.mjs --only hud,menus         `hud`: the driving display's buttons, `menus`: the rest,
 *                                                            `runtime`: those of a HUD made in Studio (`mountHud`)
 *   node scripts/curbside-press.mjs --sizes owner,small      some of the sizes
 *   node scripts/curbside-press.mjs --shots out              and pictures of the buttons with their felt areas
 *   node scripts/curbside-press.mjs --count                  only count what is lost
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf('--' + name); return i < 0 ? '' : process.argv[i + 1]; };
const only = arg('only').split(',').filter(Boolean), shots = arg('shots'), counting = process.argv.includes('--count');
if (shots) mkdirSync(shots, { recursive: true });

/** Name: width, height, safe area at the sides, at the bottom, and whether it is open from an iPhone's Home Screen. */
const SIZES = {
  owner: [852, 393, 59, 21],
  small: [667, 375, 0, 0],
  bar: [844, 337, 47, 21],
  tiny: [568, 320, 0, 0],
  tablet: [1180, 820, 0, 20],
  // From the Home Screen of a large iPhone, and with the status bar's height taken off the page.
  home: [956, 440, 62, 20, true],
  homeowner: [852, 393, 59, 21, true],
  hometiny: [568, 320, 0, 0, true],
  short: [852, 334, 59, 21, true],
};
const sizes = Object.entries(SIZES).filter(([n]) => !arg('sizes') || arg('sizes').split(',').includes(n));

const server = await createServer({
  configFile: false, root, logLevel: 'error',
  optimizeDeps: { entries: ['scripts/curbside-screens/index.html'] },
  define: { 'import.meta.env.VITE_APP_VERSION': '"9.0.0"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
await server.listen();
const browser = await chromium.launch();
/** What went wrong, and how often. */
const lost = new Map();
const wrong = (what) => lost.set(what, (lost.get(what) ?? 0) + 1);
let tried = 0;
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  page.on('pageerror', (e) => {
    console.error('page error:', e.message);
    process.exitCode = 1;
  });
  // A frame that takes `slow` ms, as when the game builds something.
  await page.addInitScript(() => {
    // Releases that never get to the page, as after one of the phone's own gestures.
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel']) window.addEventListener(type, (e) => { if (window.block) e.stopImmediatePropagation(); }, { capture: true });
    window.slow = 0;
    const frame = () => {
      if (window.slow) for (const end = performance.now() + window.slow; performance.now() < end;);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/curbside-screens/index.html?device=touch`);
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 90_000 });
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /** One finger's press, perhaps beside one that stays: down at x, y, `to` px further after `ms`, and up. */
  const press = async (x, y, { dx = 0, dy = 0, ms = 0, cancel = false, slow = 0, other = null } = {}) => {
    const rest = other ? [{ id: 9, ...other }] : [];
    const at = (k) => ({ id: 1, x: Math.round(x + dx * k), y: Math.round(y + dy * k) });
    if (slow) await page.evaluate((v) => { window.slow = v; }, slow);
    const sent = [send('touchStart', [...rest, at(0)])];
    if (!slow) await sent[0];
    if (dx || dy) for (const k of [1 / 3, 2 / 3, 1]) sent.push(send('touchMove', [...rest, at(k)]));
    if (ms) { await Promise.all(sent); await wait(ms); }
    sent.push(cancel ? send('touchCancel', []) : send('touchEnd', [at(1)]));
    await Promise.all(sent);
    if (slow) await page.evaluate(() => { window.slow = 0; });
    tried++;
  };

  // ---------------------------------------------------------------- the driving display's own buttons
  const hud = async ([name, [width, height, side, foot, home]], hand, mode) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(([side, foot, hand, mode, home]) => {
      for (const [k, v] of [['l', side], ['r', side], ['b', foot]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px'); document.documentElement.toggleAttribute('data-home-screen', !!home);
      const s = window.screens;
      s.show(mode === 'foot' ? 'hud-foot' : 'hud-car');
      document.body.dataset.foot = mode === 'foot' ? '1' : '0';
      s.pad.setLeftHanded(hand === 'left');
      s.freshInsets();
      window.dispatchEvent(new Event('resize'));
    }, [side, foot, hand, mode, home]);
    // The display fades in.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === 1).map((a) => a.finish())));
    await frames();
    const where = `${name}, ${hand}-handed, ${mode}`;
    const buttons = await page.evaluate(() => [...document.querySelectorAll('#topbar button')].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => {
      const b = el.getBoundingClientRect();
      return { name: el.id || el.className.split(' ')[0], l: b.left, t: b.top, r: b.right, b: b.bottom, x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }));
    const far = (b, x, y) => Math.hypot(Math.max(b.l - x, 0, x - b.r), Math.max(b.t - y, 0, y - b.b));
    /** What `run` pressed. */
    const taps = async (run) => {
      await page.evaluate(() => { window.screens.taps.length = 0; });
      await run();
      return page.evaluate(() => window.screens.taps.map((t) => t.split(' ')[0]).join('+'));
    };
    const expect = async (what, want, x, y, how) => {
      const got = await taps(() => press(x, y, how));
      if (got !== want) wrong(`${what}: ${got ? `pressed ${got}` : 'nothing'}${want ? `, not ${want}` : ''}`), notes.push(`${what} at ${Math.round(x)},${Math.round(y)} pressed ${got || 'nothing'}, not ${want || 'nothing'} (${where})`);
    };
    const left = hand === 'right';
    const inner = left ? 1 : -1;
    /** The other thumb: on the stick, or in a car on GAS too. */
    const thumbs = [null, { x: Math.round(left ? width * 0.25 : width * 0.75), y: height - 90 }];
    if (mode === 'car') thumbs.push(await page.evaluate(() => { const b = document.querySelector('.pedal-gas').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height * 0.6) }; }));
    for (const [n, other] of thumbs.entries()) {
      const beside = ['', ' beside the steering thumb', ' beside a thumb on GAS'][n];
      if (other) await send('touchStart', [{ id: 9, ...other }]);
      for (const b of buttons) {
        const on = (what, how, want = b.name, x = b.x, y = b.y) => expect(what + beside, want, x, y, { ...how, other });
        await on('quick');
        await on('in a slow frame', { slow: 300 });
        for (const [dx, dy] of [[16, 0], [-16, 0], [0, 16], [14, 14]]) await on('rolls 16 to 20 px', { dx, dy, ms: 60 });
        for (const [dx, dy] of [[30, 0], [-30, 0], [0, 30], [21, 21]]) await on('rolls 30 px', { dx, dy, ms: 60 });
        // A little beside it: the nearest button, where nothing else wants the finger.
        for (const by of [5, 10]) for (let a = 0; a < 8; a++) {
          const ax = Math.sign(Math.round(Math.cos(a * Math.PI / 4))), ay = Math.sign(Math.round(Math.sin(a * Math.PI / 4)));
          const x = b.x + ax * (22 + by), y = b.y + ay * (22 + by);
          if (x < 1 || y < 1 || x > width - 2 || y > height - 2) continue;
          const order = buttons.map((o) => ({ o, d: far(o, Math.round(x), Math.round(y)) })).sort((p, q) => p.d - q.d);
          if (order[1] && order[1].d - order[0].d < 2) continue;
          const o = order[0].o;
          await on(`${by} px beside`, {}, o.name, x, y);
          // And from there on to the button.
          const l = Math.hypot(o.x - x, o.y - y);
          for (const by of [22, 30]) await on('beside, then rolls onto it', { dx: ((o.x - x) / l) * by, dy: ((o.y - y) / l) * by, ms: 60 }, o.name, x, y);
        }
        if (n === 0) {
          await on('taken away by the phone', { ms: 80, cancel: true });
          await on('dragged well away', { dx: inner * 60, dy: 70, ms: 60 }, '');
          await on('a swipe the phone takes', { dy: 40, ms: 80, cancel: true }, '');
          // From the glass above it, for the phone's own panels: taken before it has gone far.
          for (const y of [1, 3]) if (b.t > y + 2 && b.t < 30) await on('a finger from the top edge that the phone takes', { dy: 5, ms: 70, cancel: true }, '', b.x, y);
        }
        if (n < 2 && (name === 'owner' || name === 'tiny')) await on('held 1.7 s', { ms: 1700 });
        // A thumb that steers from there: pushed out and kept there.
        if (n === 0 && name === 'owner') await on('steers from the button', { dx: inner * 20, dy: 38, ms: 900 }, '');
      }
      if (other) await send('touchEnd', [{ id: 9, ...other }]);
    }
    // From beside the lowest button, a thumb that pushes has the stick, as it would a little further down.
    const low = buttons.reduce((a, b) => (b.b >= a.b ? b : a));
    const from = { x: Math.round(low.x), y: Math.round(low.b + 9) };
    if (await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest('.tbtn, .pedal-pad'), [from.x, from.y])) {
      const got = await taps(async () => {
        await send('touchStart', [{ id: 1, ...from }]);
        for (const d of [12, 26, 45, 60]) await send('touchMove', [{ id: 1, x: from.x, y: from.y + d }]);
        const out = await page.evaluate(() => window.screens.out.moveY);
        if (!(out < -0.5)) wrong('a push that starts beside a button does not steer'), notes.push(`from ${from.x},${from.y}: moveY ${out} (${where})`);
        await send('touchEnd', [{ id: 1, x: from.x, y: from.y + 60 }]);
      });
      if (got) wrong(`a push that starts beside a button pressed ${got}`);
      if (await page.evaluate(() => !!window.screens.out.moveY)) wrong('the stick stays held after such a push');
      // A gentle one, or a thumb that only rests there: the stick's as well, up over the button too.
      if (['owner', 'tiny', 'home'].includes(name)) for (const dy of [0, 12, 18, -14]) {
        let out = 0;
        const got = await taps(async () => {
          await send('touchStart', [{ id: 1, ...from }]);
          if (dy) for (const k of [1 / 2, 1]) await send('touchMove', [{ id: 1, x: from.x, y: Math.round(from.y + dy * k) }]);
          await wait(1500);
          out = await page.evaluate(() => window.screens.out.moveY);
          await send('touchEnd', [{ id: 1, x: from.x, y: from.y + dy }]);
        });
        tried++;
        if (got) wrong(`a gentle push of 1.5 s beside a button pressed ${got}`), notes.push(`${dy} px from ${from.x},${from.y} (${where})`);
        if (dy && !(out * dy < 0)) wrong('a gentle push beside a button does not steer'), notes.push(`${dy} px from ${from.x},${from.y}: moveY ${out} (${where})`);
      }
    }
    // A thumb on the stick that comes by.
    const got = await taps(async () => {
      const s = thumbs[1];
      await send('touchStart', [{ id: 1, ...s }]);
      for (const b of buttons) await send('touchMove', [{ id: 1, x: Math.round(b.x), y: Math.round(b.y) }]);
      await send('touchEnd', [{ id: 1, x: Math.round(buttons[0].x), y: Math.round(buttons[0].y) }]);
    });
    if (got) wrong(`the steering thumb going across pressed ${got}`);
    // Gone from the display under the finger; and a release the phone keeps to itself.
    for (const b of buttons) {
      const at = [{ id: 1, x: Math.round(b.x), y: Math.round(b.y) }];
      const show = (v) => page.evaluate(([v, name]) => { [...document.querySelectorAll('#topbar button')].find((el) => (el.id || el.className.split(' ')[0]) === name).style.visibility = v; }, [v, b.name]);
      const got = await taps(async () => {
        await send('touchStart', at);
        await show('hidden');
        await send('touchEnd', at);
        await show('');
      });
      if (got) wrong(`a button gone under the finger: pressed ${got}`);
      await send('touchStart', at);
      await page.evaluate(() => { window.block = true; });
      await send('touchEnd', at);
      await page.evaluate(() => { window.block = false; });
      const aside = [{ id: 1, x: Math.round(width / 2), y: Math.round(height * 0.6) }];
      const later = await taps(async () => { await send('touchStart', aside); await send('touchEnd', aside); await wait(260); });
      tried += 2;
      if (later) wrong(`a release that never came: pressed ${later} at the next touch`);
      if (await page.evaluate(() => !!document.querySelector('#topbar .tap-pressed'))) wrong('a button whose release never came stays lit');
    }
    if (shots && ['owner', 'small', 'homeowner', 'hometiny'].includes(name)) await picture(`hud-${name}-${hand}-${mode}`);
  };
  const notes = [];
  /** The buttons as they are, and again with what each takes painted over it. */
  const picture = async (file) => {
    await page.screenshot({ path: `${shots}/${file}.png` });
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.id = 'felt';
      c.width = innerWidth;
      c.height = innerHeight;
      c.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;opacity:.55';
      const g = c.getContext('2d'), all = [...document.querySelectorAll('#topbar button')], ink = ['#ffc629', '#4db4ff', '#35d186', '#ff9a3d'];
      // Where two areas overlap, the nearer button.
      const far = (el, x, y) => { const b = el.getBoundingClientRect(); return b.width ? Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) : Infinity; };
      const of = (x, y) => document.elementFromPoint(x, y)?.closest('#topbar button') && all.reduce((a, b) => (far(b, x, y) < far(a, x, y) ? b : a));
      for (let y = 0; y < innerHeight; y += 2) for (let x = 0; x < innerWidth; x += 2) {
        const n = all.indexOf(of(x, y));
        if (n >= 0) { g.fillStyle = ink[n]; g.fillRect(x, y, 2, 2); }
      }
      document.body.append(c);
    });
    await page.screenshot({ path: `${shots}/${file}-felt.png` });
    await page.evaluate(() => document.getElementById('felt').remove());
  };

  // ---------------------------------------------------------------- menus, sheets and maps
  const MENUS = ['pause', 'settings', 'town', 'world', 'shop', 'title', 'versions', 'results'];
  const menu = async ([name, [width, height, side, foot, home]], screen) => {
    await page.setViewportSize({ width, height });
    const open = async () => {
      await page.evaluate(([screen, side, foot, home]) => {
        for (const [k, v] of [['l', side], ['r', side], ['b', foot]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px'); document.documentElement.toggleAttribute('data-home-screen', !!home);
        document.querySelectorAll('.ui-overlay').forEach((o) => { o.hidden = true; });
        window.screens.show(screen);
        document.querySelectorAll('.ui-overlay *').forEach((o) => { o.scrollTop = 0; });
      }, [screen, side, foot]);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === 1).map((a) => a.finish())));
      await frames();
    };
    await open();
    const count = await page.evaluate(() => {
      window.buttons = () => {
        const tops = [...document.querySelectorAll('.ui-overlay:not([hidden])')];
        return tops.flatMap((t) => [...t.querySelectorAll('button')]).filter((el) => {
          if (el.disabled || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
          const b = el.getBoundingClientRect();
          const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return b.top >= 0 && b.bottom <= innerHeight && !!at && el.contains(at);
        });
      };
      return window.buttons().length;
    });
    for (let i = 0; i < count; i++) {
      const box = async () => page.evaluate((i) => {
        const el = window.buttons()[i];
        if (!el) return null;
        const b = el.getBoundingClientRect();
        window.target = el;
        window.screens.activated.length = 0;
        // What scrolls under it takes a push up or down.
        let scrolls = false;
        for (let c = el.parentElement; c; c = c.parentElement) scrolls ||= /auto|scroll/.test(getComputedStyle(c).overflowY) && c.scrollHeight > c.clientHeight + 2;
        window.choice = el.classList.contains('ui-choice-btn') ? el.getAttribute('aria-pressed') : null;
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, name: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30), choice: window.choice, scrolls };
      }, i);
      for (const [what, how, want, fits] of [
        ['quick', {}, 1],
        ['in a slow frame', { slow: 300 }, 1],
        ['beside a finger that stays', { stay: true }, 1],
        ['rolls 18 px along', { dx: 18, ms: 60 }, 1],
        ['rolls 28 px along', { dx: -28, ms: 60 }, 1],
        ['rolls 11 px down', { dy: 11, ms: 60 }, 1],
        ['rolls 20 px down', { dy: 20, ms: 60 }, 1, true],
        ['rolls 26 px up', { dy: -26, ms: 60 }, 1, true],
        ...(i % 4 === 1 ? [['held 1.7 s', { ms: 1700 }, 1]] : []),
        ['dragged well away', { dx: 40, dy: 130, ms: 60 }, 0],
      ]) {
        await open();
        const b = await box();
        if (!b || b.choice === 'true') break;
        if (fits && b.scrolls) continue;
        const { stay, ...rest } = how;
        // In the margin of the screen, where there is nothing.
        const other = stay ? { x: width - 3, y: height - 3 } : null;
        if (other) await send('touchStart', [{ id: 9, ...other }]);
        await press(b.x, b.y, { ...rest, other });
        if (other) await send('touchEnd', [{ id: 9, ...other }]);
        await wait(20);
        const got = await page.evaluate(() => (window.choice === null ? window.screens.activated.length : Number(window.target.getAttribute('aria-pressed') !== window.choice)));
        if (got !== want) wrong(`${screen}, ${what}: ${got} instead of ${want}`), notes.push(`${screen}: “${b.name}” ${what} pressed ${got} times (${name})`);
      }
    }
    return count;
  };

  if (!only.length || only.includes('hud')) {
    for (const s of sizes) for (const hand of ['right', 'left']) for (const mode of ['foot', 'car']) await hud(s, hand, mode);
    console.log(`hud: ${tried} presses in ${sizes.length} sizes`);
  }
  if (!only.length || only.includes('runtime')) {
    // A HUD made in Studio, on a bare page over a layer that is touched too.
    await page.setViewportSize({ width: 852, height: 393 });
    const spots = await page.evaluate(async () => {
      const { mountHud } = await import('/src/ui/hudRuntime.ts');
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#234';
      document.body.append(host);
      window.hudPressed = 0;
      const button = { id: 'go', type: 'button', page: 'hud', box: { horizontal: 'center', vertical: 'center', x: 0, y: 0, width: 120, height: 48 }, text: { en: 'A caption far too long for the button it is on, which must not run out of it' }, animation: 'none', color: '#ffc629', action: 'emit' };
      window.hudMount = mountHud(host, { version: 1, widgets: [button] }, { gamepad: false, onAction: () => { window.hudPressed++; } });
      const el = host.querySelector('button'), b = el.getBoundingClientRect(), c = el.firstElementChild.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom, clipped: c.top >= b.top - 1 && c.bottom <= b.bottom + 1 && c.left >= b.left - 1 && c.right <= b.right + 1 };
    });
    if (!spots.clipped) wrong('a HudRuntime caption runs out of its button');
    const x = (spots.l + spots.r) / 2, y = (spots.t + spots.b) / 2;
    for (const [px, py] of [[x, y], ...[3, 6, 10].flatMap((d) => [[x, spots.b + d], [x, spots.t - d], [spots.l - d, y], [spots.r + d, y]])]) for (const other of [null, { x: 40, y: 340 }]) {
      await page.evaluate(() => { window.hudPressed = 0; });
      if (other) await send('touchStart', [{ id: 9, ...other }]);
      await press(px, py, { other });
      if (other) await send('touchEnd', [{ id: 9, ...other }]);
      const n = await page.evaluate(() => window.hudPressed);
      if (n !== 1) wrong(`a HudRuntime button: ${n} instead of 1`), notes.push(`HudRuntime at ${Math.round(px - x)},${Math.round(py - y)} from its middle`);
    }
    await page.evaluate(() => window.hudMount.dispose());
    await page.evaluate(() => [...document.body.children].at(-1).remove());
    console.log('runtime: a button made with mountHud');
  }
  if (shots) for (const [name, [width, height, side, foot, home]] of sizes) {
    // The rows of Settings that copy the performance report and save the session.
    await page.setViewportSize({ width, height });
    await page.evaluate(([side, foot, home]) => {
      for (const [k, v] of [['l', side], ['r', side], ['b', foot]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px'); document.documentElement.toggleAttribute('data-home-screen', !!home);
      window.screens.show('settings');
    }, [side, foot, home]);
    const row = page.locator('[data-setting="report"] button');
    await row.scrollIntoViewIfNeeded();
    await row.tap();
    await wait(100);
    await page.screenshot({ path: resolve(shots, `settings-report-${name}.png`) });
  }
  if (!only.length || only.includes('menus')) {
    const before = tried;
    let buttons = 0;
    for (const s of sizes.filter(([n]) => ['owner', 'small'].includes(n))) for (const screen of MENUS) buttons += await menu(s, screen);
    assert(buttons > 40, `only ${buttons} buttons found`);
    console.log(`menus: ${tried - before} presses on ${buttons} buttons`);
  }
  for (const [what, n] of [...lost].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(5)}  ${what}`);
  for (const n of notes.slice(0, 60)) console.log('       ' + n);
  if (!counting) assert.equal([...lost.values()].reduce((a, b) => a + b, 0), 0, `presses lost or wrong, of ${tried}`);
} finally {
  await browser.close();
  await server.close();
}
