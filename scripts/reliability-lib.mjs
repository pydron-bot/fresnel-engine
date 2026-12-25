// Shared by reliability-tether.mjs and reliability-curbside.mjs: a phone-sized page on a software GPU, real two-finger
// touch, and the things a phone does to a page (turns it, hides it, takes its GPU away).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';
/** Notch and home bar, CSS px, upright and turned. */
const INSETS = { portrait: { top: 47, bottom: 34, left: 0, right: 0 }, landscape: { top: 0, bottom: 21, left: 47, right: 47 } };

export const option = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

/**
 * Serve `dist`, open a phone page, run each named check in turn, close everything. `checks` is
 * `{ name: async (phone) => {} }`; `--only=a,b` runs some, `--backend=webgpu|webgl`, `--ios` says it is an
 * iPhone (the games' iOS paths, still in Chromium), `--shots=dir` keeps pictures
 * (default `CHECK_RESULTS`, which CI uploads after a failure).
 */
export async function runChecks({ dist, size, open, checks }) {
  const backend = option('backend', 'webgl');
  const only = option('only', '').split(',').filter(Boolean);
  for (const name of only) assert(checks[name], `no check named ${name}: ${Object.keys(checks).join(', ')}`);
  const shots = option('shots', process.env.CHECK_RESULTS ?? '');
  if (shots) mkdirSync(shots, { recursive: true });
  const server = await preview({ configFile: false, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } });
  const browser = await launchGpuBrowser('vulkan').catch(async (e) => {
    await server.close();
    throw e;
  });
  const failed = [];
  try {
    const page = await browser.newPage({ viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 1, serviceWorkers: 'block', userAgent: process.argv.includes('--ios') ? IPHONE : ANDROID });
    page.setDefaultTimeout(170_000);
    const phone = await makePhone(page, backend, server.resolvedUrls.local[0], shots);
    const t0 = Date.now();
    await open(phone);
    console.log(`${backend}: open after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const [name, check] of Object.entries(checks)) {
      if (only.length && !only.includes(name)) continue;
      const t = Date.now();
      try {
        await check(phone);
        console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
      } catch (e) {
        failed.push(name);
        console.log(`FAIL ${name}: ${e.message}`);
        await phone.shot('fail-' + name).catch(() => {});
      }
    }
    if (phone.errors.length) {
      failed.push('page errors');
      console.log('FAIL page errors:\n  ' + [...new Set(phone.errors)].join('\n  '));
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (failed.length) {
    console.log(`${backend}: failed ${failed.join(', ')}`);
    process.exitCode = 1;
  } else console.log(`${backend}: all passed`);
}

async function makePhone(page, backend, base, shots) {
  const errors = [];
  /** Text of errors a check causes on purpose (a lost GPU says so). */
  const expected = [];
  const note = (text) => {
    if (!expected.some((re) => re.test(text))) errors.push(text.slice(0, 260));
  };
  page.on('pageerror', (e) => note(e.message));
  page.on('console', (m) => m.type() === 'error' && note(m.text()));
  await page.addInitScript(() => {
    // Ahead of the page's own listeners: while set, no release gets through, as after a system gesture.
    let deaf = false;
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel']) {
      window.addEventListener(type, (e) => deaf && e.stopImmediatePropagation(), { capture: true });
    }
    // The page's own visibility, settable, and every audio context it makes.
    let state = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    // A hidden page gets no frames.
    const raf = window.requestAnimationFrame.bind(window);
    const waiting = [];
    window.requestAnimationFrame = (fn) => raf((t) => (state === 'hidden' ? waiting.push(fn) : fn(t)));
    const contexts = [];
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(...a) {
        super(...a);
        contexts.push(this);
      }
    };
    window.__phone = {
      contexts,
      loseReleases: (on) => (deaf = on),
      setVisible(on) {
        state = on ? 'visible' : 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
        if (on) for (const fn of waiting.splice(0)) window.requestAnimationFrame(fn);
      },
    };
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const centre = async (selector) => {
    const b = await page.locator(selector).boundingBox();
    assert(b, `${selector} is not on the screen`);
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  };
  const phone = {
    page,
    backend,
    base,
    errors,
    expected,
    centre,
    async shot(name) {
      if (shots) await page.screenshot({ path: join(shots, `${name}-${backend}.png`) });
    },
    /** `during` runs with a finger held at `at`; it gets `tap(selector)`, a second finger's tap. */
    async holding(at, during) {
      const first = { ...at, id: 1 };
      await touch('touchStart', first);
      await page.waitForTimeout(150);
      try {
        await during(async (selector) => {
          const second = { ...(await centre(selector)), id: 2 };
          // Not awaited in between: the browser stamps an event as it arrives, and a call only returns once the page has
          // handled it, a slow frame later. A finger doesn't wait for the page. A listed point is the one lifted.
          const down = touch('touchStart', first, second);
          await new Promise((r) => setTimeout(r, 60));
          await Promise.all([down, touch('touchEnd', second)]);
        });
      } finally {
        await touch('touchEnd');
        await page.waitForTimeout(100);
      }
    },
    /** Turn the phone, with its notch and home bar. */
    async turn(width, height) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: width > height ? INSETS.landscape : INSETS.portrait });
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
    },
    /** Names of the visible `selector` controls that reach under the notch or the home bar. */
    outside(selector) {
      const inset = page.viewportSize().width > page.viewportSize().height ? INSETS.landscape : INSETS.portrait;
      return page.evaluate(([selector, i]) => [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < i.left - 1 || r.top < i.top - 1 || r.right > innerWidth - i.right + 1 || r.bottom > innerHeight - i.bottom + 1);
      }).map((el) => {
        const r = el.getBoundingClientRect();
        return `${el.id || el.dataset.action || el.className} (${[r.left, r.top, r.right, r.bottom].map(Math.round).join(' ')})`;
      }), [selector, inset]);
    },
    visible: (on) => page.evaluate((on) => window.__phone.setVisible(on), on),
    audio: () => page.evaluate(() => window.__phone.contexts.filter((c) => c.state !== 'closed').map((c) => ({ state: c.state, time: c.currentTime }))),
    /**
     * How much there is to see on the canvas as the browser shows it, HUD hidden: the most any one colour channel
     * spreads between samples, 0–255.
     */
    async contrast(canvas) {
      const png = await page.screenshot({ style: `body * { visibility: hidden !important } ${canvas} { visibility: visible !important }` });
      return page.evaluate(async (data) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
        const c = new OffscreenCanvas(48, 48).getContext('2d');
        c.drawImage(img, 0, 0, 48, 48);
        const d = c.getImageData(0, 0, 48, 48).data;
        // Each channel by itself, or one flat blue would count as a picture.
        const spread = [0, 1, 2].map((k) => {
          let lo = 255, hi = 0;
          for (let i = k; i < d.length; i += 4) (lo = Math.min(lo, d[i])), (hi = Math.max(hi, d[i]));
          return hi - lo;
        });
        return Math.max(...spread);
      }, png.toString('base64'));
    },
  };
  return phone;
}

/** In the page: take the GPU away from three's `renderer`, as a phone short of memory does. */
export function loseGpu(renderer) {
  const device = renderer.backend.device;
  if (device) device.destroy();
  else renderer.domElement.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
}

export { assert };
