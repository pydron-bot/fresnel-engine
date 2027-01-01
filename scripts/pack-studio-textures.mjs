// Local, offline asset build. Give it the original Poly Haven 1K JPEGs.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
if (!dir) throw Error('Pass the directory of 1K maps listed in ASSETS_CREDITS.md');
const target = 'examples/studio/shell/sets';
mkdirSync(target, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [id, source] of [
    ['brick', 'brick_wall_001'],
    ['deck', 'wood_floor_deck'],
  ]) {
    for (const [slot, key] of Object.entries({
      Color: id === 'brick' ? 'diffuse' : 'diff',
      NormalGL: 'nor_gl',
      ORM: 'arm',
      Height: id === 'brick' ? 'displacement' : 'disp',
    })) {
      const data = readFileSync(join(dir, source + '_' + key + '_1k.jpg')).toString('base64');
      const result = await page.evaluate(
        async ({ data, slot }) => {
          const img = new Image();
          img.src = 'data:image/jpeg;base64,' + data;
          await img.decode();
          if (img.width !== 1024 || img.height !== 1024) throw Error('Use the original 1K set');
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 384;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, 384, 384);
          // Preserve the independent data channels without chroma subsampling.
          return canvas.toDataURL(slot === 'Color' ? 'image/webp' : 'image/png', 0.91);
        },
        { data, slot },
      );
      writeFileSync(
        join(target, id + '_' + slot + (slot === 'Color' ? '.webp' : '.png')),
        Buffer.from(result.split(',')[1], 'base64'),
      );
    }
  }
} finally {
  await browser.close();
}
