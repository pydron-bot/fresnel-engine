// Run two isolated phone sessions against a dedicated test host. Creates two pilot records.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = process.env.PROD || 'http://127.0.0.1:8792/';
const browser = await chromium.launch({
  headless: false,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const errors = [];
try {
  async function enter(i) {
    const page = await browser.newPage({
      viewport: { width: 852, height: 330 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.goto(base + '?online=1&map=rift&touch=1&tier=phone');
    await page.locator('#quick-find').waitFor({ state: 'visible' });
    if (!i && process.env.TETHER_SHOTS) await page.screenshot({ path: process.env.TETHER_SHOTS + '/online.png' });
    await page.tap('#quick-find');
    await page.waitForFunction(() => {
      const text = document.querySelector('#quick-status').textContent;
      if (text && !/Connecting|Linked|Waiting/.test(text)) throw Error(text);
      return document.querySelector('#quick-record').textContent.includes(' XP');
    });
    return page;
  }
  const first = await enter(0);
  const name = await first.locator('#quick-record').innerText();
  await first.tap('#quick-find');
  await first.reload();
  await first.locator('#quick-find').waitFor({ state: 'visible' });
  assert.equal(await first.locator('#quick-record').innerText(), name);
  await first.tap('#quick-find');
  await first.waitForFunction(() => document.querySelector('#quick-status').textContent.includes('Waiting'));
  const second = await enter(1);
  assert.notEqual(await second.locator('#quick-record').innerText(), name);
  for (const [team, page] of [first, second].entries()) {
    await page.waitForFunction(() => {
      if (!window.__tether.room) throw Error(document.querySelector('#quick-status').textContent);
      return window.__tether.room.tick >= 120;
    });
    assert.deepEqual(
      await page.evaluate(() => {
        const { match, room } = window.__tether;
        return [room.team, match.world.map.id, match.bots.length];
      }),
      [team, 'rift', 18],
    );
  }
  await second.close();
  await first.waitForFunction(() => document.querySelector('#quick-status').textContent.includes('Partner left'));
  assert.deepEqual(errors, []);
  console.log(
    'Paired touch clients passed. Queue, cancel, identity after reload, Rift with 18 bots, two shared checkpoints, disconnect.',
  );
} finally {
  await browser.close();
}
