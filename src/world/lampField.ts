/**
 * Street lamps on any map's roads — 1:1 port of Original Curbside's `world/lampField.ts` (with the lamp constants
 * of `world/streetLamps.ts`).
 *
 * The lamp heads are bucketed into a grid of `LAMP_FIELD_CELL` m cells, each holding the `LAMP_FIELD_SLOTS` heads
 * nearest it that can reach into it. The shaders read the same table from a float texture (`uLampGrid`,
 * `src/world/worldLight.ts` `streetLight`): the lamps light the ground, walls, props, cars and people analytically,
 * with no real lights and no extra draws. `fieldLampsNear` reads it on the CPU. Pure data, no three.js.
 */

import { allAtOnce, type Steps } from '../core/steps';

/** Height of the lamp head's underside, m (props.glb `streetlamp`: the `lamp` face at 5.87 m). */
export const LAMP_HEIGHT = 5.87;
/** How far the arm reaches out over the road, m (the model's head is 1.85 m out from the pole). */
export const LAMP_ARM = 1.85;
/** The lamps' light reaches this far (squared, m², from the head): the shaders' falloff is zero beyond it. */
export const LAMP_REACH2 = 132;

/** Heads per cell (the shader's terms per fragment). */
export const LAMP_FIELD_SLOTS = 8;
/** Cell side, m. */
export const LAMP_FIELD_CELL = 12;
/** An empty slot: far away, it adds no light. */
export const LAMP_FAR = 1e5;

export interface LampField {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** Per cell LAMP_FIELD_SLOTS (x, z) pairs, row-major: (row * cols + col) * SLOTS * 2. */
  slots: Float32Array;
}

/** A lamp post at (x, z) facing `heading`: its head, out along the arm (x + sin·ARM, z + cos·ARM). */
export function lampHeads(posts: readonly { x: number; z: number; heading?: number }[]): Float32Array {
  const out = new Float32Array(posts.length * 2);
  posts.forEach((p, i) => {
    const h = p.heading ?? 0;
    out[i * 2] = p.x + Math.sin(h) * LAMP_ARM;
    out[i * 2 + 1] = p.z + Math.cos(h) * LAMP_ARM;
  });
  return out;
}

export function buildLampField(heads: ArrayLike<number>, minX: number, minZ: number, maxX: number, maxZ: number): LampField {
  return allAtOnce(buildLampFieldSteps(heads, minX, minZ, maxX, maxZ, Infinity));
}

/**
 * {@link buildLampField} in slices of about `sliceMs` ms. Because `sqrt(LAMP_REACH2) < LAMP_FIELD_CELL`, any head that
 * can light a cell sits in that cell or its 8 immediate neighbours (border padding catches heads just outside the map).
 */
export function* buildLampFieldSteps(
  heads: ArrayLike<number>,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  sliceMs = 4,
): Steps<LampField> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const cell = LAMP_FIELD_CELL;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const bCols = cols + 2;
  const bRows = rows + 2;
  const bCount = bCols * bRows;
  const count = heads.length >> 1;
  // Linked-list bucket table (zero per-cell array allocation).
  const headOf = new Int32Array(bCount).fill(-1);
  const nextOf = new Int32Array(count).fill(-1);
  const REACH2 = LAMP_REACH2;
  const REACH = Math.sqrt(REACH2);
  for (let idx = 0; idx < count; idx++) {
    const x = heads[idx * 2], z = heads[idx * 2 + 1];
    if (x <= minX - REACH || x >= minX + cols * cell + REACH || z <= minZ - REACH || z >= minZ + rows * cell + REACH) continue;
    const hc = Math.max(-1, Math.min(cols, Math.floor((x - minX) / cell)));
    const hr = Math.max(-1, Math.min(rows, Math.floor((z - minZ) / cell)));
    const b = (hr + 1) * bCols + (hc + 1);
    nextOf[idx] = headOf[b];
    headOf[b] = idx;
  }
  const slots = new Float32Array(cols * rows * LAMP_FIELD_SLOTS * 2).fill(LAMP_FAR);
  const found: Array<{ x: number; z: number; d: number; i: number }> = [];
  for (let r = 0; r < rows; r++) {
    const z0 = minZ + r * cell;
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * cell;
      found.length = 0;
      for (let dr = 0; dr <= 2; dr++) {
        const br = (r + dr) * bCols;
        for (let dc = 0; dc <= 2; dc++) {
          for (let idx = headOf[br + c + dc]; idx !== -1; idx = nextOf[idx]) {
            const x = heads[idx * 2], z = heads[idx * 2 + 1];
            const dx = Math.max(x0 - x, 0, x - (x0 + cell));
            const dz = Math.max(z0 - z, 0, z - (z0 + cell));
            if (dx * dx + dz * dz >= REACH2) continue;
            found.push({ x, z, d: Math.sqrt((x - (x0 + cell / 2)) ** 2 + (z - (z0 + cell / 2)) ** 2), i: idx });
          }
        }
      }
      if (found.length) {
        found.sort((a, b) => a.d - b.d || a.i - b.i);
        const o = (r * cols + c) * LAMP_FIELD_SLOTS * 2;
        for (let k = 0; k < Math.min(found.length, LAMP_FIELD_SLOTS); k++) {
          slots[o + k * 2] = found[k].x;
          slots[o + k * 2 + 1] = found[k].z;
        }
      }
      if ((c & 31) === 31 && now() - since >= sliceMs) {
        yield 'distant lights: lamp field';
        since = now();
      }
    }
    if (now() - since >= sliceMs) {
      yield 'distant lights: lamp field';
      since = now();
    }
  }
  return { minX, minZ, cols, rows, slots };
}

