/**
 * Raised kerb stones along the edge of a street: a face, a worn round edge and a top, laid along any lines a game has.
 * They drop flush where a line says so (crossings, driveways), taper off at open ends, and carry a paint colour.
 * All in one draw, culled and simplified by squares of the map.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, fwidth, mix, positionWorld, smoothstep, vec4 } from 'three/tsl';
import { allAtOnce, type Steps } from '../core/steps';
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

/** A list of numbers that grows, a few at a time. */
class Growing<A extends Float32Array | Uint32Array> {
  length = 0;
  constructor(private data: A) {}
  /** Room for `n` more: write them from the index it gives. */
  more(n: number): number {
    const at = this.length;
    this.length += n;
    if (this.length > this.data.length) {
      const wider = new (this.data.constructor as new (n: number) => A)(Math.max(this.length, this.data.length * 2));
      wider.set(this.data);
      this.data = wider;
    }
    return at;
  }
  get array(): A { return this.data; }
  get used(): A { return this.data.subarray(0, this.length) as A; }
}
const floats = () => new Growing(new Float32Array(1536));
const indices = () => new Growing(new Uint32Array(768));

interface Square {
  pos: Growing<Float32Array>;
  nrm: Growing<Float32Array>;
  col: Growing<Float32Array>;
  along: Growing<Float32Array>;
  idx: Growing<Uint32Array>;
  far: Growing<Uint32Array>;
  box: THREE.Box3;
}

function quad(idx: Growing<Uint32Array>, side: 1 | -1, a0: number, a1: number, b0: number, b1: number): void {
  const at = idx.more(6), d = idx.array;
  d[at] = a0;
  d[at + 1] = side > 0 ? a1 : b0;
  d[at + 2] = side > 0 ? b0 : a1;
  d[at + 3] = a1;
  d[at + 4] = side > 0 ? b1 : b0;
  d[at + 5] = side > 0 ? b0 : b1;
}

