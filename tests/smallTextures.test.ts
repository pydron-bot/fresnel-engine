import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync, inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { gameAsset } from '../scripts/assets/ship.mjs';
import approved from '../scripts/assets/approved-textures.json';

function payload(file: Buffer) {
  const image: Buffer[] = [],
    rest: Buffer[] = [file.subarray(0, 8)];
  for (let start = 8; start < file.length;) {
    const end = start + file.readUInt32BE(start) + 12;
    if (file.toString('ascii', start + 4, start + 8) === 'IDAT') image.push(file.subarray(start + 8, end - 4));
    else rest.push(file.subarray(start, end));
    start = end;
  }
  return { rows: inflateSync(Buffer.concat(image)), metadata: Buffer.concat(rest) };
}

it.each(Object.keys(approved))('packs %s with identical metadata, scanlines and decoded RGBA', async (name) => {
  const path = 'examples/public/assets/' + name;
  const source = readFileSync(path);
  const result = gameAsset('assets/' + name, path);
  const a = payload(source),
    b = payload(result);
  expect(b.metadata.equals(a.metadata)).toBe(true);
  expect(b.rows.equals(a.rows)).toBe(true);
  const rgba = (file: Buffer) => sharp(file).ensureAlpha().raw().toBuffer();
  expect((await rgba(source)).equals(await rgba(result))).toBe(true);
  expect(gzipSync(result, { level: 9 }).length).toBeLessThan(gzipSync(source, { level: 9 }).length);
});
it('leaves unapproved names and changed originals alone', () => {
  const path = 'examples/public/assets/signoff/room-light.png';
  const source = readFileSync(path);
  for (const name of ['assets/signoff/weather-light.png', 'assets/unknown.png', 'signoff/room-light.png'])
    expect(gameAsset(name, path).equals(source)).toBe(true);
});
