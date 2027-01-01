// Keep both tiers on the same grid. Downsample offline so Phone never decodes the larger sheets.
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

let bytes = 0;
for (const name of ['marks', 'normal', 'roughness']) {
  const src = sharp('examples/studio/decals/' + name + '.webp');
  const { width, height } = await src.metadata();
  assert.equal(width / 6, height / 4);
  const mip = await src
    .resize(width / 2)
    .webp({ quality: 91, alphaQuality: 96 })
    .toBuffer();
  const file = 'examples/features/decals/' + name + '-phone.webp';
  if (process.argv.includes('--check')) assert((await readFile(file)).equals(mip), 'Rebuild ' + file);
  else await writeFile(file, mip);
  bytes += mip.length;
}
console.log('Phone decals', bytes, 'bytes');
assert(bytes <= 1_000_000);
