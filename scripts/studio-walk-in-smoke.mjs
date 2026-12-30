import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await launchGpuBrowser();
  const devices = process.argv.includes('--phone')
    ? [true]
    : process.argv.includes('--desktop')
      ? [false]
      : [false, true];
  for (const phone of devices) {
    const device = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1160, height: 710 },
      hasTouch: phone,
      isMobile: phone,
    });
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) {
        errors.push(m.text());
        console.error(m.text().slice(0, 230));
      }
    });
    await page.goto(
      server.resolvedUrls.local[0] + 'features/towns/index.html?seed=17&view=diner' + (phone ? '&webgl' : ''),
    );
    const tap = (place) => page.locator('[data-place="' + place + '"]')[phone ? 'tap' : 'click']();
    await page.locator('body[data-view=diner]').waitFor();
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    const cdp = await page.context().newCDPSession(page);
    async function hold(dir) {
      if (!phone) {
        const key = dir === 'up' ? 'w' : 's';
        await page.keyboard.down(key);
        return () => page.keyboard.up(key);
      }
      const box = await page.locator('[data-move=' + dir + ']').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    for (const [kind, name] of [
      ['diner', 'Dining room'],
      ['motel', 'Bedroom'],
    ]) {
      if (kind === 'motel') await tap(kind);
      await page.locator('body[data-view=' + kind + ']').waitFor();
      const shot = async (step) => {
        if (process.env.ROADMAP_SHOTS)
          await page.screenshot({
            path: join(process.env.ROADMAP_SHOTS, device + '-' + kind + '-' + step + '.png'),
          });
      };
      await shot('outside');
      const state = page.locator('#walk-state');
      assert.equal(await state.innerText(), 'Main Street');
      const release = await hold('up');
      await page.getByText(name, { exact: true }).waitFor();
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            let frames = 5;
            const draw = () => (--frames ? requestAnimationFrame(draw) : resolve(true));
            requestAnimationFrame(draw);
          }),
      );
      await release();
      await shot('inside');
      assert.equal(await state.innerText(), name);
      // Look out through the glass and return to the original heading before backing out.
      async function drag(dx) {
        const y = page.viewportSize().height * 0.44;
        const x = (page.viewportSize().width - dx) / 2;
        if (phone) {
          for (const [type, touchPoints] of [
            ['touchStart', [{ x, y }]],
            ['touchMove', [{ x: x + dx, y }]],
            ['touchEnd', []],
          ])
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y);
          await page.mouse.up();
        }
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
        );
      }
      for (let i = 0; i < 2; i++) await drag(257);
      await shot('glass');
      for (let i = 0; i < 2; i++) await drag(-257);
      const stop = await hold('down');
      await page.getByText('Main Street', { exact: true }).waitFor();
      await stop();
      console.log(device, kind, 'outside, inside, back');
    }
    await tap('above');
    await page.locator('body[data-view=above]').waitFor();
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
