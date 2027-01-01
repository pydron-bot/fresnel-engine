// Pack the four original straight-alpha sheets for the world tool.
// Run from the root with node scripts/studio-decal-atlas.mjs [--check].
import sharp from 'sharp';
import { weatherStreet } from './street-grain.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// The close street view can fill the viewport with a single poster.
const closeup = process.argv.includes('--closeup');
const gutter = closeup ? 16 : 8;
const cell = closeup ? 448 : 224, width = 6 * cell, height = 4 * cell;
const sheets = ['walls', 'pavement', 'markings', 'paper'];
const weather = sharp('docs/proof/j326/weathering.webp');
const fine = sharp('docs/proof/j326/fine.webp');
const update = [0, 1, 5, 7];
const layers = [], normal = Buffer.alloc(width * height * 3), rough = Buffer.alloc(width * height);
// Rain and oil pick up the sky. Dry, powdery materials scatter it.
const finishes = [144, 105, 214, 186, 202, 239, 221, 206, 61, 160, 178, 194, 176, 176, 176, 170, 175, 172, 199, 198, 131, 235, 235, 178];
for (const [sheet, key] of sheets.entries()) {
  const source = sharp('docs/proof/j326/' + key + '.webp');
  const info = await source.metadata();
  assert.ok(info.hasAlpha && info.width === 1536 && info.height === 1024);
  for (let k = 0; k < 6; k++) {
    const id = sheet * 6 + k, left = k * cell, top = sheet * cell;
    const slot = update.indexOf(id);
    const size = slot < 0 ? 512 : 627;
    const index = slot < 0 ? k : slot;
    const cols = slot < 0 ? 3 : 2;
    const specks = id === 4 || id === 10;
    const stamp = specks
      ? fine.clone().extract({ left: id === 4 ? 0 : 992, top: 0, width: 991, height: 793 })
      : (slot < 0 ? source : weather).clone()
      .extract({ left: (index % cols) * size, top: Math.floor(index / cols) * size, width: size, height: size });
    const tile = await stamp
      .resize(cell - 2 * gutter, cell - 2 * gutter, { fit: 'contain', background: '#0000' }).extend({ top: gutter, bottom: gutter, left: gutter, right: gutter, background: '#0000' }).raw().toBuffer();
    // Treat dilute water damage as absorption. Light areas of the scan
    // carry little pigment and should leave the paint underneath visible.
    if (id === 0 || id === 1 || id === 5) {
      for (let i = 0; i < tile.length; i += 4) {
        if (id === 5) tile[i + 3] *= 0.52;
        else {
          const density = 1 - tile[i + 1] / 255;
          tile[i + 3] *= Math.min(0.89, density * 1.43);
          tile[i] = id === 0 ? 66 : 58;
          tile[i + 1] = id === 0 ? 51 : 54;
          tile[i + 2] = id === 0 ? 42 : 29;
        }
      }
    }
    weatherStreet(tile, cell, gutter, id);
    const raw = { width: cell, height: cell, channels: 4 };
    layers.push({ input: tile, raw, left, top });
    if (closeup) continue;
    // Blur relief within each cell so tiny grit and lettering don't sparkle
    // under a moving light. A fissure sinks into the surface.
    const smooth = await sharp(tile, { raw }).blur(1.1).raw().toBuffer();
    const relief = (i) => {
      const p = i * 4;
      const coverage = smooth[p + 3] / 255;
      return (slot < 0 ? 1 : 0.13) * coverage * ((id === 2 || id === 6 ? -0.36 : 0.16) + 0.17 * (smooth[p + 1] / 255 - 0.5));
    };
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = y * cell + x, out = (top + y) * width + left + x;
      const dx = x && x < cell - 1 ? relief(i - 1) - relief(i + 1) : 0;
      const dy = y && y < cell - 1 ? relief(i + cell) - relief(i - cell) : 0;
      const length = 127 / Math.hypot(dx, dy, 1);
      normal[3 * out] = Math.round(128 + dx * length);
      normal[3 * out + 1] = Math.round(128 + dy * length);
      normal[3 * out + 2] = Math.round(128 + length);
      rough[out] = finishes[id] + Math.round(0.11 * (smooth[i * 4 + 1] - 128));
    }
  }
}
async function emit(name, image, settings) {
  const path = closeup ? 'examples/features/decals/marks-detail.webp' : 'examples/studio/decals/' + name + '.webp';
  const bytes = await image.webp(settings).toBuffer();
  console.log(name, bytes.length);
  if (process.argv.includes('--check')) assert.ok(bytes.equals(await readFile(path)), path + ' needs rebuilding');
  else await writeFile(path, bytes);
}
await emit('marks', sharp({ create: { width, height, channels: 4, background: '#0000' } }).composite(layers),
  { quality: 88, alphaQuality: 100, effort: 5 });
if (!closeup) await emit('roughness', sharp(rough, { raw: { width, height, channels: 1 } }).resize(width / 2), { quality: 83 });
if (!closeup) await emit('normal', sharp(normal, { raw: { width, height, channels: 3 } }).resize(width / 2), { quality: 94 });
