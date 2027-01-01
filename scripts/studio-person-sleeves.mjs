import sharp from 'sharp';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const gl = process.argv.includes('--webgl');
const server = await createServer({
  cacheDir: 'node_modules/.vite-sleeves',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
      console.error(m.text().slice(0, 250));
      errors.push(m.text());
    }
  });
  const poses = [
    ['Rest', 'Front'],
    ['Raised', 'Front'],
    ['Forward', 'Side'],
  ];
  const people = ['', 'sienna', 'petrol', 'cornflower'];
  for (const person of people) {
    await page.goto(
      server.resolvedUrls.local[0] +
        'studio-person/index.html?garment=overcoat&person=' +
        person +
        (gl ? '&webgl' : ''),
    );
    await page.waitForFunction(() => !!window.setOutfit);
    for (const tier of ['Phone', 'High']) {
      await page.selectOption('#tier', { label: tier });
      const cells = [];
      for (const garment of ['overcoat', 'pleats']) {
        await page.selectOption('#outfit', garment);
        let base;
        for (const [arm, angle] of poses) {
          // Read the submitted canvas before presentation. A compositor
          // screenshot can still be showing the previous pose under load.
          const { stats, image } = await page.evaluate(
            ({ g, arm, angle }) => {
              const pick = document.querySelector('#arm');
              const anglePick = document.querySelector('#fitting');
              pick.value = arm;
              anglePick.selectedIndex = Array.from(anglePick.options).findIndex((o) => o.text === angle);
              // Deliberately change the arm twice in a single animation frame.
              if (arm === 'Rest') {
                pick.value = 'Forward';
                pick.dispatchEvent(new Event('change'));
                pick.value = arm;
              }
              pick.dispatchEvent(new Event('change'));
              const stats = window.setOutfit(g);
              return { stats, image: document.querySelector('canvas').toDataURL().split(',')[1] };
            },
            { g: garment, arm, angle },
          );
          assert.equal(stats.backend, gl ? 'WebGL 2' : 'WebGPU');
          base ??= stats.triangles;
          assert.equal(stats.triangles, base);
          const crop = await sharp(Buffer.from(image, 'base64'))
            .extract({ left: arm === 'Forward' ? 80 : 190, top: 0, width: 390, height: 315 })
            .png()
            .toBuffer();
          assert.ok((await sharp(crop).stats()).channels[0].stdev > 20);
          const corner = await sharp(crop).extract({ left: 280, top: 50, width: 92, height: 92 }).png().toBuffer();
          const spread = (await sharp(corner).stats()).channels[0].stdev;
          if (arm === 'Raised') assert.ok(spread > 15, 'arm missing from upper right');
          if (arm === 'Rest') assert.ok(spread < 10, 'arm still up in rest pose');
          cells.push({ input: crop, left: (cells.length % 3) * 392, top: Math.floor(cells.length / 3) * 317 });
        }
        console.log(person || 'chestnut', tier, garment, base);
      }
      if (dest)
        await sharp({ create: { width: 1174, height: 632, channels: 3, background: '#cfbba8' } })
          .composite(cells)
          .jpeg({ quality: 95 })
          .toFile(join(dest, (person || 'chestnut') + '-' + tier + '.jpg'));
    }
    await page.selectOption('#outfit', 'default');
    assert.ok(await page.locator('#arm').isHidden());
    assert.ok(await page.locator('#view').isVisible());
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
