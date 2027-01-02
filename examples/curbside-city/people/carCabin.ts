/**
 * A car with its front door's place really open (`openCabin`): a copy of its model with the door cut out of the closed
 * shell, and the lower half of the cabin behind it: floor, seats, the dashboard's foot and the wheel. Whoever gets in
 * is seen going down into the seat. Same buffers as the model's, so the car's own material draws it as it is.
 */
import * as THREE from 'three/webgpu';
import { CAR_PART_KIND } from '../../../src/assets/vehicleGlb';
import type { DoorPlace } from './carDoor';

/** A four-sided piece of the opening, seen from beside the car: height, length, height, length … in order round it. */
export type Piece = readonly number[];

// As dark as it is in there: daylight on them makes up the rest.
const FLOOR = [0.008, 0.008, 0.01] as const, WALL = [0.014, 0.015, 0.018] as const, SEAT = [0.03, 0.055, 0.095] as const, EDGE = [0.06, 0.08, 0.12] as const, DASH = [0.01, 0.01, 0.012] as const, RIM = [0.004, 0.004, 0.005] as const;

/** A polygon (corners of any count of numbers) cut in two by how far each corner is over a line: what is under it, and what is over it. */
function split(poly: number[][], far: readonly number[]): [under: number[][], over: number[][]] {
  const under: number[][] = [], over: number[][] = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length, a = far[i], b = far[j];
    if (a <= 0) under.push(poly[i]);
    if (a >= 0) over.push(poly[i]);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const k = a / (a - b), cut = poly[i].map((v, c) => v + (poly[j][c] - v) * k);
      under.push(cut);
      over.push(cut);
    }
  }
  return [under, over];
}

/** What of a polygon (height at 1 and length at 2) is outside a convex piece. */
function outside(poly: number[][], piece: Piece, turn: number, into: number[][][]): void {
  let rest = poly;
  for (let e = 0; e < 4 && rest.length > 2; e++) {
    const ay = piece[e * 2], az = piece[e * 2 + 1], f = ((e + 1) % 4) * 2, by = piece[f] - ay, bz = piece[f + 1] - az;
    if (Math.abs(by) + Math.abs(bz) < 1e-9) continue;
    const [out, within] = split(rest, rest.map((p) => turn * (bz * (p[1] - ay) - by * (p[2] - az))));
    if (out.length > 2) into.push(out);
    rest = within;
  }
}

