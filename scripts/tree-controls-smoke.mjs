import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';

// Inspect the actual downloaded ZIP, including embedded recipe data and ordering.
function recipes(data) {
  const out = [];
  let p = 0;
  while (data.readUInt32LE(p) === 0x04034b50) {
    const start = p + 30 + data.readUInt16LE(p + 26) + data.readUInt16LE(p + 28);
    const end = start + data.readUInt32LE(p + 18);
    let bytes = data.subarray(start, end);
    if (data.readUInt16LE(p + 8) === 8) bytes = inflateRawSync(bytes);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    out.push(JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))).asset.extras.fresnelTree.recipe);
    p = end;
  }
  return out;
}
const host = await createServer({
  cacheDir: 'node_modules/.vite-controls',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
try {
  for (const phone of [true, false]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 820 },
      hasTouch: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 260));
    });
    const field = (name) => page.getByLabel(name, { exact: true });
    const hit = async (name) => page.getByRole('button', { name, exact: true })[phone ? 'tap' : 'click']();
    const ready = () => page.waitForSelector('.treeShop:not([aria-busy])');
    await page.goto(host.resolvedUrls.local[0] + 'studio/trees.html' + (phone ? '?backend=webgl' : ''));
    await ready();
    for (const [kind, yes, no] of [
      ['saguaro', 'Arms', 'Droop'],
      ['weeping_willow', 'Bare trunk', 'Flowers'],
      ['coconut_palm', 'Frond arch', 'Number of limbs'],
    ]) {
      await field('Preset').selectOption(kind);
      await ready();
      assert.ok(await field(yes).isVisible());
      assert.ok(!(await field(no).isVisible()));
      assert.ok(
        await page.evaluate(() => {
          const s = document.querySelector('.settings');
          return s.scrollWidth <= s.clientWidth + 1;
        }),
      );
      if (shots) await page.screenshot({ path: shots + '/' + (phone ? 'phone' : 'desktop') + '-' + kind + '.png' });
    }
    await field('Age in years').fill('35');
    await ready();
    await hit('⚄ Vary shape');
    await ready();
    await hit('Undo');
    await ready();
    assert.equal(await field('Age in years').inputValue(), '35');
    if (!phone) await field('Detail tier').selectOption('high');
    await ready();
    const target = phone ? 1131 : 4387;
    await page.getByRole('slider', { name: 'Near triangles' }).fill(String(target));
    await ready();
    const spent = parseInt((await page.locator('[data-stat]').innerText()).replaceAll(',', ''));
    assert.ok(spent <= target && spent >= target * 0.9);
    const download = page.waitForEvent('download');
    await hit('Make five sisters');
    const sisters = recipes(readFileSync(await (await download).path()));
    assert.equal(sisters.length, 5);
    assert.equal(new Set(sisters.map((r) => r.seed)).size, 5);
    assert.equal(sisters[0].years, 35);
    assert.equal(sisters[0][phone ? 'phoneNear' : 'highNear'], target);
    assert.equal(new Set(sisters.map(({ seed, ...other }) => JSON.stringify(other))).size, 1);
    assert.deepEqual(errors, []);
    console.log(phone ? 'phone' : 'desktop', 'controls, undo and family download passed');
    await page.close();
  }
} finally {
  await browser.close();
  await host.close();
}
