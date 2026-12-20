import * as T from 'three/webgpu';
import type { QualityTier } from '../../src/core/quality';
import type { WorldTile, WorldLodLimits, WorldLevel } from '../../src/experimental/worldLod';

export const size = 160;
const divisions = [48, 24, 12];
const pines = [58, 28, 8];
const vertexCount = (level: WorldLevel) => (divisions[level] + 1) ** 2 + pines[level] * 15;
const cost = (level: WorldLevel) => {
  const triangles = 2 * divisions[level] ** 2 + pines[level] * 12;
  // float32 xyz, aligned normalized uint8 rgba and uint32 triangle indices.
  return { bytes: vertexCount(level) * 16 + triangles * 12, triangles };
};
export const costs = [cost(0), cost(1), cost(2)] as const;
export function limits(tier: QualityTier): WorldLodLimits {
  const [radius, middle, near, tiles, kib, triangles, builds] = {
    phone: [3, 2, 1, 45, 1450, 68000, 2],
    low: [4, 2, 1, 69, 1980, 89000, 3],
    medium: [5, 3, 1, 97, 2860, 134000, 4],
    high: [6, 4, 2, 137, 5200, 252000, 6],
    ultra: [7, 5, 2, 185, 6950, 332000, 8],
  }[tier];
  return { size, radius, middle, near, tiles, bytes: kib * 1024, triangles, builds, releases: builds * 2 };
}

const { sin, cos, floor, abs, max, min } = Math;
const clamp = (x: number) => max(0, min(1, x));
function smooth(t: number) {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
}
function hash(i: number, j: number) {
  let n = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801);
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}
function noise(x: number, z: number) {
  const i = floor(x),
    j = floor(z);
  const tx = smooth(x - i),
    tz = smooth(z - j);
  return (
    (1 - tz) * ((1 - tx) * hash(i, j) + tx * hash(i + 1, j)) +
    tz * ((1 - tx) * hash(i, j + 1) + tx * hash(i + 1, j + 1))
  );
}
export function river(z: number) {
  return 120 * sin(z / 560) - 42 * sin(z / 184) + 22 * cos(z / 83);
}
export function elevation(x: number, z: number) {
  const side = abs(x - river(z));
  const d = side - (48 + 12 * cos(z / 65) + 19 * noise(z / 72, 44));
  const rock =
    noise(x / 135, z / 125) * 0.6 +
    noise(x / 55, z / 60) * 0.23 +
    noise(x / 24, z / 29) * 0.12 +
    noise(x / 12, z / 11) * 0.05;
  const escarpment = smooth((d - 18) / 125) * smooth((rock - 0.34) * 4.8);
  const bench = smooth((rock - 0.52) * 16);
  return (
    -7 +
    smooth((d + 27) / 33) * 10 +
    smooth(d / 65) * rock * 24 +
    escarpment * (39 + 43 * bench + rock * 36) +
    smooth((d - 130) / 210) * (82 * rock) +
    3 * sin(x / 31 + z / 35)
  );
}

const sand = new T.Color(0xfed09a),
  ochre = new T.Color(0xc46f49),
  shade = new T.Color(0x553d65),
  grass = new T.Color(0x5a856e),
  pine = new T.Color(0x143d42),
  rim = new T.Color(0xffbb64);
const lin = (v: number) => Math.round(255 * clamp(v));