export function openCabin(from: THREE.BufferGeometry, d: DoorPlace, hole: readonly Piece[]): THREE.BufferGeometry {
  const names = Object.keys(from.attributes), read = names.map((k) => from.getAttribute(k)), sizes = read.map((a) => a.itemSize), wide = sizes.reduce((a, b) => a + b, 0);
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0)), count = from.getAttribute('position').count;
  if (names[0] !== 'position') throw new Error('a car’s model begins with its positions');
  const flat = read.map((a) => (a instanceof THREE.InterleavedBufferAttribute ? { of: a.data, array: a.data.array, step: a.data.stride, off: a.offset } : { of: a, array: a.array, step: a.itemSize, off: 0 }));
  const first = (v: number): number[] => {
    const o = new Array<number>(wide);
    flat.forEach((f, i) => { for (let c = 0; c < sizes[i]; c++) o[starts[i] + c] = f.array[v * f.step + f.off + c]; });
    return o;
  };
  const area = (q: Piece): number => { let s = 0; for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; s += q[e * 2 + 1] * q[f * 2] - q[f * 2 + 1] * q[e * 2]; } return s; };
  const turns = hole.map((q) => Math.sign(area(q)) || 1);
  const all: number[] = [], put = (v: readonly number[]): void => { for (const x of v) all.push(x); };
  /** What stays as it is, from one corner to another: nearly all of the car. */
  const stays: number[] = [];
  const own = (k: string): { array: ArrayLike<number>; step: number; off: number } => flat[names.indexOf(k)], at0 = own('position'), kinds = own('aPartKind'), looks = own('aPartColor'), hub = own('aWheelPivot');
  let tray = false;
  const whole = (t: number): boolean => {
    let in0 = Infinity, in1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let v = t; v < t + 3; v++) {
      const o = v * at0.step + at0.off, x = at0.array[o] * d.side, y = at0.array[o + 1], z = at0.array[o + 2];
      if (x < in0) in0 = x;
      if (x > in1) in1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    // Level with the windows' edge the model is shut from side to side: whoever gets in would go through that.
    tray = y1 - y0 < 0.03 && y0 > d.belt - 0.12 && y1 < d.belt + 0.03 && in0 < 0.05 && in1 > d.out * 0.5 && z1 > d.rear && z0 < d.front;
    if (tray) return false;
    if (y1 <= d.bottom || y0 >= d.top || z1 <= d.rear - 0.1 || z0 >= d.front + 0.1 || in0 < d.out * 0.25) return true;
    // The side itself and the ledge within it; the seats, the roof, the wheels and the other side stay as they are.
    const shell = kinds.array[t * kinds.step + kinds.off] !== CAR_PART_KIND.other || looks.array[t * looks.step + looks.off] < 0.005;
    return hub.array[t * hub.step + hub.off + 2] !== 0 || (!shell && in0 < d.out * 0.6);
  };
  for (let t = 0; t + 2 < count; t += 3) {
    if (whole(t)) {
      if (stays[stays.length - 1] === t) stays[stays.length - 1] = t + 3;
      else stays.push(t, t + 3);
      continue;
    }
    const tri = [first(t), first(t + 1), first(t + 2)];
    if (tray) {
      // It stays behind the seat, ahead of the door, and on the other side.
      let rest: number[][] = tri;
      for (const far of [(p: number[]) => p[2] - d.rear, (p: number[]) => d.front - p[2], (p: number[]) => p[0] * d.side - 0.06]) {
        const [keep, over] = split(rest, rest.map(far));
        for (let i = 1; i + 1 < keep.length; i++) { put(keep[0]); put(keep[i]); put(keep[i + 1]); }
        rest = over;
        if (rest.length < 3) break;
      }
      continue;
    }
    const ys = tri.map((p) => p[1]), zs = tri.map((p) => p[2]), y0 = Math.min(...ys), y1 = Math.max(...ys), z0 = Math.min(...zs), z1 = Math.max(...zs);
    let polys: number[][][] = [tri];
    for (let h = 0; h < hole.length; h++) {
      const q = hole[h], low = Math.min(q[0], q[2], q[4], q[6]), high = Math.max(q[0], q[2], q[4], q[6]), back = Math.min(q[1], q[3], q[5], q[7]), ahead = Math.max(q[1], q[3], q[5], q[7]);
      if (low >= y1 || high <= y0 || back >= z1 || ahead <= z0) continue;
      const next: number[][][] = [];
      for (const p of polys) outside(p, q, turns[h], next);
      polys = next;
    }
    for (const p of polys) for (let i = 1; i + 1 < p.length; i++) { put(p[0]); put(p[i]); put(p[i + 1]); }
  }
  // ---- The lower half of the cabin
  const at = (k: string): number => starts[names.indexOf(k)], n = at('normal'), colour = at('aPartColor'), kind = at('aPartKind'), uv = at('aDecalUv');
  const quad = (c: readonly THREE.Vector3[], look: readonly number[]): void => {
    const N = new THREE.Vector3().subVectors(c[1], c[0]).cross(new THREE.Vector3().subVectors(c[3], c[0])).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const v = new Array<number>(wide).fill(0);
      v[0] = c[i].x; v[1] = c[i].y; v[2] = c[i].z;
      v[n] = N.x; v[n + 1] = N.y; v[n + 2] = N.z;
      for (let k = 0; k < 3; k++) v[colour + k] = look[k];
      v[kind] = CAR_PART_KIND.other;
      v[uv] = v[uv + 1] = -1;
      put(v);
    }
  };
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  /** A box, leaning by `lean` (its top further ahead, m); `within`: seen from the inside. */
  const box = (x: number, y: number, z: number, w: number, h: number, l: number, look: readonly number[], lean = 0, top: readonly number[] = look): void => {
    const c = (i: number, j: number, k: number): THREE.Vector3 => V(x + i * w / 2, y + j * h / 2, z + k * l / 2 + (j > 0 ? lean : 0));
    quad([c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)], look); quad([c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1)], look);
    quad([c(1, -1, 1), c(1, -1, -1), c(1, 1, -1), c(1, 1, 1)], look); quad([c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1)], look);
    quad([c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1), c(-1, 1, -1)], top);
  };
  const s = d.side, far = -d.out * 0.84, near = d.out * 0.97, hips = Math.min(d.belt - 0.42, d.roof - 0.9), cushion = Math.max(d.bottom + 0.12, hips - 0.14), floor = Math.max(d.bottom + 0.03, Math.min(cushion - 0.1, hips - 0.3)), sits = (d.front + d.rear) / 2 - 0.25;
  const back = sits - 0.42, foot = d.front + 0.22, belt = d.belt;
  const face = (c: THREE.Vector3[], look: readonly number[]): void => quad(s > 0 ? c : c.reverse(), look);
  // Something tall has a step in its doorway, as far under the seat as the clip has it (`boardVan.json`).
  const step = Math.max(d.bottom + 0.03, hips - 0.43), edge = floor - step > 0.08 ? d.out * 0.74 : near;
  face([V(s * far, floor, foot), V(s * edge, floor, foot), V(s * edge, floor, back), V(s * far, floor, back)], FLOOR);
  if (edge < near) {
    face([V(s * edge, step, foot), V(s * near, step, foot), V(s * near, step, back), V(s * edge, step, back)], EDGE);
    face([V(s * edge, step, foot), V(s * edge, step, back), V(s * edge, floor, back), V(s * edge, floor, foot)], WALL);
  }
  // the far side, the wall behind the seats, and the one before the feet
  face([V(s * far, floor, foot), V(s * far, floor, back), V(s * far, belt, back), V(s * far, belt, foot)], WALL);
  face([V(s * far, floor, back), V(s * near, floor, back), V(s * near * 0.98, belt, back - 0.12), V(s * far, belt, back - 0.12)], WALL);
  face([V(s * near, floor, foot), V(s * far, floor, foot), V(s * far, belt - 0.12, foot - 0.1), V(s * near, belt - 0.12, foot - 0.1)], FLOOR);
  // the sill, down to the shell's own edge
  const sill = edge < near ? step : floor;
  face([V(s * near, d.bottom - 0.04, foot), V(s * near, d.bottom - 0.04, back), V(s * near, sill, back), V(s * near, sill, foot)], FLOOR);
  for (const x of [d.out * 0.42, -d.out * 0.42]) {
    box(x, (cushion + floor) / 2 + 0.01, sits + 0.1, 0.44, cushion - floor - 0.02, 0.5, SEAT, 0.03);
    for (const e of [-1, 1]) box(x + e * 0.2, cushion, sits + 0.1, 0.06, 0.05, 0.48, EDGE, 0.01);
    box(x, (cushion + belt + 0.02) / 2, sits - 0.2, 0.42, belt + 0.02 - cushion, 0.12, SEAT, -0.08);
  }
  box(0, (floor + cushion) / 2 + 0.06, sits + 0.25, 0.14, cushion - floor + 0.1, 0.9, DASH);
  box(0, belt - 0.11, foot - 0.2, d.out * 1.6, 0.2, 0.2, DASH, 0.02);
  // the wheel, tipped toward whoever drives
  const wheel = d.out * 0.42, wy = hips + 0.33, wz = sits + 0.44, R = 0.17, r = 0.016, ring = 14, tip = 0.45;
  const on = (a: number, b: number): THREE.Vector3 => { const k = R + r * Math.cos(b), h = Math.sin(a) * k, o = r * Math.sin(b); return V(wheel * s + Math.cos(a) * k, wy + h * Math.cos(tip) - o * Math.sin(tip), wz + h * Math.sin(tip) + o * Math.cos(tip)); };
  for (let i = 0; i < ring; i++) for (let j = 0; j < 4; j++) {
    const a = (i / ring) * Math.PI * 2, b = ((i + 1) / ring) * Math.PI * 2, u = (j / 4) * Math.PI * 2, w = ((j + 1) / 4) * Math.PI * 2;
    quad([on(a, u), on(b, u), on(b, w), on(a, w)], RIM);
  }
  box(wheel * s, wy, wz + 0.01, 0.3, 0.03, 0.02, RIM); box(wheel * s, wy - 0.02, wz + 0.1, 0.05, 0.05, 0.2, RIM);

  // In the same buffers as the model's: another layout would be another pipeline, compiled when the door opens.
  let kept = 0;
  for (let i = 0; i < stays.length; i += 2) kept += stays[i + 1] - stays[i];
  const g = new THREE.BufferGeometry(), added = all.length / wide, buffers = new Map<unknown, THREE.InterleavedBuffer | THREE.BufferAttribute>();
  flat.forEach((f, i) => {
    let to = buffers.get(f.of);
    if (!to) {
      const array = new Float32Array((kept + added) * f.step);
      let v = 0;
      for (let k = 0; k < stays.length; k += 2) {
        array.set((f.array as Float32Array).subarray(stays[k] * f.step, stays[k + 1] * f.step), v * f.step);
        v += stays[k + 1] - stays[k];
      }
      to = f.of instanceof THREE.InterleavedBuffer ? new THREE.InterleavedBuffer(array, f.step) : new THREE.BufferAttribute(array, f.step);
      buffers.set(f.of, to);
    }
    for (let v = 0; v < added; v++) for (let c = 0; c < sizes[i]; c++) to.array[(kept + v) * f.step + f.off + c] = all[v * wide + starts[i] + c];
    g.setAttribute(names[i], to instanceof THREE.InterleavedBuffer ? new THREE.InterleavedBufferAttribute(to, sizes[i], f.off) : to);
  });
  g.userData = from.userData;
  g.boundingBox = (from.boundingBox ?? (from.computeBoundingBox(), from.boundingBox!)).clone();
  g.boundingSphere = (from.boundingSphere ?? (from.computeBoundingSphere(), from.boundingSphere!)).clone();
  return g;
}
