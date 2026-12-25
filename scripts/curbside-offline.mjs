import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyOffline } from './standalone-offline.mjs';

const query = '?play=1&map=city&view=chase&tier=phone&backend=webgpu&seed=17';
await verifyOffline({
  game: 'CURBSIDE',
  example: 'curbside-city',
  externalLinks: ['https://deeek.org/'], // The original title's More at deeek.org link
  query,
  buildSelector: '.badge',
  rootPage: 'index.html' + query,
  ready: () => Boolean(window.curbsideDemo),
  async play(page, base, version) {
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2);
    assert.equal(await page.evaluate(() => window.curbsideDemo.detail.coachwork), true, 'offline Blender cars');
    const car = () =>
      page.evaluate(() => {
        const {
          playerPhys: { x, z },
          onFoot,
        } = window.curbsideDemo;
        return { x, z, onFoot };
      });
    const before = await car();
    assert(!before.onFoot);
    await page.keyboard.down('KeyW');
    await page.waitForFunction((initial) => {
      const {
        playerPhys: { x, z },
      } = window.curbsideDemo;
      return Math.hypot(x - initial.x, z - initial.z) > 0.5;
    }, before);
    await page.keyboard.up('KeyW');
    console.log('Offline drive', before, await car());

    // Verify versioned requests for the other maps and late-loading art.
    for (const file of [
      'maps/city.json',
      'maps/lowkey.json',
      'maps/northridge.json',
      'maps/testlake.json',
      'maps/sterling.json',
      'maps/northpass.json',
      'maps/palmera.json',
      'harbor.glb',
      'park.glb',
      'resort.glb',
      'rescue_seven.glb',
      'vehicles.glb',
      'coachwork.glb',
      'canopy.glb',
      'facades.glb',
      'fracture.glb',
      'landmarks.glb',
      'materials/grass-512.webp',
      'materials/soil-512.webp',
      'materials/shops-512.webp',
      'materials/grass-1024.webp',
      'materials/soil-1024.webp',
      'materials/shops-1024.webp',
      'forest.glb',
      'island.glb',
      'sfx.pack',
      'ambient.pack',
      'resort.pack',
      'voices.pack',
    ]) {
      const url = base + 'assets/curbside/' + file + '?v=' + version + '&offlineProbe=1';
      const response = page.waitForResponse(url);
      assert(
        await page.evaluate(async (url) => {
          const data = await fetch(url);
          return data.ok && (await data.arrayBuffer()).byteLength > 0;
        }, url),
        file,
      );
      assert((await response).fromServiceWorker(), file);
    }
    // The worker for a town's ground and coast must start from the cache as well.
    const worker = page.waitForEvent('worker', (w) => /\/assets\/worker-[^/]+\.js$/.test(w.url()));
    const script = page.waitForResponse((r) => /\/assets\/worker-[^/]+\.js$/.test(r.url()));
    await page.reload();
    await worker;
    assert((await script).ok() && (await script).fromServiceWorker(), 'the town worker');
    await page.waitForFunction(() => Boolean(window.curbsideDemo));
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2);
    console.log('Offline town worker', (await script).url().slice(base.length));
    console.log('Editing an offline map');
    await page.evaluate(() => window.curbsideDemo.parityModal.open('settings'));
    const button = (name) => page.locator('#pm-body').getByRole('button', { name, exact: true });
    const downloading = page.waitForEvent('download');
    await button('Download save').click();
    const profile = JSON.parse(readFileSync(await (await downloading).path(), 'utf8'));
    assert.equal(profile.format, 'curbside-profile');
    assert.equal(profile.saves['curbside.player'].v, 1);
    await page.evaluate(() => window.curbsideDemo.parityModal.open('maps'));
    await button('Edit this world').click();
    await button('Spawn').click();
    await page.locator('#pm-body canvas').click();
    assert(await button('Undo').isEnabled());
    await button('Undo').click();
    await page.getByLabel('Map name').fill('My downtown');
    await button('Save 1').click();
    await button('Open 1 · My downtown').click();
    await button('Test drive').click();
    await page.waitForURL(/map=custom/);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2);
    assert((await page.locator('#map-title-lbl').textContent()).includes('My downtown'));
    await page.evaluate(() => window.curbsideDemo.flushStorySave());
    const keys = await page.evaluate(() => Object.keys(localStorage));
    assert(keys.some((k) => k.endsWith(':workshop:city:curbside.save')));
    assert(!keys.includes('curbside.save'));
    console.log('Backup, road editing, saved slot and isolated offline test drive passed');
  },
});
