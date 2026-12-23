/**
 * Raised kerb stones along the edge of a street: a face, a worn round edge and a top, laid along any lines a game has.
 * They drop flush where a line says so (crossings, driveways), taper off at open ends, and carry a paint colour.
 * All in one draw, culled and simplified by squares of the map.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, fwidth, mix, positionWorld, smoothstep, vec4 } from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';
import { addWorldLight, worldNoise } from './worldLight';
import { IndexBatch } from './indexBatch';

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

/** From this far away a kerb is drawn as its face and top alone, round corners by fewer steps, m. */
const FAR = 45;
/** How far a far kerb may leave the line it stands for, m, and how much of its height. */
const FAR_OFF = 0.1;
const FAR_DROP = 0.15;

interface Square { pos: number[]; nrm: number[]; col: number[]; along: number[]; idx: number[]; far: number[] }

function buildSquares(lines: readonly KerbLine[], options: KerbOptions): Square[] {
  const { pavement = 0.07, rise = 0.07, paint, chunk = 64 } = options;
  const stone = new THREE.Color(0xd6d2c6);
  const colour = new THREE.Color();
  const squares = new Map<string, Square>();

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
    const quad = (idx: number[], a0: number, a1: number, b0: number, b1: number) => {
      if (side > 0) idx.push(a0, a1, b0, a1, b1, b0);
      else idx.push(a0, b0, a1, a1, b0, b1);
    };
    // The stretch a far quad stands for: its square and colour, its first point and that segment's first vertex.
    let run: { g: Square; paint: number; from: number; first: number; last: number; to: number } | null = null;
    const endRun = () => {
      if (!run) return;
      const { g, first, last } = run;
      quad(g.far, first, first + 5, last + 2, last + 7);
      quad(g.far, first + 8, first + 9, last + 10, last + 11);
      run = null;
    };
    /** Can one straight stretch stand for the points `from` … `to`? */
    const straight = (from: number, to: number): boolean => {
      const a = points[from];
      const b = points[to];
      const dx = b.x - a.x, dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 1e-8) return false;
      for (let i = from + 1; i < to; i++) {
        const p = points[i];
        const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / d2;
        if (t < 0 || t > 1 || Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t) > FAR_OFF) return false;
        if (Math.abs((a.drop ?? 0) * (1 - t) + (b.drop ?? 0) * t - (p.drop ?? 0)) > FAR_DROP) return false;
      }
      return true;
    };
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 1e-4) continue;
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const key = Math.floor(mx / chunk) + ',' + Math.floor(mz / chunk);
      let g = squares.get(key);
      if (!g) squares.set(key, (g = { pos: [], nrm: [], col: [], along: [], idx: [], far: [] }));
      const painted = paint?.(mx, mz) ?? null;
      if (painted === null) colour.copy(stone);
      else colour.set(painted);
      const first = g.pos.length / 3;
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
        quad(g.idx, base, base + 1, base + 2, base + 3);
      }
      const hex = colour.getHex();
      if (run && run.g === g && run.paint === hex && run.to === i - 1 && straight(run.from, i)) {
        run.last = first;
        run.to = i;
      } else {
        endRun();
        run = { g, paint: hex, from: i - 1, first, last: first, to: i };
      }
      along += length;
    }
    endRun();
  }
  return [...squares.values()];
}

function squareGeometry(g: Omit<Square, 'idx' | 'far'>): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(g.nrm, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
  geometry.setAttribute('aKerb', new THREE.Float32BufferAttribute(g.along, 2));
  return geometry;
}

/** Kerb geometry, one per occupied square. Pure: no material and no scene. */
export function buildKerbGeometry(lines: readonly KerbLine[], options: KerbOptions = {}): THREE.BufferGeometry[] {
  return buildSquares(lines, options).map((g) => {
    const geometry = squareGeometry(g);
    geometry.setIndex(g.idx);
    geometry.computeBoundingSphere();
    return geometry;
  });
}

/** The same as one batch: the squares in view, those further than {@link FAR} by their plain shape. */
export function buildKerbBatch(lines: readonly KerbLine[], options: KerbOptions, material: THREE.Material): IndexBatch {
  const squares = buildSquares(lines, options);
  const all: Omit<Square, 'idx' | 'far'> = { pos: [], nrm: [], col: [], along: [] };
  const spheres = new Float32Array(squares.length * 4);
  const ranges = new Uint32Array(squares.length * 4);
  const index = new Uint32Array(squares.reduce((n, g) => n + g.idx.length + g.far.length, 0));
  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();
  let at = 0;
  squares.forEach((g, i) => {
    box.setFromArray(g.pos).getBoundingSphere(sphere);
    spheres.set([sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius], i * 4);
    const base = all.pos.length / 3;
    for (const [j, list] of [g.idx, g.far].entries()) {
      ranges.set([at, list.length], i * 4 + j * 2);
      for (const v of list) index[at++] = base + v;
    }
    for (const name of ['pos', 'nrm', 'col', 'along'] as const) for (const v of g[name]) all[name].push(v);
  });
  const batch = new IndexBatch(squareGeometry(all), material, squares.reduce((n, g) => n + g.idx.length, 0), FAR);
  batch.setItems(squares.length, spheres, ranges, index);
  return batch;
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
  const batch = buildKerbBatch(lines, options, material);
  batch.mesh.name = 'kerb-stones';
  batch.mesh.receiveShadow = true;
  // Everything until a view culls it.
  batch.view(null, new THREE.Vector3());
  group.add(batch.mesh);
  return {
    group,
    /** For `pipeline.instanceCuller.follow`: only the kerbs in view, and far ones by their plain shape. */
    batch,
    dispose() {
      group.removeFromParent();
      batch.dispose();
      material.dispose();
    },
  };
}
