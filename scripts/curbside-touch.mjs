/**
 * Curbside's on-screen controls under real fingers (Chromium's own touch input), on the page of
 * scripts/curbside-screens: the game's markup, HUD and controller without the game behind them.
 *
 *   node scripts/curbside-touch.mjs                 check it all
 *   node scripts/curbside-touch.mjs --shots out     and keep pictures of the sticks beside the buttons
 *
 *  - layout: a stick that comes up anywhere on its half, and is pushed any way from there, is never drawn under the
 *    radar, the round buttons or the action buttons, at each size, for both hands, on foot and in a vehicle. The way
 *    it answers doesn't depend on where it is drawn.
 *  - buttons: a finger that goes down on one presses it while the other thumb steers; one dragged across it doesn't.
 *  - lost: hundreds of random touches of up to four fingers, with releases kept from the page, buttons that vanish,
 *    changes of mode and hand, and pauses. Once every finger is up nothing is held, and the sticks answer.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--shots');
const shots = at < 0 ? '' : process.argv[at + 1];
if (shots) mkdirSync(shots, { recursive: true });

/** Name: width, height, safe area at the sides, at the bottom. */
const SIZES = {
  owner: [852, 393, 59, 21],
  small: [667, 375, 0, 0],
  bar: [844, 337, 47, 21],
  tiny: [568, 320, 0, 0],
  tablet: [1180, 820, 0, 20],
};

