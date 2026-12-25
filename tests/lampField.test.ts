import { describe, expect, it } from 'vitest';
import { LAMP_FAR, LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, LAMP_REACH2, buildLampField, buildLampFieldSteps } from '../src/world/lampField';

function refBuildLampField(heads: ArrayLike<number>, minX: number, minZ: number, maxX: number, maxZ: number) {
  const cell = LAMP_FIELD_CELL;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const slots = new Float32Array(cols * rows * LAMP_FIELD_SLOTS * 2).fill(LAMP_FAR);
  const found: Array<{ x: number; z: number; d: number }> = [];
  const REACH = Math.sqrt(LAMP_REACH2);
  const row: number[] = [];
  for (let r = 0; r < rows; r++) {
    const z0 = minZ + r * cell;
    row.length = 0;
    for (let i = 0; i < heads.length; i += 2) {
      const dz = Math.max(z0 - heads[i + 1], 0, heads[i + 1] - (z0 + cell));
      if (dz * dz < REACH * REACH) row.push(i);
    }
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * cell;
      found.length = 0;
      for (const i of row) {
        const x = heads[i], z = heads[i + 1];
        const dx = Math.max(x0 - x, 0, x - (x0 + cell));
        const dz = Math.max(z0 - z, 0, z - (z0 + cell));
        if (dx * dx + dz * dz >= REACH * REACH) continue;
        found.push({ x, z, d: Math.sqrt((x - (x0 + cell / 2)) ** 2 + (z - (z0 + cell / 2)) ** 2) });
      }
      found.sort((a, b) => a.d - b.d);
      const o = (r * cols + c) * LAMP_FIELD_SLOTS * 2;
      for (let k = 0; k < Math.min(found.length, LAMP_FIELD_SLOTS); k++) {
        slots[o + k * 2] = found[k].x;
        slots[o + k * 2 + 1] = found[k].z;
      }
    }
  }
  return { minX, minZ, cols, rows, slots };
}

describe('buildLampFieldSteps', () => {
  it('matches the original linear scan bit-for-bit including borders and ties', () => {
    let seed = 1234567;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const heads = new Float32Array(2 * 320);
    for (let i = 0; i < 316; i++) {
      heads[i * 2] = -140 + rand() * 440;
      heads[i * 2 + 1] = -90 + rand() * 340;
    }
    // Add exact duplicate / tied lamps and just-outside-bounds heads.
    heads[316 * 2] = -124; heads[316 * 2 + 1] = -74;
    heads[317 * 2] = -124; heads[317 * 2 + 1] = -74;
    heads[318 * 2] = 285; heads[318 * 2 + 1] = 232;
    heads[319 * 2] = -140; heads[319 * 2 + 1] = 230;

    const ref = refBuildLampField(heads, -120, -70, 280, 230);
    const sync = buildLampField(heads, -120, -70, 280, 230);
    expect(sync).toEqual(ref);

    const gen = buildLampFieldSteps(heads, -120, -70, 280, 230, 0);
    let steps = 0;
    let r = gen.next();
    while (!r.done) {
      steps++;
      r = gen.next();
    }
    expect(steps).toBeGreaterThan(5);
    expect(r.value).toEqual(ref);
  });
});
