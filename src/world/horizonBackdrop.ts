/**
 * A landscape backdrop for low cameras (v6.6.2): one ring of rolling hills (or a far shoreline, or snowy ridges)
 * round a map, past its edge, that the distance fog fades into the sky. A first-person, hood or chase view at the
 * edge of a map then looks out over land continuing into the distance instead of a cut-off or a ring of box towers.
 *
 * One mesh, one draw, a few thousand triangles: vertex-coloured (`low` at the foot, `high` on the tops, `peak` above
 * `peakFrom` m: snow), lit and fogged like the world, casting and receiving no shadows. Pure geometry: `ringHeight`
 * is the profile, unit-tested.
 */
import * as THREE from 'three/webgpu';

export interface HorizonBackdropOptions {
  /** Centre of the map, m. */
  cx: number;
  cz: number;
  /**
   * The map's half extents, m: the ring follows its rounded rectangle (a superellipse, so a long map isn't ringed
   * by hills a kilometre off its short sides). 0 / 0: a circle round the centre.
   */
  halfX?: number;
  halfZ?: number;
  /** Where the hills start (their foot, at `base` height) past that edge, and how wide the ring is, m. */
  gap: number;
  width: number;
  /** Tallest hill top, m above the foot. */
  height: number;
  /** Height of the foot (sea level / the ground just past the map), m. */
  base?: number;
  /** Colours (sRGB hex): the foot, the tops, and above `peakFrom` m. */
  low: number;
  high: number;
  peak?: number;
  peakFrom?: number;
  /** Around × across segments (default 160 × 10). */
  segments?: number;
  rings?: number;
  /** Seed of the hill shapes. */
  seed?: number;
}

/**
 * Height of the backdrop at angle `a` (rad) and `t` across the ring (0 inner .. 1 outer): rises from the foot over
 * the first eighth, rolling hills of a few overlapping waves round the ring, easing down toward the outer edge so it
 * never ends in a wall. 0..`height`.
 */
/** Distance from the centre to a superellipse (exponent 4) of half extents `hx`, `hz` toward angle `a`, m. */
export function edgeRadius(a: number, hx: number, hz: number): number {
  if (hx <= 0 || hz <= 0) return 0;
  const c = Math.abs(Math.cos(a)) / hx;
  const s = Math.abs(Math.sin(a)) / hz;
  return 1 / Math.pow(c ** 4 + s ** 4, 0.25);
}

export function ringHeight(a: number, t: number, height: number, seed = 1): number {
  const s = seed * 1.618;
  const waves =
    0.55 +
    0.22 * Math.sin(a * 5 + s) +
    0.14 * Math.sin(a * 11 + s * 2.3 + t * 2.1) +
    0.09 * Math.sin(a * 23 + s * 4.1 - t * 3.7);
  const rise = Math.min(1, t / 0.12);
  const ease = rise * rise * (3 - 2 * rise);
  const fall = t > 0.55 ? 1 - ((t - 0.55) / 0.45) * 0.65 : 1;
  return Math.max(0, height * Math.min(1, waves) * ease * fall);
}

/** Build the backdrop ring (add it to the scene; dispose its geometry and material with it). */
export function createHorizonBackdrop(o: HorizonBackdropOptions): THREE.Mesh {
  const seg = Math.max(16, Math.round(o.segments ?? 160));
  const rings = Math.max(2, Math.round(o.rings ?? 10));
  const base = o.base ?? 0;
  const low = new THREE.Color(o.low);
  const high = new THREE.Color(o.high);
  const peak = o.peak !== undefined ? new THREE.Color(o.peak) : null;
  const peakFrom = o.peakFrom ?? Infinity;
  const pos = new Float32Array((seg + 1) * (rings + 1) * 3);
  const col = new Float32Array((seg + 1) * (rings + 1) * 3);
  const c = new THREE.Color();
  let v = 0;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const r0 = edgeRadius(a, o.halfX ?? 0, o.halfZ ?? 0) + o.gap;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      // Rings closer together near the foot, where the hills rise.
      const r = r0 + o.width * t * t;
      const h = ringHeight(a, t, o.height, o.seed ?? 1);
      pos[v * 3] = o.cx + Math.cos(a) * r;
      pos[v * 3 + 1] = base + h;
      pos[v * 3 + 2] = o.cz + Math.sin(a) * r;
      c.copy(low).lerp(high, Math.min(1, h / Math.max(1e-3, o.height * 0.7)));
      if (peak && h > peakFrom) c.copy(peak);
      col[v * 3] = c.r;
      col[v * 3 + 1] = c.g;
      col[v * 3 + 2] = c.b;
      v++;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rings; j++) {
      const k = i * (rings + 1) + j;
      const n = k + rings + 1;
      index.push(k, n, k + 1, k + 1, n, n + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  mat.name = 'horizon-backdrop';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'horizon-backdrop';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
