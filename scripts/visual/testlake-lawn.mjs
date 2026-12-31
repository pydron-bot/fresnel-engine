// Run on the lossless captures from test:visual --only=curbside-testlake --keep=<directory>.
// Small isolated highlights can disappear in a block average or in WebP compression.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import sharp from 'sharp';

const directory = process.argv[2];
assert(directory, 'Pass the directory containing the four Test Lake PNG captures.');
for (const api of ['webgpu', 'webgl']) {
  for (const light of ['day', 'night']) {
    const name = `curbside-testlake-${light}-${api}.png`;
    const { data, info } = await sharp(join(directory, name)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [480, 270, 3], name);
    const at = (x, y, c) => data[(y * info.width + x) * 3 + c];
    const highlights = [];
    // Inside the left median, clear of the road markings and the horizon.
    for (let y = 206; y < 259; y++) {
      for (let x = 9; x < 52; x++) {
        let peak = 0;
        for (let c = 0; c < 3; c++) {
          const surround = (at(x - 2, y, c) + at(x + 2, y, c) + at(x, y - 2, c) + at(x, y + 2, c)) / 4;
          peak = Math.max(peak, at(x, y, c) - surround);
        }
        highlights.push(peak);
      }
    }
    highlights.sort((a, b) => a - b);
    const p99 = highlights[Math.floor(0.99 * highlights.length)];
    const bright = highlights.filter((v) => v > 10).length;
    console.log(name, '99th percentile', p99, 'bright pixels', bright, 'of', highlights.length);
    if (p99 > 6 || bright > 0.002 * highlights.length) process.exitCode = 1;
  }
}
