import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';

const dir = mkdtempSync(join(tmpdir(), 'studio-rescue-'));
const html = join(dir, 'index.html');
let browser;
try {
  execFileSync(
    process.execPath,
    ['dist/cli.mjs', 'export', 'examples/studio/Last-Light.fresnel.zip', '--preset', 'single', '--out', html],
    { stdio: 'inherit' },
  );
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const viewport = phone ? { width: 360, height: 740 } : { width: 1280, height: 820 };
    const context = await browser.newContext({
      viewport,
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: checkScale,
      offline: true,
    });
    const errors = [];
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    const page = await context.newPage();
    page.on('pageerror', e => console.error(e.message));
    page.on('crash', () => console.error('Renderer crashed', viewport));
    page.setDefaultTimeout(100000);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const act = async (name) => (phone ? button(name).tap() : button(name).click());
    const mission = page.locator('#mission');
    const state = () =>
      page.evaluate(() => {
        const key = Object.keys(localStorage).find((x) => x.startsWith('studio:mission:'));
        return key && JSON.parse(localStorage.getItem(key));
      });
    const walk = async (target) => {
      const cdp = await context.newCDPSession(page);
      const rect = await button('Forward').boundingBox();
      if (phone)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
        });
      else await page.keyboard.down('w');
      try {
        // Observe short-lived distances every frame. Polling locators can miss the entire ring.
        await page.waitForFunction(
          ({ index, distance }) => {
            const panel = document.querySelector('#mission');
            const metres = panel?.querySelector('strong')?.textContent?.match(/· (\d+) m$/);
            return panel?.dataset.goal === index && metres && Number(metres[1]) <= distance;
          },
          target,
        );
      } catch (error) {
        console.error(viewport, await page.locator('body').innerText());
        throw error;
      } finally {
        if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.keyboard.up('w');
        await cdp.detach();
      }
    };
    const url = pathToFileURL(html).href + '?backend=webgl';
    await page.goto(url);
    for (const [i, reply] of ['Light the fire first', 'Coming straight to you'].entries()) {
      await act(i ? 'Play again' : 'Play');
      await act(reply);
      if (!i) {
        await page.getByText(/Light the signal fire · 11 m/).waitFor();
        await walk({ index: '0', distance: 1 });
      }
      await page.getByText(/Cross the ridge/).waitFor();
      await walk({ index: '2', distance: 21 });
      await page.locator('#mission[data-goal="2"][data-phase="pressure"]').waitFor();
      await act('Pause');
      await act('Save checkpoint');
      const save = await state();
      assert.deepEqual(save.replies, [i]);
      assert.equal(save.index, 2);
      assert.ok(save.pawn.z < -20);
      assert.equal(save.cast[0].name, 'Keeper');
      await page.goto('about:blank');
      await page.goto(url);
      await act('Resume checkpoint');
      await page.getByText(/Rescue the keeper/).waitFor();
      assert.equal(await mission.getAttribute('data-goal'), '2');
      await walk({ index: '2', distance: 2 });
      await page.getByText('COMPLETE · +250', { exact: true }).waitFor();
      assert.equal(await state(), undefined);
      console.log(viewport, reply, 'offline, saved at', save.pawn.z, 'resumed and rescued');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
