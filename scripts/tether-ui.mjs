import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const q = process.env.TETHER_SHOTS;
const site = process.env.PROD;
const server = site
  ? null
  : await preview({
      configFile: false,
      root: process.cwd(),
      build: { outDir: process.env.TETHER_DIST || 'dist-tether' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const browser = await chromium.launch({
  headless: !process.env.TETHER_GPU,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 330 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.log(m.text().slice(0, 200));
    }
  });
  page.on('response', (r) => {
    if (r.status() >= 400) console.log('fail', r.status(), r.url());
  });
  page.setDefaultTimeout(35000);
  await page.goto((site || server.resolvedUrls.local[0]) + 'index.html?tier=phone&touch=1');
  await page.waitForFunction(() => !!window.__tether);
  const shot = async (name) => {
    await page.waitForTimeout(240);
    if (q) await page.screenshot({ path: q + '/' + name + '.png' });
  };
  for (const [width, height] of [
    [1280, 760],
    [390, 745],
    [852, 330],
    [667, 320],
  ]) {
    await page.setViewportSize({ width, height });
    await shot('menu' + width);
    assert.ok(
      await page.evaluate(() => {
        const m = document.querySelector('#menu'),
          d = document.querySelector('#deploy');
        return m.scrollHeight <= m.clientHeight + 1 && d.getBoundingClientRect().bottom <= m.clientHeight;
      }),
    );
  }
  await page.setViewportSize({ width: 852, height: 330 });
  await page.tap('#next-map');
  await page.selectOption('#set-map', 'nightfall');
  await page.selectOption('#set-role', 'support');
  await page.selectOption('#set-loadout', '1');
  await page.selectOption('#set-role', 'infiltrator');
  assert.equal(await page.inputValue('#set-loadout'), '0');
  await page.selectOption('#set-role', 'support');
  assert.equal(await page.inputValue('#set-loadout'), '1');
  await page.tap('#settings-open');
  await shot('settings');
  await page.locator('#set-combat-motion').fill('0.6');
  await page.locator('#set-vol').fill('0.35');
  await page.tap('#settings-close');
  await page.tap('#career-open');
  await shot('career');
  await page.tap('#career-close');
  await page.tap('[data-team="1"]');
  await page.tap('#deploy');
  await page.waitForFunction(() => window.__tether.match.world.time > 2.25);
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [390, 745],
    [667, 320],
    [852, 330],
  ]) {
    await page.setViewportSize({ width, height });
    const [score, relay] = await Promise.all(
      ['.hud .topbar', '#relay'].map((selector) => page.locator(selector).boundingBox()),
    );
    assert.ok(score && relay && score.y + score.height <= relay.y, 'Relay below score at ' + width + 'x' + height);
  }
  await shot('battle');
  assert.deepEqual(
    await page.evaluate(() => {
      const { match: m } = window.__tether;
      return [m.human, m.world.players[m.human].team, m.world.map.name];
    }),
    [1, 1, 'Nightfall Array'],
  );
  await page.keyboard.press('Digit4');
  await page.waitForFunction(() => {
    const m = window.__tether.match,
      p = m.world.players[m.human];
    return p.weapon === 3 && p.switchT <= 0;
  });
  await page.tap('[data-action=fire]');
  await page.waitForFunction(() => {
    const m = window.__tether.match;
    return m.world.players[m.human].ammo[3] < 8;
  });
  await page.tap('[data-action=reload]');
  await page.waitForSelector('.action-ring', { state: 'visible' });
  await shot('reload');
  await page.waitForSelector('.action-ring', { state: 'hidden' });
  await page.waitForSelector('#relay');
  await page.tap('[data-action=pause]');
  await shot('pause');
  await page.tap('#btn-resume');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const w = window.__tether.match.world;
    w.endMatch(1);
  });
  await page.waitForSelector('#return');
  await shot('outcome');
  await page.tap('#return');
  await page.tap('#career-open');
  await shot('career2');
  assert.match(await page.textContent('#service-record'), /1 match/);
  await page.tap('#career-close');
  await page.tap('#btn-range');
  await page.waitForFunction(() => window.__tether.match.world.time > 0.5);
  await shot('practice');
  await page.reload();
  await page.waitForFunction(() => !!window.__tether);
  assert.equal(await page.inputValue('#set-combat-motion'), '0.6');
  assert.equal(await page.inputValue('#set-vol'), '0.35');
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('tether.nightfall.route.1')).length >= 40));
  if (process.env.REPLAY_URL) {
    await page.goto(process.env.REPLAY_URL);
    await page.waitForSelector('canvas');
    assert.equal(await page.textContent('#source'), 'Your last sortie');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server?.close();
}