function* buildSquares(lines: readonly KerbLine[], options: KerbOptions): Steps<Square[]> {
  const { pavement = 0.07, rise = 0.07, paint, chunk = 64 } = options;
  const stone = new THREE.Color(0xd6d2c6);
  const colour = new THREE.Color();
  const squares = new Map<number, Square>();
  let since = 0;

  for (const { points, side } of lines) {
    if (points.length < 2) continue;
    if ((since += points.length) > 200) {
      since = 0;
      yield 'kerb stones';
    }
    let along = 0;
    // Mitred outward normals (toward the pavement) at each point.
    const out = new Float64Array(points.length * 2);
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      out[i * 2] = (-(b.z - a.z) / d) * side;
      out[i * 2 + 1] = ((b.x - a.x) / d) * side;
    }
    // The stretch a far quad stands for: its square and colour, its first point and that segment's first vertex.
    let run: { g: Square; paint: number; from: number; first: number; last: number; to: number } | null = null;
    const endRun = () => {
      if (!run) return;
      const { g, first, last } = run;
      quad(g.far, side, first, first + 5, last + 2, last + 7);
      quad(g.far, side, first + 8, first + 9, last + 10, last + 11);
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
      const key = Math.floor(mx / chunk) * 0x100000 + Math.floor(mz / chunk);
      let g = squares.get(key);
      if (!g) squares.set(key, (g = { pos: floats(), nrm: floats(), col: floats(), along: floats(), idx: indices(), far: indices(), box: new THREE.Box3() }));
      const painted = paint?.(mx, mz) ?? null;
      if (painted === null) colour.copy(stone);
      else colour.set(painted);
      const first = g.pos.length / 3;
      const { min, max } = g.box;
      for (let k = 1; k < PROFILE.length; k++) {
        const o0 = PROFILE[k - 1][0], h0 = PROFILE[k - 1][1], o1 = PROFILE[k][0], h1 = PROFILE[k][1];
        const base = g.pos.length / 3;
        let at = g.pos.more(12), st = g.along.more(8);
        g.nrm.more(12);
        g.col.more(12);
        const pos = g.pos.array, nrm = g.nrm.array, col = g.col.array, lengths = g.along.array;
        for (let end = 0; end < 2; end++) {
          const p = end ? b : a, n0 = out[(i - 1 + end) * 2], n1 = out[(i - 1 + end) * 2 + 1], s = end ? along + length : along;
          const up = rise * (1 - (p.drop ?? 0));
          const y0 = h0 === -1 ? 0 : pavement + 0.004 + up * h0, y1 = h1 === -1 ? 0 : pavement + 0.004 + up * h1;
          const dy = y1 - y0;
          const d = Math.hypot(dy, o1 - o0);
          for (let edge = 0; edge < 2; edge++, at += 3, st += 2) {
            const o = edge ? o1 : o0, x = p.x + n0 * o, y = edge ? y1 : y0, z = p.z + n1 * o;
            pos[at] = x; pos[at + 1] = y; pos[at + 2] = z;
            if (x < min.x) min.x = x;
            if (y < min.y) min.y = y;
            if (z < min.z) min.z = z;
            if (x > max.x) max.x = x;
            if (y > max.y) max.y = y;
            if (z > max.z) max.z = z;
            nrm[at] = (-n0 * dy) / d; nrm[at + 1] = (o1 - o0) / d; nrm[at + 2] = (-n1 * dy) / d;
            col[at] = colour.r; col[at + 1] = colour.g; col[at + 2] = colour.b;
            lengths[st] = s; lengths[st + 1] = k;
          }
        }
        quad(g.idx, side, base, base + 1, base + 2, base + 3);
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

function packNormal(nrm: Float32Array): Int8Array {
  const count = nrm.length / 3;
  const out = new Int8Array(count * 4);
  for (let i = 0, s = 0, d = 0; i < count; i++, s += 3, d += 4) {
    out[d] = Math.max(-127, Math.min(127, Math.round(nrm[s] * 127)));
    out[d + 1] = Math.max(-127, Math.min(127, Math.round(nrm[s + 1] * 127)));
    out[d + 2] = Math.max(-127, Math.min(127, Math.round(nrm[s + 2] * 127)));
  }
  return out;
}

function packColor(col: Float32Array): Uint8Array {
  const count = col.length / 3;
  const out = new Uint8Array(count * 4);
  for (let i = 0, s = 0, d = 0; i < count; i++, s += 3, d += 4) {
    out[d] = Math.max(0, Math.min(255, Math.round(col[s] * 255)));
    out[d + 1] = Math.max(0, Math.min(255, Math.round(col[s + 1] * 255)));
    out[d + 2] = Math.max(0, Math.min(255, Math.round(col[s + 2] * 255)));
    out[d + 3] = 255;
  }
  return out;
}

function squareGeometry(pos: Float32Array, nrm: Float32Array, col: Float32Array, along: Float32Array): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(packNormal(nrm), 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(packColor(col), 4, true));
  geometry.setAttribute('aKerb', new THREE.BufferAttribute(along, 2));
  return geometry;
}

/** Kerb geometry, one per occupied square. Pure: no material and no scene. */
export function buildKerbGeometry(lines: readonly KerbLine[], options: KerbOptions = {}): THREE.BufferGeometry[] {
  return allAtOnce(buildSquares(lines, options)).map((g) => {
    const geometry = squareGeometry(g.pos.used.slice(), g.nrm.used.slice(), g.col.used.slice(), g.along.used.slice());
    geometry.setIndex([...g.idx.used]);
    geometry.computeBoundingSphere();
    return geometry;
  });
}

/** The same as one batch: the squares in view, those further than {@link FAR} by their plain shape. */
export function buildKerbBatch(lines: readonly KerbLine[], options: KerbOptions, material: THREE.Material): IndexBatch {
  return allAtOnce(kerbBatchSteps(lines, options, material));
}

function* kerbBatchSteps(lines: readonly KerbLine[], options: KerbOptions, material: THREE.Material): Steps<IndexBatch> {
  const squares = yield* buildSquares(lines, options);
  yield 'kerb stones';
  const vertices = squares.reduce((n, g) => n + g.pos.length / 3, 0);
  const pos = new Float32Array(vertices * 3), nrm = new Int8Array(vertices * 4), col = new Uint8Array(vertices * 4), along = new Float32Array(vertices * 2);
  const spheres = new Float32Array(squares.length * 4);
  const ranges = new Uint32Array(squares.length * 4);
  const index = new Uint32Array(squares.reduce((n, g) => n + g.idx.length + g.far.length, 0));
  const sphere = new THREE.Sphere();
  let at = 0, base = 0;
  for (const [i, g] of squares.entries()) {
    if (i % 16 === 15) yield 'kerb stones: one mesh';
    g.box.getBoundingSphere(sphere);
    spheres.set([sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius], i * 4);
    for (const [j, list] of [g.idx.used, g.far.used].entries()) {
      ranges.set([at, list.length], i * 4 + j * 2);
      for (let k = 0; k < list.length; k++) index[at++] = base + list[k];
    }
    pos.set(g.pos.used, base * 3);
    const sn = g.nrm.used, sc = g.col.used, vc = g.pos.length / 3;
    for (let v = 0, s = 0, d = base * 4; v < vc; v++, s += 3, d += 4) {
      nrm[d] = Math.max(-127, Math.min(127, Math.round(sn[s] * 127)));
      nrm[d + 1] = Math.max(-127, Math.min(127, Math.round(sn[s + 1] * 127)));
      nrm[d + 2] = Math.max(-127, Math.min(127, Math.round(sn[s + 2] * 127)));
      col[d] = Math.max(0, Math.min(255, Math.round(sc[s] * 255)));
      col[d + 1] = Math.max(0, Math.min(255, Math.round(sc[s + 1] * 255)));
      col[d + 2] = Math.max(0, Math.min(255, Math.round(sc[s + 2] * 255)));
      col[d + 3] = 255;
    }
    along.set(g.along.used, base * 2);
    base += vc;
  }
  yield 'kerb stones: one mesh';
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  geometry.setAttribute('aKerb', new THREE.BufferAttribute(along, 2));
  const batch = new IndexBatch(geometry, material, squares.reduce((n, g) => n + g.idx.length, 0), FAR);
  batch.setItems(squares.length, spheres, ranges, index);
  return batch;
}

/** Kerbs ready to add to a scene: stone joints, tyre scuffs and grime, lit by the street lamps like the pavement. */
export function createKerbs(lines: readonly KerbLine[], options: KerbOptions = {}): Kerbs {
  return allAtOnce(kerbSteps(lines, options));
}

export interface Kerbs {
  group: THREE.Group;
  /** For `pipeline.instanceCuller.follow`: only the kerbs in view, and far ones by their plain shape. */
  batch: IndexBatch;
  dispose(): void;
}

/** {@link createKerbs} in small steps. */
export function* kerbSteps(lines: readonly KerbLine[], options: KerbOptions = {}): Steps<Kerbs> {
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
  const batch = yield* kerbBatchSteps(lines, options, material);
  batch.mesh.name = 'kerb-stones';
  batch.mesh.receiveShadow = true;
  // Everything until a view culls it.
  batch.view(null, new THREE.Vector3());
  group.add(batch.mesh);
  return {
    group,
    batch,
    dispose() {
      group.removeFromParent();
      batch.dispose();
      material.dispose();
    },
  };
}