/**
 * The field's heads that can reach anything within `radius` of (x, z): the first `max` written to `out` from `o`
 * (x, z pairs), the count of all of them returned. Reads the cell under the point, so a radius past a cell's reach
 * margin may miss some.
 */
export function fieldLampsNear(f: LampField, x: number, z: number, radius: number, out: Float32Array, o: number, max: number): number {
  const c = Math.floor((x - f.minX) / LAMP_FIELD_CELL);
  const r = Math.floor((z - f.minZ) / LAMP_FIELD_CELL);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return 0;
  const reach = Math.sqrt(LAMP_REACH2) + radius;
  const base = (r * f.cols + c) * LAMP_FIELD_SLOTS * 2;
  let n = 0;
  for (let k = 0; k < LAMP_FIELD_SLOTS; k++) {
    const hx = f.slots[base + k * 2];
    if (hx >= LAMP_FAR) break;
    const hz = f.slots[base + k * 2 + 1];
    if ((hx - x) * (hx - x) + (hz - z) * (hz - z) >= reach * reach) continue;
    if (n < max) {
      out[o + n * 2] = hx;
      out[o + n * 2 + 1] = hz;
    }
    n++;
  }
  return n;
}

/**
 * The street lamps' irradiance factor at world point `p` with unit normal `n` from the field (the shader's
 * `ubStreetLight` before the lamp colour and `uNight`): CPU mirror for tests and probes.
 */
export function lampLightAt(f: LampField, px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
  const c = Math.floor((px - f.minX) / LAMP_FIELD_CELL);
  const r = Math.floor((pz - f.minZ) / LAMP_FIELD_CELL);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return 0;
  const base = (r * f.cols + c) * LAMP_FIELD_SLOTS * 2;
  let sum = 0;
  for (let k = 0; k < LAMP_FIELD_SLOTS; k++) {
    const hx = f.slots[base + k * 2];
    if (hx > 9e4) break;
    sum += lampTerm(px, py, pz, nx, ny, nz, hx, f.slots[base + k * 2 + 1]);
  }
  return sum;
}

/** One lamp's term (`ubLampTerm`): N·L × (1 − d²/REACH²)² × 34 / (d² + 7), head at LAMP_HEIGHT − 0.25. */
export function lampTerm(px: number, py: number, pz: number, nx: number, ny: number, nz: number, hx: number, hz: number): number {
  const lx = hx - px, ly = LAMP_HEIGHT - 0.25 - py, lz = hz - pz;
  const d2 = lx * lx + ly * ly + lz * lz;
  const reach = Math.max(1 - d2 / LAMP_REACH2, 0);
  const ndl = Math.max((nx * lx + ny * ly + nz * lz) / Math.sqrt(d2), 0);
  return ndl * reach * reach * (34 / (d2 + 7));
}