/** All levels use the same 12-segment edge polyline. No neighbour lookups or skirts. */
export function terrain(tile: WorldTile) {
  const { level } = tile,
    n = divisions[level],
    step = size / n,
    row = n + 1;
  const p = new Float32Array(vertexCount(level) * 3);
  const c = new Uint8Array(vertexCount(level) * 4);
  const indices = new Uint32Array(costs[level].triangles * 3);
  let k = 0,
    index = 0;
  const col = new T.Color();
  function vertex(x: number, y: number, z: number, light = 1) {
    p[k] = x;
    p[k + 1] = y;
    p[k + 2] = z;
    const channel = (k / 3) * 4;
    c[channel] = lin(col.r * light);
    c[channel + 1] = lin(col.g * light);
    c[channel + 2] = lin(col.b * light);
    c[channel + 3] = 255;
    k += 3;
  }
  const ox = tile.x * size,
    oz = tile.z * size;
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const x = ox + i * step,
        z = oz + j * step;
      let y = elevation(x, z);
      const stride = n / divisions[2];
      const edgeX = i === 0 || i === n,
        edgeZ = j === 0 || j === n;
      if (edgeX || edgeZ) {
        const offset = (edgeX ? j : i) % stride;
        if (offset) {
          const x0 = edgeX ? x : x - offset * step,
            z0 = edgeX ? z - offset * step : z;
          const a = elevation(x0, z0),
            b = elevation(edgeX ? x : x0 + stride * step, edgeX ? z0 + stride * step : z);
          y = a + ((b - a) * offset) / stride;
        }
      }
      vertex(i * step, y, j * step);
      if (i < n && j < n) {
        const a = j * row + i;
        indices[index++] = a;
        indices[index++] = a + row;
        indices[index++] = a + 1;
        indices[index++] = a + 1;
        indices[index++] = a + row;
        indices[index++] = a + row + 1;
      }
    }
  // Baked slope lighting and bands keep the mobile path at one draw per tile.
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const a = (j * row + i) * 3,
        x = ox + i * step,
        z = oz + j * step,
        y = p[a + 1];
      const dx =
        i === 0 || i === n ? (elevation(x + 5, z) - elevation(x - 5, z)) / 10 : (p[a + 4] - p[a - 2]) / (2 * step);
      const dz =
        j === 0 || j === n
          ? (elevation(x, z + 5) - elevation(x, z - 5)) / 10
          : (p[a + 3 * row + 1] - p[a - 3 * row + 1]) / (2 * step);
      const slope = Math.sqrt(1 + dx * dx + dz * dz);
      const sun = clamp((0.52 - dx * 0.87 + dz * 0.26) / slope);
      const plants = smooth((y - 2) / 7) * (1 - smooth((y - 14) / 21)) * smooth((1.4 - slope) * 3);
      col
        .copy(sand)
        .lerp(ochre, smooth((y - 5) / 30) * 0.9)
        .lerp(grass, plants);
      col.lerp(shade, 0.64 * (1 - sun));
      const strata = 0.89 + 0.08 * sin(y * 0.38 + sin(x / 44)) + 0.03 * cos(y * 1.17);
      col.multiplyScalar((0.49 + sun * 0.83) * strata);
      const channel = (a / 3) * 4;
      c[channel] = lin(col.r);
      c[channel + 1] = lin(col.g);
      c[channel + 2] = lin(col.b);
    }
  for (let i = 0; i < pines[level]; i++) {
    const seed = tile.x * 131 + 17 * i;
    const u = hash(seed, tile.z) * n,
      v = hash(seed + 6, tile.z) * n;
    const a = (floor(v) * row + floor(u)) * 3 + 1;
    const tx = u % 1,
      tz = v % 1;
    const y =
      tx + tz <= 1
        ? p[a] * (1 - tx - tz) + p[a + 3] * tx + p[a + row * 3] * tz
        : p[a + 3 + row * 3] * (tx + tz - 1) + p[a + 3] * (1 - tz) + p[a + row * 3] * (1 - tx);
    const alive = y > 2 && y < 38;
    const r = alive ? 1.8 + hash(seed + 3, tile.z) * 2 : 0;
    const x = u * step,
      z = v * step;
    for (let layer = 0; layer < 3; layer++) {
      const start = k / 3;
      const base = y - 1 + layer * r * 0.91,
        w = r * (1 - layer * 0.19);
      col.copy(pine).multiplyScalar(0.55);
      vertex(x - w, base, z);
      vertex(x, base, z + w);
      col.copy(pine).lerp(grass, 0.24);
      vertex(x + w, base, z);
      vertex(x, base, z - w);
      col.lerp(rim, 0.28);
      vertex(x, base + 2.09 * r, z);
      for (let q = 0; q < 4; q++) {
        indices[index++] = start + q;
        indices[index++] = start + ((q + 1) % 4);
        indices[index++] = start + 4;
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setAttribute('color', new T.BufferAttribute(c, 4, true));
  g.setIndex(new T.BufferAttribute(indices, 1));
  g.computeBoundingSphere();
  return g;
}
