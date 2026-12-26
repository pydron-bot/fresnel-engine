// Build review sheets from untouched browser captures. Downsample once by area averaging.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { jpegjs } from 'playwright-core/lib/utilsBundle';

const source = process.env.ROADMAP_SHOTS;
const output = process.env.ROADMAP_SHEETS || 'docs/roadmap/studio-proof';
if (!source) throw Error('Set ROADMAP_SHOTS to the directory printed by the cottage smoke test');
function sheet(name, rows, scale = 1) {
  const photos = rows.map((row) => row.map((id) => jpegjs.decode(readFileSync(join(source, id + '.jpg')))));
  const gap = 10;
  const width = Math.max(...photos.map((row) => row.reduce((w, p) => w + p.width / scale + gap, -gap)));
  const heights = photos.map((row) => Math.max(...row.map((p) => p.height / scale)));
  const height = heights.reduce((h, n) => h + n + gap, -gap);
  const data = Buffer.alloc(width * height * 4, 27);
  let y = 0;
  for (const [i, row] of photos.entries()) {
    let x = 0;
    for (const p of row) {
      const base = y + Math.floor((heights[i] - p.height / scale) * 0.5);
      for (let v = 0; v < p.height / scale; v++)
        for (let u = 0; u < p.width / scale; u++)
          for (let c = 0; c < 3; c++) {
            let sum = 0;
            for (let a = 0; a < scale; a++)
              for (let b = 0; b < scale; b++) sum += p.data[4 * ((v * scale + a) * p.width + u * scale + b) + c];
            data[4 * ((base + v) * width + x + u) + c] = Math.round(sum / (scale * scale));
          }
      x += p.width / scale + gap;
    }
    y += heights[i] + gap;
  }
  writeFileSync(join(output, 'cottage-' + name + '.jpg'), jpegjs.encode({ width, height, data }, 92).data);
}
sheet(
  'seeds',
  Array.from({ length: 4 }, (_, i) => ['seed' + (i * 2 + 1), 'seed' + (i * 2 + 2)]),
  2,
);
sheet('sizes', [['small', 'large']], 2);
sheet(
  'distances',
  [
    ['distance5', 'distance25'],
    ['distance80', 'distance300'],
  ],
  2,
);
sheet('light', [['noon'], ['evening']]);
sheet('phone', [['portrait', 'controls'], ['landscape'], ['phone-compare']]);
sheet('village', [
  ['village-webgl', 'restored-webgl'],
  ['village-webgpu', 'restored-webgpu'],
]);
for (const name of ['compare', 'doorstep'])
  writeFileSync(join(output, 'cottage-' + name + '.jpg'), readFileSync(join(source, name + '.jpg')));
