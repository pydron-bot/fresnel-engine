/**
 * Low Key's beach and sea as the original draws them (6.8.0, look parity; `render/island/islandGround.ts`):
 * - the coast is the map's land outline: the beach (its `sand` shape) is sand only where it is on land, and the sea
 *   covers the rest of it, shallow over the sand;
 * - dry sand `srgb(0.93, 0.84, 0.6)` rippled by the wind, darker wet sand along the waterline (the port drew the whole
 *   sand shape out over the sea, in the paving's tiles);
 * - the water's colour by how far out it is: the sandy bottom through the shallows (reds absorbed first, so it turns
 *   turquoise), `srgb(0.1, 0.6, 0.66)` turquoise, deepening to `srgb(0.03, 0.22, 0.45)` past the reef line (30–70 m).
 * The coast distance is a small texture baked at load (signed, m); the sand is one merged mesh. Pure data in, two
 * materials out; no draw is added (the sand replaces the builder's sand mesh, the sea keeps its plane).
 */
import * as THREE from 'three/webgpu';
import { exp, float, Fn, mix, mx_noise_float, positionWorld, sin, smoothstep, texture, vec2, vec3, vec4, dot } from 'three/tsl';
import { pointInPolygon } from '../../src/index';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Pt = readonly [number, number];

/** Texel size of the coast distance, m, and the range it holds (+ inland, − at sea), m. */
const CELL = 4;
const NEAR = 24;
const FAR = -96;
/** Sand cells, m (merged into runs along x). */
const SAND_CELL = 1.5;

const srgb = (r: number, g: number, b: number) => vec3(r ** 2.2, g ** 2.2, b ** 2.2);

/** Distance from (x, z) to the polygon's outline. */
function edgeDistance(poly: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    best = Math.min(best, ex * ex + ez * ez);
  }
  return Math.sqrt(best);
}

export interface IslandShore {
  /** The beach (sand on land), to add to the scene in place of the builder's sand mesh. */
  readonly sand: THREE.Mesh;
  /** The sea's material, for the builder's sea plane. */
  readonly seaMaterial: THREE.MeshStandardNodeMaterial;
  /** Signed coast distance at (x, z), m (+ on land), as baked. */
  coastAt(x: number, z: number): number;
  dispose(): void;
}

/** Build the shore for a map with a `land` and a `sand` shape (null for any other). */
export function buildIslandShore(surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt[] }>): IslandShore | null {
  const land = surfaces.find((s) => s.kind === 'land')?.poly;
  const beach = surfaces.find((s) => s.kind === 'sand')?.poly;
  if (!land || !beach) return null;

  // The coast distance, baked over the land's box and a margin out to sea.
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of land) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const margin = -FAR + CELL * 2;
  minX -= margin; minZ -= margin; maxX += margin; maxZ += margin;
  const cols = Math.ceil((maxX - minX) / CELL);
  const rows = Math.ceil((maxZ - minZ) / CELL);
  const data = new Uint8Array(cols * rows * 4);
  const coast = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = minX + (c + 0.5) * CELL;
      const z = minZ + (r + 0.5) * CELL;
      const d = edgeDistance(land, x, z) * (pointInPolygon(land as [number, number][], x, z) ? 1 : -1);
      coast[r * cols + c] = d;
      const v = Math.round(((Math.min(NEAR, Math.max(FAR, d)) - FAR) / (NEAR - FAR)) * 255);
      data.set([v, v, v, 255], (r * cols + c) * 4);
    }
  }
  const coastTex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  coastTex.minFilter = coastTex.magFilter = THREE.LinearFilter;
  coastTex.wrapS = coastTex.wrapT = THREE.ClampToEdgeWrapping;
  coastTex.needsUpdate = true;
  const coastNode = Fn(() => {
    const uv = vec2(positionWorld.x.sub(minX).div(cols * CELL), positionWorld.z.sub(minZ).div(rows * CELL));
    return texture(coastTex, uv).r.mul(NEAR - FAR).add(FAR);
  });

  // The beach: the sand shape's cells that are on land, merged into runs along x.
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const [x, z] of beach) {
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x);
    bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const quad = (x0: number, x1: number, z0: number, z1: number) => {
    const k = pos.length / 3;
    pos.push(x0, 0.015, z0, x1, 0.015, z0, x1, 0.015, z1, x0, 0.015, z1);
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  };
  for (let z = bz0; z < bz1; z += SAND_CELL) {
    let from: number | null = null;
    const zc = z + SAND_CELL / 2;
    for (let x = bx0; x <= bx1 + SAND_CELL; x += SAND_CELL) {
      const xc = x + SAND_CELL / 2;
      const on = x <= bx1 && pointInPolygon(beach as [number, number][], xc, zc) && pointInPolygon(land as [number, number][], xc, zc);
      if (on && from === null) from = x;
      else if (!on && from !== null) {
        quad(from, x, z, z + SAND_CELL);
        from = null;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const sandMat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  sandMat.name = 'curbside-island-sand';
  sandMat.colorNode = Fn(() => {
    const w = positionWorld.xz as N;
    const n = mx_noise_float(vec3(w.mul(1.7), 0)).mul(0.5).add(0.5) as N;
    const ripple = sin(dot(w, vec2(0.83, 0.55)).mul(4).add(mx_noise_float(vec3(w.mul(0.35), 3)).mul(6))).mul(0.5).add(0.5) as N;
    const dry = srgb(0.93, 0.84, 0.6).mul(float(0.93).add(n.mul(0.07)).add(ripple.mul(0.03)));
    // Wet below the waves' reach (about 4 m up the beach), a darker band at the waterline.
    const wet = float(1).sub(smoothstep(3.2, 4.8, coastNode() as N));
    return vec4(mix(dry, srgb(0.76, 0.66, 0.47), wet.mul(0.75)), 1);
  })();
  const sand = new THREE.Mesh(geo, sandMat);
  sand.name = 'curbside-island-sand';
  sand.receiveShadow = true;

  const seaMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0 });
  seaMaterial.name = 'curbside-island-sea';
  seaMaterial.colorNode = Fn(() => {
    const off = (coastNode() as N).negate();
    // A rough depth: the shelf slopes off gently, then drops away past the reef line.
    const d = off.max(0).mul(0.18).add(smoothstep(30, 65, off).mul(14));
    const bottom = srgb(0.86, 0.78, 0.58);
    const through = exp(d.negate().mul(vec3(1.1, 0.3, 0.22)));
    const deep = mix(srgb(0.1, 0.6, 0.66), srgb(0.03, 0.22, 0.45), smoothstep(30, 70, off));
    const w = positionWorld.xz as N;
    const waves = mx_noise_float(vec3(w.mul(0.3), 7)).mul(0.5).add(0.5) as N;
    return vec4(bottom.mul(through).add(deep.mul(float(1).sub(through))).mul(float(0.93).add(waves.mul(0.12))), 1);
  })();

  return {
    sand,
    seaMaterial,
    coastAt(x, z) {
      const c = Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / CELL)));
      const r = Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / CELL)));
      return coast[r * cols + c];
    },
    dispose() {
      sand.removeFromParent();
      geo.dispose();
      sandMat.dispose();
      seaMaterial.dispose();
      coastTex.dispose();
    },
  };
}
