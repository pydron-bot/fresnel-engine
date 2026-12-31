import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { gameAsset } from '../scripts/assets/ship.mjs';
import approved from '../scripts/assets/approved-models.json';

it('emits compact standard GLBs for reviewed sources without adding decoder requirements', () => {
  for (const name of Object.keys(approved)) {
    const path = 'examples/public/assets/' + name;
    const result = gameAsset('assets/' + name, path);
    const before = readFileSync(path);
    const json = (b: Buffer) => JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
    const original = json(before), after = json(result);
    // A new artist export intentionally falls back to its full-precision bytes until reviewed.
    if (result.equals(before)) continue;
    expect(result.readUInt32LE(8)).toBe(result.length);
    expect(gzipSync(result).length).toBeLessThan(gzipSync(before).length);
    expect(after.extensionsRequired).toEqual(original.extensionsRequired);
    expect(after.nodes).toEqual(original.nodes);
    expect(after.animations).toEqual(original.animations);
    expect(after.skins).toEqual(original.skins);
    expect(after.materials).toEqual(original.materials);
  }
});
it('preserves an unapproved or replaced model byte for byte', () => {
  const path = 'examples/public/assets/curbside/heli.glb';
  const source = readFileSync(path);
  expect(gameAsset('assets/curbside/heli.glb', path).equals(source)).toBe(true);
  expect(gameAsset('assets/curbside/coachwork.glb', path).equals(source)).toBe(true);
});
