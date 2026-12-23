import { assert, loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const CANVAS = 'body > canvas';
const up = (page) => page.waitForFunction(() => window.__fresnel?.stats?.().frames > 12 && (document.getElementById('cs-loader')?.classList.contains('done') ?? true) && !window.curbsidePage?.switching);
const pausedIs = (page, on) => page.waitForFunction((on) => document.getElementById('paused').hidden !== on, on);
const lose = (page) => page.evaluate(`(${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
const where = (page) => page.evaluate(() => { const { car } = window.curbsideDemo; return [car.position.x, car.position.z]; });
const gas = (phone) => phone.centre('.pedal-gas');
await runChecks({
  dist: 'dist-curbside', size: { width: 844, height: 390 },
  async open({ page, base, backend, turn }) {
    await turn(844, 390);
    await page.goto(`${base}index.html?play=1&view=chase&tier=phone&seed=17&map=lowkey&backend=${backend}`);
    await up(page);
  },
  checks: {
    async 'every button under a second thumb'(phone) {
      const { page } = phone;
      const names = await page.evaluate(() => [...document.querySelectorAll('#topbar button, #cs-hud button, #weapon-hud, .touch-layer button, .touch-layer [data-btn]')].filter((b) => b.checkVisibility()).map((b) => b.id || b.className));
      console.log('  visible:', JSON.stringify(names));
      const weapon = () => page.textContent('#weap-name');
      const before = await weapon();
      await phone.holding(await gas(phone), async (tap) => { await tap('#weapon-hud'); await page.waitForFunction((b) => document.getElementById('weap-name').textContent !== b, before, { timeout: 15000 }).catch(() => assert.fail('weapon pill dead: ' + before)); });
      const shown = () => page.evaluate(() => [...document.body.children].filter((e) => e.checkVisibility()).map((e) => e.id || e.className).join());
      const a = await shown();
      await phone.holding(await gas(phone), async (tap) => { await tap('#map-btn'); await page.waitForTimeout(1500); });
      const b = await shown(); assert.notEqual(a, b, 'the map opened'); await phone.shot('x-map');
      // The page goes to the background with the map open.
      await phone.visible(false); await page.waitForTimeout(200); await phone.visible(true); await page.waitForTimeout(800);
      await phone.shot('x-map-then-background');
      await page.keyboard.press('Escape'); await page.waitForTimeout(600);
      if (!(await page.evaluate(() => document.getElementById('paused').hidden))) await page.tap('#paused .pause-resume');
      await page.waitForTimeout(800); await phone.shot('x-map-back');
      if ((await shown()) !== a) { await page.keyboard.press('m'); await page.waitForTimeout(800); }
      console.log('  back:', (await shown()) === a);
    },
    async 'hidden while the countdown runs'(phone) {
      const { page } = phone;
      await phone.turn(390, 844); await page.waitForFunction(() => !document.getElementById('rotate').hidden);
      await phone.turn(844, 390); await page.waitForTimeout(500);
      await phone.visible(false); await page.waitForTimeout(3500); await phone.visible(true);
      await pausedIs(page, true); await phone.shot('x-countdown-hidden');
      await page.tap('#paused .pause-resume'); await pausedIs(page, false);
    },
    async 'another map, then lost upright'(phone) {
      const { page, expected } = phone; expected.push(/lost|destroy/i);
      await page.evaluate(() => { window.__samePage = true; void window.curbsidePage.switchMap('city'); });
      await page.waitForTimeout(500); await up(page);
      const map = new URL(page.url()).searchParams.get('map'); const from = await where(page);
      await page.evaluate(() => (document.body.dataset.scene === 'title' ? document.querySelector('#title button, .title-play')?.click() : 0));
      await phone.shot('x-switched');
      const scene = await page.evaluate(() => document.body.dataset.scene);
      await phone.turn(390, 844);
      await lose(page); await page.waitForFunction(() => !window.__samePage); await up(page);
      console.log('  map', map, 'scene', scene, from, '->', await where(page), new URL(page.url()).searchParams.get('map'));
      assert.equal(new URL(page.url()).searchParams.get('map'), map);
      await phone.shot('x-upright-recovered');
      const s = await page.evaluate(() => [document.body.dataset.scene, document.getElementById('rotate').hidden]);
      console.log('  ', s); assert.equal(s[1], false, 'asks to turn');
      await phone.turn(844, 390); await page.waitForTimeout(6000); await phone.shot('x-turned-back');
      assert(await phone.contrast(CANVAS) > 40);
    },
  },
});
