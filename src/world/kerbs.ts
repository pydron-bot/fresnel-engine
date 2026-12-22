/**
 * Raised kerb stones along the edge of a street: a face, a worn round edge and a top, laid along any lines a game has.
 * They drop flush where a line says so (crossings, driveways), taper off at open ends, and carry a paint colour.
 * One merged geometry per square of the map, so distant kerbs are culled with their square.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, fwidth, mix, positionWorld, smoothstep, vec4 } from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';
import { addWorldLight, worldNoise } from './worldLight';

export interface KerbPoint {
  x: number;
  z: number;
  /** 0 a full kerb, 1 flush with the pavement. Default 0. */
  drop?: number;
}

export interface KerbLine {
  points: readonly KerbPoint[];
  /** The pavement's side, walking along the points: 1 on the right (−z when walking to +x is left), −1 on the left. */
  side: 1 | -1;
}

export interface KerbOptions {
  /** The pavement's height over the road's ground, m. */
  pavement?: number;
  /** The stone's top over the pavement, m. */
  rise?: number;
  /** Paint at a place (a fire hydrant's red, a bus stop's yellow), or null for bare stone. */
  paint?: (x: number, z: number) => THREE.ColorRepresentation | null;
  /** Squares the kerbs are split into for culling, m. */
  chunk?: number;
}

/** Across the stone from the road: offset m, share of the rise over the pavement (−1: down on the road). */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, -1],
  [0.004, 0.72],
  [0.035, 1],
  [0.2, 1],
  [0.235, -0.05],
];

/** Kerb geometry, one per occupied square. Pure: no material and no scene. */
export function buildKerbGeometry(lines: readonly KerbLine[], options: KerbOptions = {}): THREE.BufferGeometry[] {
  const { pavement = 0.07, rise = 0.07, paint, chunk = 192 } = options;
  const stone = new THREE.Color(0xd6d2c6);
  const colour = new THREE.Color();
  const squares = new Map<string, { pos: number[]; nrm: number[]; col: number[]; along: number[]; idx: number[] }>();

  for (const { points, side } of lines) {
    if (points.length < 2) continue;
    let along = 0;
    // Mitred outward normals (toward the pavement) at each point.
    const out = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [(-(b.z - a.z) / d) * side, ((b.x - a.x) / d) * side] as const;
    });
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 1e-4) continue;
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const key = Math.floor(mx / chunk) + ',' + Math.floor(mz / chunk);
      let g = squares.get(key);
      if (!g) squares.set(key, (g = { pos: [], nrm: [], col: [], along: [], idx: [] }));
      const painted = paint?.(mx, mz) ?? null;
      if (painted === null) colour.copy(stone);
      else colour.set(painted);
      for (let k = 1; k < PROFILE.length; k++) {
        const [o0, h0] = PROFILE[k - 1];
        const [o1, h1] = PROFILE[k];
        const base = g.pos.length / 3;
        for (const [p, n, s] of [[a, out[i - 1], along], [b, out[i], along + length]] as const) {
          const up = rise * (1 - (p.drop ?? 0));
          const y = (h: number) => (h === -1 ? 0 : pavement + 0.004 + up * h);
          const dy = y(h1) - y(h0);
          const d = Math.hypot(dy, o1 - o0);
          for (const [o, h] of [[o0, h0], [o1, h1]]) {
            g.pos.push(p.x + n[0] * o, y(h), p.z + n[1] * o);
            g.nrm.push((-n[0] * dy) / d, (o1 - o0) / d, (-n[1] * dy) / d);
            g.col.push(colour.r, colour.g, colour.b);
            g.along.push(s, k);
          }
        }
        if (side > 0) g.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        else g.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
      along += length;
    }
  }
  return [...squares.values()].map((g) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(g.nrm, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
    geometry.setAttribute('aKerb', new THREE.Float32BufferAttribute(g.along, 2));
    geometry.setIndex(g.idx);
    geometry.computeBoundingSphere();
    return geometry;
  });
}

/** Kerbs ready to add to a scene: stone joints, tyre scuffs and grime, lit by the street lamps like the pavement. */
export function createKerbs(lines: readonly KerbLine[], options: KerbOptions = {}) {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  material.name = 'fe-kerb';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const at = attribute('aKerb', 'vec2') as any;
  fx(material).add({
    id: 'kerb-stone',
    slots: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      color: (p: any) => {
        const s = at.x.div(1.2);
        const w = fwidth(s);
        const joint = float(1).sub(smoothstep(0.006, float(0.012).add(w), float(0.5).sub(fract(s).sub(0.5).abs())));
        const grime = worldNoise(positionWorld.xz.mul(1.7));
        const face = float(1).sub(smoothstep(1.2, 2.2, at.y));
        const dirt = mix(float(0.93), float(0.62), face).add(grime.mul(0.16));
        const fade = float(1).sub(smoothstep(0.04, 0.2, w));
        return vec4(p.rgb.mul(dirt).mul(float(1).sub(joint.mul(fade).mul(0.42))), p.a);
      },
    },
  });
  addWorldLight(material);
  const group = new THREE.Group();
  group.name = 'kerbs';
  const geometries = buildKerbGeometry(lines, options);
  for (const geometry of geometries) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'kerb-stones';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return {
    group,
    dispose() {
      group.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
    },
  };
}
