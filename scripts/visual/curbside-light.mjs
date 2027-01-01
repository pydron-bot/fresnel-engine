// Compare the uncompressed captures from test:visual --only=curbside with the art direction
// from before a renderer change. This check is independent of the normal pixel difference tests.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import sharp from 'sharp';
import { PAGES } from './scenes.mjs';

const [, , references, captures] = process.argv;
assert(references && captures, 'Pass the original WebP directory and the new PNG directory.');

async function read(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [480, 270, 3], file);
  let total = 0;
  let road = 0;
  let square = 0;
  let count = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 3;
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      total += luma;
      // Below the car and its smoke. Include road markings wherever they cross this strip.
      if (x >= 184 && x < 288 && y >= 220 && y < 246) {
        road += luma;
        square += luma * luma;
        count++;
      }
    }
  }
  const mean = road / count;
  return { frame: total / (info.width * info.height), road: mean, contrast: Math.sqrt(square / count - mean * mean) };
}

console.log('View | Renderer | Frame delta | Road delta | Road contrast delta');
console.log('--- | --- | ---: | ---: | ---:');
for (const page of PAGES.filter((page) => page.name.startsWith('curbside-'))) {
  for (const shot of page.shots) {
    if (shot.exact) continue; // Motion, normals and roughness buffers have no light.
    const view = page.name + '-' + shot.name;
    for (const backend of ['webgpu', 'webgl']) {
      const name = view + '-' + backend;
      const before = await read(join(references, name + '.webp'));
      const after = await read(join(captures, name + '.png'));
      const frame = after.frame - before.frame;
      const road = after.road - before.road;
      const contrast = after.contrast - before.contrast;
      console.log([view, backend, frame.toFixed(3), road.toFixed(3), contrast.toFixed(3)].join(' | '));
      if (Math.abs(frame) > 2 || Math.abs(road) > 2 || contrast < 0) process.exitCode = 1;
    }
  }
}
