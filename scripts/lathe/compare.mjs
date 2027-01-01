import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { render } from './studio.mjs';

const [, , path, dest] = process.argv;
if (!path || !dest) throw Error('Use compare.mjs STAGED.glb OUTPUT_PREFIX');
const [stand, ...steps] = (await render(readFileSync(path), 'compare')).map(data => Buffer.from(data, 'base64'));
await sharp(stand).webp({ quality: 94 }).toFile(dest + '.webp');
if (steps.length) {
  await sharp(steps, { join: { animated: true } })
    .webp({ quality: 91, loop: 0, delay: Array(steps.length).fill(110) }).toFile(dest + '-walk.webp');
  if (process.env.ROADMAP_SHOTS) for (const [i, frame] of steps.entries())
    await sharp(frame).resize(306).png().toFile(process.env.ROADMAP_SHOTS + '/' + i + '.png');
}
console.log(path, steps.length, 'walk frames');
