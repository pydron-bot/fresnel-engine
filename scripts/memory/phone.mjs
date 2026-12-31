import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

// Same mobile viewport as the reported landscape crossing. Chromium's deviceMemory
// would otherwise let both towns load at once on this machine.
export async function phoneContext(browser) {
  const context = await browser.newContext({
    viewport: { width: 852, height: 393 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
    serviceWorkers: 'block',
  });
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined });
  });
  return context;
}

// Closing a map cancels timers and frame callbacks inside the document.
export async function until(label, read, ready, interval = 150, timeout = 300000) {
  const end = performance.now() + timeout;
  for (;;) {
    const state = await read();
    if (ready(state)) return state;
    if (performance.now() > end) throw Error('Timed out waiting for ' + label + ' ' + JSON.stringify(state));
    await sleep(interval);
  }
}
export function state(page) {
  return page.evaluate(() => {
    const d = window.curbsideDemo,
      p = window.curbsidePage;
    return {
      map: p?.map,
      path: new URL(location.href).searchParams.get('map'),
      switching: p?.switching,
      next: p?.next?.map,
      running: d?.loop?.isRunning,
      tier: d?.pipeline?.tier,
      backend: d?.pipeline?.backendName,
      title: d?.frontDoor?.inTitle,
      phase: d?.crossing?.phase,
      memory: navigator.deviceMemory,
    };
  });
}
export function settled(s, map) {
  return s.map === map && !s.switching && s.running;
}
export function check(s, title = false) {
  assert.equal(s.memory, undefined);
  assert.equal(s.tier, 'phone');
  assert.equal(s.backend, 'WebGPU');
  assert.equal(s.title, title, JSON.stringify(s));
  assert.ok(!s.next, 'Phone prepared a second town');
}
export async function start(page, base, map) {
  await page.goto(base + 'curbside-city/index.html?map=' + map + '&play=1&backend=webgpu', {
    waitUntil: 'domcontentloaded',
  });
  const s = await until(
    'playing in ' + map,
    () => state(page),
    (s) => settled(s, map) && s.phase === 'roam',
  );
  check(s);
}
export async function leave(page, to) {
  await page.evaluate((to) => {
    const d = window.curbsideDemo;
    if (d.onFoot) throw Error('Expected a car');
    const { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to);
    const distance = -60;
    const k = ds.findIndex((v) => v > distance);
    if (k < 1) throw Error('Missing crossing to ' + to);
    const len = ds[k] - ds[k - 1],
      x = (xs[k - 1] - xs[k]) / len,
      z = (zs[k - 1] - zs[k]) / len;
    d.teleport(
      xs[k] + x * (ds[k] - distance) - 3.2 * z,
      zs[k] + z * (ds[k] - distance) + 3.2 * x,
      Math.atan2(x, z),
    );
    d.playerPhys.vx = x * 19;
    d.playerPhys.vz = z * 19;
  }, to);
  await page.keyboard.down('KeyW');
}
