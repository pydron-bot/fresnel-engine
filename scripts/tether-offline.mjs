import assert from 'node:assert/strict';
import { verifyOffline } from './standalone-offline.mjs';

await verifyOffline({
  game: 'TETHER',
  example: 'tethered',
  query: '?tier=phone&backend=webgl&seed=17',
  buildSelector: '#build',
  rootPage: 'lab.html',
  ready: () => window.__tether,
  async play(page, base) {
    console.log('Deploying');
    await page.locator('.team-btn[data-team="1"]').click();
    await page.locator('#deploy').click();
    await page.waitForFunction(() => window.__tether.match.human >= 0);
    const state = () =>
      page.evaluate(() => {
        const m = window.__tether.match,
          p = m.world.players[m.human];
        return { team: p.team, x: p.pos.x, z: p.pos.z, ammo: p.ammo[p.weapon], time: m.world.time };
      });
    const before = await state();
    console.log('Deployed', before);
    await page.keyboard.down('KeyW');
    await page.mouse.down();
    await page.waitForFunction((initial) => {
      const m = window.__tether.match,
        p = m.world.players[m.human];
      return (
        m.world.time > initial.time &&
        Math.hypot(p.pos.x - initial.x, p.pos.z - initial.z) > 0.5 &&
        p.ammo[p.weapon] < initial.ammo
      );
    }, before);
    await page.mouse.up();
    await page.keyboard.up('KeyW');
    const after = await state();
    assert.equal(after.team, 1);
    console.log('Offline match', before, after);

    for (const file of ['editor.html', 'lab.html', 'anim.html']) {
      console.log('Opening offline', file);
      const res = await page.goto(base + file);
      assert(res.ok() && res.fromServiceWorker(), file);
      if (file === 'editor.html') await page.locator('#btn-play').waitFor();
      else assert(await page.locator('a[href="./"]').count(), file + ' link to game');
    }
  },
});