const server = await createServer({
  configFile: false, root, logLevel: 'error',
  optimizeDeps: { entries: ['scripts/curbside-screens/index.html'] },
  define: { 'import.meta.env.VITE_APP_VERSION': '"9.0.0"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  page.on('pageerror', (e) => {
    console.error('page error:', e.message);
    process.exitCode = 1;
  });
  // Ahead of everything the page listens with: the releases of `lost` fingers never get through, as after a system gesture.
  await page.addInitScript(() => {
    const lost = (window.lostPointers = new Set());
    window.nextLost = 0;
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel']) {
      window.addEventListener(type, (e) => {
        if (type.startsWith('touch') ? window.nextLost > 0 : window.nextLost > 0 || lost.has(e.pointerId)) {
          if (e.pointerId !== undefined) lost.add(e.pointerId);
          e.stopImmediatePropagation();
        }
      }, { capture: true });
    }
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/curbside-screens/index.html?device=touch`);
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 90_000 });
  const cdp = await page.context().newCDPSession(page);

  // --- Fingers: Chromium takes the whole list each time.
  const down = new Map();
  let ids = 0;
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const all = () => [...down].map(([id, p]) => ({ id, ...p }));
  const press = async (x, y) => {
    let id = 1;
    while (down.has(id)) id++;
    down.set(id, { x: Math.round(x), y: Math.round(y) });
    ids++;
    await send('touchStart', all());
    return id;
  };
  const move = async (id, x, y) => {
    down.set(id, { x: Math.round(x), y: Math.round(y) });
    await send('touchMove', all());
  };
  const lift = async (id) => {
    const p = down.get(id);
    down.delete(id);
    await send('touchEnd', [{ id, ...p }]);
  };
  const held = () => page.evaluate(() => {
    const { out, pad } = window.screens;
    const on = Object.keys(out.held).filter((k) => out.held[k]);
    for (const k of ['steer', 'throttle', 'moveX', 'moveY', 'aimX', 'aimY']) if (out[k]) on.push(k);
    if (out.aimFire) on.push('aimFire');
    for (const el of pad.layer.querySelectorAll('.pressed, .stick-base.active, .aim-base.active')) on.push(el.className);
    return on;
  });
  const size = async ([width, height, side, foot], hand, mode) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(([side, foot, hand, mode]) => {
      for (const [k, v] of [['l', side], ['r', side], ['b', foot]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px');
      const s = window.screens;
      s.show(mode === 'foot' ? 'hud-foot' : 'hud-car');
      s.pad.setLeftHanded(hand === 'left');
      s.pad.setWeapon('smg', true, false);
      s.pad.setDetonate(true);
      s.pad.updateCar('smg', 1, true);
      window.dispatchEvent(new Event('resize'));
    }, [side, foot, hand, mode]);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.evaluate(() => window.screens.pad.controller.mode), mode);
  };

  /** What the active sticks lie under, in the page. */
  const under = () => page.evaluate(() => {
    const out = [];
    const avoid = [...document.querySelectorAll('#radar-wrap, #topbar button, #weapon-hud, .touch-layer .tbtn, .touch-layer .pedal')].filter((el) => el.checkVisibility({ visibilityProperty: true }));
    for (const base of document.querySelectorAll('.stick-base.active, .aim-base.active')) {
      const b = base.getBoundingClientRect(), r = b.width / 2, x = b.left + r, y = b.top + r;
      for (const el of avoid) {
        const o = el.getBoundingClientRect();
        const dx = Math.max(o.left - x, 0, x - o.right), dy = Math.max(o.top - y, 0, y - o.bottom);
        if (Math.hypot(dx, dy) < r - 1) out.push(`${base.className.split(' ')[0]} under ${el.id || el.className}`);
      }
    }
    return out;
  });

  let tried = 0;
  for (const [name, s] of Object.entries(SIZES)) {
    for (const hand of ['right', 'left']) {
      for (const mode of ['foot', 'car']) {
        await size(s, hand, mode);
        const [w, h, side] = s;
        const faults = new Set();
        for (let i = 0; i < 28; i++) {
          // A lattice over the whole screen; buttons in the way keep their own finger.
          const x = side + 8 + ((i * 0.618) % 1) * (w - 2 * side - 16), y = 12 + ((i + 0.5) / 28) * (h - 60);
          const dead = await page.evaluate(([x, y, left]) => {
            const el = document.elementFromPoint(x, y);
            return (x < innerWidth / 2) === left && !el.closest('button, .tbtn, .stick-zone') ? el.id || el.className || el.tagName : '';
          }, [Math.round(x), Math.round(y), hand === 'right']);
          if (dead) faults.add(`${dead} keeps the thumb from the stick at ${Math.round(x)},${Math.round(y)}`);
          const id = await press(x, y);
          for (const f of await under()) faults.add(`${f}, down at ${Math.round(x)},${Math.round(y)}`);
          for (const a of [i, i + 2.3]) {
            const tx = Math.min(w - 4, Math.max(4, x + Math.cos(a) * 130)), ty = Math.min(h - 4, Math.max(4, y + Math.sin(a) * 130));
            await move(id, (x + tx) / 2, (y + ty) / 2);
            await move(id, tx, ty);
            for (const f of await under()) faults.add(`${f}, from ${Math.round(x)},${Math.round(y)} to ${Math.round(tx)},${Math.round(ty)}`);
          }
          await lift(id);
          tried++;
        }
        assert.deepEqual([...faults], [], `${name}, ${hand}-handed, ${mode}`);
        assert.deepEqual(await held(), []);
      }
    }
  }
  console.log(`layout: ${tried} sticks in ${Object.keys(SIZES).length} sizes, none under a button`);

  // --- Beside the buttons, where the player's thumb was (852 x 393): drawn clear, and it answers from the thumb.
  await size(SIZES.owner, 'right', 'foot');
  if (shots) await page.screenshot({ path: `${shots}/rest.png` });
  const id = await press(173, 198);
  await move(id, 177, 143);
  const out = await page.evaluate(() => ({ x: window.screens.out.moveX, y: window.screens.out.moveY }));
  assert(out.y > 0.8 && Math.abs(out.x) < 0.2, JSON.stringify(out));
  if (shots) await page.screenshot({ path: `${shots}/thumb-by-the-buttons.png` });
  // Across the buttons and off again: still the stick's, and no button pressed.
  for (const [x, y] of [[230, 82], [185, 30], [300, 60], [185, 82]]) await move(id, x, y);
  await lift(id);
  assert.deepEqual(await page.evaluate(() => window.screens.taps), [], 'a drag across the buttons presses none');
  assert.deepEqual(await held(), []);
  // The other finger's taps are the buttons' own, and the stick keeps its direction.
  let thumb = await press(120, 300);
  await move(thumb, 120, 240);
  for (const b of await page.$$('#topbar button')) {
    const r = await b.boundingBox();
    await lift(await press(r.x + r.width / 2, r.y + r.height / 2));
  }
  assert.equal(new Set(await page.evaluate(() => window.screens.taps)).size, 4, 'every button answers beside a held stick');
  assert((await page.evaluate(() => window.screens.out.moveY)) > 0.8);
  // The page changes size under a thumb that rests (the browser's bars come or go): still clear, still held.
  await move(thumb, 173, 143);
  await size(SIZES.bar, 'right', 'foot');
  assert.deepEqual(await under(), [], 'clear of the buttons where they are now');
  assert((await held()).includes('moveY'), 'a resting thumb keeps the stick');
  await size(SIZES.owner, 'right', 'foot');
  // Down and up again, further than the base has followed the thumb down.
  await move(thumb, 120, 300);
  await move(thumb, 120, 180);
  await lift(thumb);
  // Out of a vehicle with the thumb held: the talk button comes up a moment after the controls have changed.
  const covered = new Set();
  for (const [name, s] of Object.entries(SIZES)) {
    for (const hand of ['right', 'left']) {
      await size(s, hand, 'car');
      const talk = await page.evaluate(() => {
        document.body.dataset.foot = '1';
        const b = document.getElementById('talk-btn').getBoundingClientRect();
        document.body.dataset.foot = '0';
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      });
      for (const [dx, dy] of [[0, 40], [60, 20], [60, 60], [-60, 60]]) {
        await size(s, hand, 'car');
        const own = await press(talk.x + (hand === 'left' ? -dx : dx), talk.y + dy);
        await page.evaluate(() => {
          window.screens.pad.setMode('foot', true);
          document.body.dataset.foot = '1';
        });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        for (const f of await under()) covered.add(`${f}: ${name}, ${hand}-handed, ${dx},${dy}`);
        await lift(own);
      }
    }
  }
  assert.deepEqual([...covered], [], 'out of a vehicle with the thumb held');
  await size(SIZES.owner, 'right', 'foot');
  thumb = await press(120, 300);
  await move(thumb, 120, 180);
  // On a button it is the button's: the stick is left alone, also when it slides off.
  const own = await press(185, 30);
  await move(own, 300, 200);
  assert((await page.evaluate(() => window.screens.out.moveY)) > 0.8);
  await lift(own);
  await lift(thumb);
  assert.deepEqual(await held(), []);
  // FIRE's icon changes with the weapon while a finger holds it: the touch is the button's, not the icon's, whose events
  // would leave the page with it.
  const fire = await (await page.$('.btn-fire')).boundingBox();
  const finger = await press(fire.x + fire.width / 2, fire.y + fire.height / 2);
  const on = await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    window.screens.pad.setWeapon('pistol', true, false);
    return [el.classList.contains('btn-fire'), el.isConnected, window.screens.out.held.fire];
  }, [fire.x + fire.width / 2, fire.y + fire.height / 2]);
  assert.deepEqual(on, [true, true, true], 'the finger is on FIRE itself');
  await lift(finger);
  assert.deepEqual(await held(), []);
  if (shots) {
    for (const [name, s, hand, mode, x, y, tx, ty] of [
      ['small-left-car', SIZES.small, 'left', 'car', 560, 170, 540, 90], ['tablet-foot', SIZES.tablet, 'right', 'foot', 150, 250, 160, 190], ['tiny-foot', SIZES.tiny, 'right', 'foot', 130, 170, 130, 110],
    ]) {
      await size(s, hand, mode);
      const f = await press(x, y);
      await move(f, tx, ty);
      await page.screenshot({ path: `${shots}/${name}.png` });
      await lift(f);
    }
  }
  console.log('buttons: ok');

  // --- Random touches
  let seed = 20260;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const any = (list) => list[Math.floor(random() * list.length)];
  let lost = 0;
  for (let round = 0; round < 12; round++) {
    await size(any(Object.values(SIZES)), any(['left', 'right']), any(['foot', 'car']));
    const { width: w, height: h } = page.viewportSize();
    for (let i = 0; i < 60; i++) {
      const what = random();
      if (what < 0.36 && down.size < 4) await press(2 + random() * (w - 4), 2 + random() * (h - 4));
      else if (what < 0.66 && down.size) {
        const [f, p] = any([...down]);
        await move(f, Math.min(w - 2, Math.max(2, p.x + (random() - 0.5) * 220)), Math.min(h - 2, Math.max(2, p.y + (random() - 0.5) * 220)));
      } else if (what < 0.88 && down.size) {
        const gone = random() < 0.4;
        if (gone) await page.evaluate(() => window.nextLost++, lost++);
        await lift(any([...down.keys()]));
        if (gone) await page.evaluate(() => (window.nextLost = 0));
      } else if (what < 0.9 && down.size) {
        down.clear();
        await send('touchCancel', []);
      } else {
        await page.evaluate((which) => {
          const { pad } = window.screens;
          if (which === 'mode') pad.setMode(pad.controller.mode === 'foot' ? 'car' : 'foot', true);
          else if (which === 'button') document.body.dataset.foot = document.body.dataset.foot === '0' ? '1' : '0';
          else if (which === 'icon') pad.setWeapon(['pistol', 'smg', 'grenade', null][Math.floor(performance.now()) % 4], true, false);
          else if (which === 'pause') {
            document.body.dataset.scene = document.body.dataset.scene === 'pause' ? 'play' : 'pause';
            pad.reset();
          } else pad.setLeftHanded(pad.layer.dataset.hand !== 'left');
        }, any(['mode', 'button', 'icon', 'pause', 'hand']));
      }
    }
    while (down.size) await lift([...down.keys()][0]);
    await page.evaluate(() => {
      document.body.dataset.scene = 'play';
      delete document.body.dataset.foot;
    });
    // One tap on a button of the game's own is enough to notice what was lost before it.
    const pause = await (await page.$('.hud-pause')).boundingBox();
    await lift(await press(pause.x + 22, pause.y + 22));
    assert.deepEqual(await held(), [], `round ${round}`);
    await size(SIZES.owner, 'right', 'foot');
    const again = await press(120, 300);
    await move(again, 120, 240);
    assert((await page.evaluate(() => window.screens.out.moveY)) > 0.8, `the stick answers after round ${round}`);
    await lift(again);
    assert.deepEqual(await held(), []);
  }
  console.log(`lost: ${ids} touches, ${lost} releases kept from the page, nothing held`);
} finally {
  await browser.close();
  await server.close();
}
