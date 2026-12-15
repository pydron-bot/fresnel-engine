/**
 * 6.7.2 phone check (headless Playwright, iPhone 13 emulation, WebGL on SwiftShader): the chase camera orbits on a
 * touch drag (on foot over the right half / aim pad, in a car over the bare screen beside the pedals), the move stick
 * and the pedals still work, FIRE shoots where the camera looks, the tilt view keeps its twin-stick aim and fire,
 * BUSTED in a car ends on foot at the police steps and WASTED at the hospital's, the menu scrolls on a swipe, and
 * the original's screen-edge overlays show (the siren edge per star and while searching, the hurt vignette).
 *
 *   npx vite --port 4312 --strictPort   (from the repo root)
 *   node scripts/phone672.mjs [--port=4312] [--shots=dir]
 */
import { chromium, devices } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const port = Number(args.port ?? 4312);
const shots = args.shots;
const base = `http://localhost:${port}/curbside-city/index.html?tier=phone&backend=webgl`;
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(view) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}&view=${view}`);
  await page.waitForSelector('#cs-loader.done', { timeout: 300000, state: 'attached' });
  await page.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(page);
  return { page, cdp, ctx };
}

/** One finger: down at (x0, y0), `steps` moves 16 ms apart to (x1, y1), then hold `holdMs` and lift. */
async function drag(cdp, page, x0, y0, x1, y1, steps = 10, holdMs = 0) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, id: 1 }] });
    await page.waitForTimeout(16);
  }
  if (holdMs) await page.waitForTimeout(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const tap = async (cdp, page, x, y) => drag(cdp, page, x, y, x, y, 1, 60);
const demo = (page, fn, arg) => page.evaluate(fn, arg);
/** For a screenshot: hold the edge overlays' animations at their brightest (red siren phase, a hit's first frame). */
const freezeEdges = (page) =>
  page.evaluate(() => {
    for (const a of document.getAnimations()) {
      const t = a.effect?.target;
      if (!t?.classList) continue;
      const dur = Number(a.effect.getComputedTiming().duration) || 0;
      if (t.classList.contains('w-edge')) a.currentTime = 0.3 * dur;
      else if (t.id === 'hurt') a.currentTime = t.classList.contains('critical') && a.effect.getComputedTiming().iterations === Infinity ? 0.5 * dur : 0;
      else continue;
      a.pause();
    }
  });
const unfreezeEdges = (page) => page.evaluate(() => { for (const a of document.getAnimations()) if (a.playState === 'paused') a.play(); });
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- chase view
{
  const { page, cdp, ctx } = await open('chase');
  const vw = page.viewportSize();
  // In a car: a drag on the bare screen above the pedals orbits; the gas pedal still drives.
  const carYaw0 = await demo(page, () => window.curbsideDemo.camRig.yaw);
  const hit = await demo(page, ({ x, y }) => document.elementFromPoint(x, y)?.className, { x: vw.width * 0.75, y: vw.height * 0.45 });
  await drag(cdp, page, vw.width * 0.75, vw.height * 0.45, vw.width * 0.75 - 140, vw.height * 0.45, 12);
  await page.waitForTimeout(300);
  const carYaw1 = await demo(page, () => window.curbsideDemo.camRig.yaw);
  check('car: drag on the bare screen orbits the chase camera', Math.abs(angle(carYaw1 - carYaw0)) > 0.3, `on "${hit}", yaw ${carYaw0.toFixed(2)} → ${carYaw1.toFixed(2)}`);
  const gas = await page.evaluate(() => {
    const r = document.querySelector('.pedal-gas').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const c0 = await demo(page, () => window.curbsideDemo.carPosition);
  await drag(cdp, page, gas.x, gas.y, gas.x, gas.y, 1, 1500);
  const c1 = await demo(page, () => window.curbsideDemo.carPosition);
  check('car: the gas pedal still drives', Math.hypot(c1.x - c0.x, c1.z - c0.z) > 0.5, `moved ${Math.hypot(c1.x - c0.x, c1.z - c0.z).toFixed(1)} m`);
  if (shots) await page.screenshot({ path: `${shots}/chase-car-orbit.png` });

  // On foot: a drag on the right half orbits (no aiming); the move stick walks.
  await demo(page, () => window.curbsideDemo.toggleOnFoot());
  await page.waitForTimeout(400);
  const y0 = await demo(page, () => window.curbsideDemo.camRig.yaw);
  await drag(cdp, page, vw.width * 0.75, vw.height * 0.6, vw.width * 0.75 + 140, vw.height * 0.6, 12);
  await page.waitForTimeout(300);
  const y1 = await demo(page, () => window.curbsideDemo.camRig.yaw);
  check('foot: a right-side drag orbits the third-person camera', Math.abs(angle(y1 - y0)) > 0.3, `yaw ${y0.toFixed(2)} → ${y1.toFixed(2)}`);
  if (shots) await page.screenshot({ path: `${shots}/chase-foot-orbit.png` });
  const p0 = await demo(page, () => ({ x: window.curbsideDemo.player.position.x, z: window.curbsideDemo.player.position.z }));
  await drag(cdp, page, vw.width * 0.22, vw.height * 0.75, vw.width * 0.22, vw.height * 0.75 - 70, 6, 1500);
  const p1 = await demo(page, () => ({ x: window.curbsideDemo.player.position.x, z: window.curbsideDemo.player.position.z }));
  check('foot: the move stick still walks', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.5, `moved ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(1)} m`);

  // FIRE shoots where the camera looks (the body turns to the camera's aim; a round is spent).
  await demo(page, () => {
    const d = window.curbsideDemo;
    d.weapons.selectId('pistol');
    d.weapons.addAmmo('pistol', 50);
    d.setLook(1.0, 0.24);
  });
  await page.waitForTimeout(300);
  const ammo0 = await demo(page, () => window.curbsideDemo.weapons.getAmmo('pistol'));
  const fire = await page.evaluate(() => {
    const r = document.querySelector('.btn-fire').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await tap(cdp, page, fire.x, fire.y);
  await page.waitForTimeout(400);
  const after = await demo(page, () => ({ ammo: window.curbsideDemo.weapons.getAmmo('pistol'), yaw: window.curbsideDemo.player.yaw, cam: window.curbsideDemo.camRig.yaw }));
  const want = Math.atan2(-Math.sin(after.cam), -Math.cos(after.cam));
  check('foot: FIRE shoots toward the camera aim', after.ammo < ammo0 && Math.abs(angle(after.yaw - want)) < 0.1, `ammo ${ammo0} → ${after.ammo}, body ${after.yaw.toFixed(2)} vs aim ${want.toFixed(2)}`);
  // The aim pad doesn't fire in the chase view: a long drag past half-way only looks.
  const ammo1 = after.ammo;
  await drag(cdp, page, vw.width * 0.7, vw.height * 0.75, vw.width * 0.7 + 90, vw.height * 0.75, 8, 600);
  const ammo2 = await demo(page, () => window.curbsideDemo.weapons.getAmmo('pistol'));
  check('foot: the aim pad looks instead of firing in chase', ammo2 === ammo1, `ammo ${ammo1} → ${ammo2}`);

  // BUSTED in a car: pulled out, held, then on foot at the police steps; the car stays put.
  await demo(page, () => window.curbsideDemo.toggleOnFoot());
  const bust = await demo(page, async () => {
    const d = window.curbsideDemo;
    d.loop.stop();
    const carAt = d.carPosition;
    d.startArrest();
    d.fastForward(0.2);
    const pulled = d.onFoot && d.life.inCustody;
    d.fastForward(1.5);
    const kneeling = d.player.poseClip;
    d.fastForward(2.0);
    const ended = d.ended;
    d.respawnRun('BUSTED');
    d.fastForward(0.5);
    const p = d.player.position;
    const st = d.life.spawns.policeSteps;
    const r = { pulled, kneeling, ended, onFoot: d.onFoot, dist: Math.hypot(p.x - st.x, p.z - st.z), carMoved: Math.hypot(d.carPosition.x - carAt.x, d.carPosition.z - carAt.z), carToPlayer: Math.hypot(d.carPosition.x - p.x, d.carPosition.z - p.z) };
    d.loop.start();
    return r;
  });
  check('busted in a car: pulled out, kneels cuffed, end screen after the hold', bust.pulled && bust.kneeling === 'Arrested' && bust.ended, JSON.stringify(bust));
  check('busted: respawns on foot at the police steps, not in the car', bust.onFoot && bust.dist < 3 && bust.carToPlayer > 5, `${bust.dist.toFixed(2)} m from the steps, car ${bust.carToPlayer.toFixed(0)} m away`);
  if (shots) await page.screenshot({ path: `${shots}/busted-respawn.png` });

  // WASTED in a car: on foot at the hospital steps.
  const wasted = await demo(page, async () => {
    const d = window.curbsideDemo;
    d.loop.stop();
    d.teleport(d.spawn.x, d.spawn.z);
    if (d.onFoot) d.toggleOnFoot();
    const inCar = !d.onFoot;
    d.playerHealth.hurt(10000);
    const ended = d.ended;
    d.respawnRun('WASTED');
    d.fastForward(0.5);
    const p = d.player.position;
    const st = d.life.spawns.hospitalSteps;
    d.loop.start();
    return { inCar, ended, onFoot: d.onFoot, dist: Math.hypot(p.x - st.x, p.z - st.z) };
  });
  check('wasted: respawns on foot at the hospital steps', wasted.ended && wasted.onFoot && wasted.dist < 3, JSON.stringify(wasted));

  // The menu scrolls on a swipe (Story & Modes → Settings).
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Story & Modes')).click());
  await page.waitForTimeout(300);
  await page.evaluate(() => [...document.querySelectorAll('.pm-tab')].find((b) => /setting/i.test(b.textContent)).click());
  await page.waitForTimeout(300);
  const box = await page.evaluate(() => {
    const r = document.querySelector('.pm-box').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height * 0.75, h: r.height };
  });
  const s0 = await page.evaluate(() => document.querySelector('.pm-box').scrollTop);
  await drag(cdp, page, box.x, box.y, box.x, box.y - box.h * 0.5, 12);
  await page.waitForTimeout(400);
  const s1 = await page.evaluate(() => document.querySelector('.pm-box').scrollTop);
  check('menu: a swipe scrolls the Settings panel', s1 > s0, `scrollTop ${s0} → ${s1}`);
  await ctx.close();
}

// ---------------------------------------------------------------- screen-edge overlays (siren edge, hurt vignette)
{
  const { page, ctx } = await open('chase');
  const edgeOf = () => page.evaluate(() => {
    const e = document.querySelector('.w-edge');
    return { level: e.dataset.level, searching: e.classList.contains('searching'), opacity: getComputedStyle(e).opacity, z: getComputedStyle(e).zIndex, pe: getComputedStyle(e).pointerEvents };
  });
  for (const stars of [1, 3, 5]) {
    await demo(page, (n) => window.curbsideDemo.setHeat(n), stars);
    await page.waitForTimeout(900);
    const e = await edgeOf();
    check(`siren edge at ${stars}★`, e.level === String(stars) && e.pe === 'none', JSON.stringify(e));
    if (shots) {
      await freezeEdges(page);
      await page.screenshot({ path: `${shots}/edge-${stars}star.png` });
      await unfreezeEdges(page);
    }
  }
  // Searching: out of their sight (no grace left, far off at the map's edge, the police held back) for 1.5 s.
  const st = await demo(page, () => {
    const d = window.curbsideDemo;
    d.loop.stop();
    d.setHeat(2);
    d.teleport(d.mapEdge.x, d.mapEdge.z);
    let state = '';
    for (let i = 0; i < 40 && state !== 'searching'; i++) {
      d.wantedDirector.graceTimer = 0;
      d.fastForward(0.1);
      state = d.wantedDirector.state;
    }
    d.loop.start();
    return state;
  });
  await page.waitForTimeout(500);
  const es = await edgeOf();
  check('siren edge half strength while searching', st === 'searching' && es.searching && es.level !== '0', `state ${st}, ${JSON.stringify(es)}`);
  if (shots) {
    await freezeEdges(page);
    await page.screenshot({ path: `${shots}/edge-searching.png` });
    await unfreezeEdges(page);
  }
  await demo(page, () => window.curbsideDemo.setHeat(0));
  // A hit flashes the vignette; low health pulses it.
  await demo(page, () => {
    const d = window.curbsideDemo;
    if (!d.onFoot) d.toggleOnFoot();
    d.playerHealth.hurt(28);
  });
  const hit = await page.evaluate(() => {
    const h = document.getElementById('hurt');
    return { opacity: Number(getComputedStyle(h).opacity), hurt: h.style.getPropertyValue('--hurt') };
  });
  check('hurt vignette flashes on a hit', hit.opacity > 0.1 && hit.hurt === '1.00', JSON.stringify(hit));
  if (shots) {
    await freezeEdges(page);
    await page.screenshot({ path: `${shots}/hurt-hit.png` });
    await unfreezeEdges(page);
  }
  await demo(page, () => window.curbsideDemo.playerHealth.hurt(window.curbsideDemo.playerHealth.health - 15));
  await page.waitForTimeout(1500);
  const crit = await page.evaluate(() => document.getElementById('hurt').classList.contains('critical'));
  check('hurt vignette pulses at critical health', crit, `critical ${crit}`);
  if (shots) {
    await freezeEdges(page);
    await page.screenshot({ path: `${shots}/hurt-critical.png` });
    await unfreezeEdges(page);
  }
  await ctx.close();
}

// ---------------------------------------------------------------- tilt view (twin-stick unchanged)
{
  const { page, cdp, ctx } = await open('tilt');
  const vw = page.viewportSize();
  await demo(page, () => {
    const d = window.curbsideDemo;
    d.toggleOnFoot();
    d.weapons.selectId('pistol');
    d.weapons.addAmmo('pistol', 50);
  });
  await page.waitForTimeout(400);
  const cam0 = await demo(page, () => window.curbsideDemo.camRig.yaw);
  const ammo0 = await demo(page, () => window.curbsideDemo.weapons.getAmmo('pistol'));
  // Push the aim stick right, past half-way (twin-stick fire), and hold.
  await drag(cdp, page, vw.width * 0.7, vw.height * 0.75, vw.width * 0.7 + 90, vw.height * 0.75, 8, 800);
  const r = await demo(page, () => ({ ammo: window.curbsideDemo.weapons.getAmmo('pistol'), yaw: window.curbsideDemo.player.yaw, cam: window.curbsideDemo.camRig.yaw }));
  // Top-down: screen right is world +x, so the body faces yaw ≈ +π/2.
  check('tilt: the twin-stick aims and fires (no orbit)', r.ammo < ammo0 && Math.abs(angle(r.yaw - Math.PI / 2)) < 0.3 && r.cam === cam0, JSON.stringify({ ammo0, ...r, cam0 }));
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} FAILED` : `all ${results.length} phone checks passed`);
process.exit(failed.length ? 1 : 0);
