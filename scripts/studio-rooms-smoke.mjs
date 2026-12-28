import assert from 'node:assert/strict';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { join } from 'node:path';
const prod = process.argv.includes('--preview');
const local = { port: 0, host: '127.0.0.1' };
const host = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: phone,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(host.resolvedUrls.local[0] + 'room-study/index.html?seed=17' + (phone ? '&webgl' : ''));
    const act = async (id) => page.locator('#' + id)[phone ? 'tap' : 'click']();
    await page.waitForFunction(() => document.querySelector('#next').textContent.includes('17'));
    for (const [kind, name] of [
      ['diner', 'Dining room'],
      ['motel', 'Bedroom'],
    ]) {
      const shot = async (label) => {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        if (process.env.ROADMAP_SHOTS)
          await page.screenshot({
            path: join(
              process.env.ROADMAP_SHOTS,
              (phone ? 'phone' : 'desktop') + '-' + kind + '-' + label + '.png',
            ),
          });
      };
      await act(kind);
      await shot('plan');
      await act('walk');
      const room = page.locator('#status');
      await room.filter({ hasText: 'Entrance' }).waitFor();
      let release;
      if (phone) {
        const c = await page.context().newCDPSession(page);
        const b = await page.locator('#pad [value=w]').boundingBox();
        await c.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b.x + 20, y: b.y + 20 }],
        });
        release = () => c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.keyboard.down('w');
        release = () => page.keyboard.up('w');
      }
      await room.filter({ hasText: name }).waitFor();
      await page.waitForTimeout(790);
      await release();
      assert.equal(await room.innerText(), name);
      if (kind === 'diner') {
        const { width, height } = page.viewportSize();
        await page.mouse.move(width / 2 + 100, height / 2);
        await page.mouse.down();
        await page.mouse.move(width / 2 - 100, height / 2 + 16, { steps: 5 });
        await page.mouse.up();
        await page.waitForTimeout(150);
      }
      await shot('walk');
      await act('walk');
    }
    await act('next');
    assert.match(await page.locator('#next').innerText(), /18/);
    assert.deepEqual(errors, []);
    console.log(phone ? 'Touch WebGL 2' : 'Desktop', 'walked into both rooms and rolled another plan');
    await page.close();
  }
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
}
