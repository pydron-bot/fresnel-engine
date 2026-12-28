/**
 * The head a build has, given to the face that is laid over it.
 *
 * The moving face is a head of its own, made to a measured head's height, width and depth. Here it is laid onto that head:
 * first its eyes, nose, mouth and chin go where the rig's average head has them, then where this person has them, and then
 * its skin comes to lie on this person's own surface, softly, since the rig's head has few points. Of the face's own form
 * the lips stay, and most of the lids. Each eye goes along as one piece, so that the lids keep to the ball.
 */
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY as B } from '../../physics/articulatedBody';
import { FACE_AT, FACE_PART } from '../../assets/humanoid/face';
import { livelyFacePoints } from '../../assets/livelyFaces';
import type { HairStyle } from '../../assets/humanoid/hair';
import type { BodyModel } from './bodyModel';
import { MeasuredPerson } from './measuredPerson';

/** How far the points of the rig's head count, meters. */
const SOFT = 0.015;

/** Where the moving face has its features and where the rig's average head has them, both in the face's frame, millimeters. */
const MARKS: readonly (readonly [number, number, number, number, number, number])[] = [
  [31, 15, 78, 34, 9.7, 78], [30, 36, 88, 30, 33.5, 88], [0, 34, 95, 0, 31, 91], [0, -25, 118, 0, -21, 113], [13, -31, 100, 13, -31, 98],
  [0, -42, 96, 0, -38, 99], [0, -61.5, 98, 0, -59.8, 98], [24, -61.5, 86, 25.5, -60.5, 86], [0, -92, 96, 0, -98, 94], [0, -114, 70, 0, -114, 74],
  [46, -12, 72, 46, -14, 70], [55, -80, 45, 57, -78, 45], [60, 45, 60, 60, 45, 60], [0, 70, 82, 0, 70, 80],
];
/** How far one of them pulls, meters. */
const PULL = 0.021;
/** How far forward the face's own lids lie, meters. */
const LIDS = 0.0853;

interface Average { skin: ArrayLike<number>; fit: THREE.Matrix4 }
const averages = new WeakMap<BodyModel, Average>();

/**
 * What {@link LivelyFace.own} takes. `skin`: this head standing; `fit`: from the face's frame to it; `fitOf` works that out for
 * another. `feminine`, 0 to 1: longer lashes, fuller lips and higher brows.
 */
export function headShape(person: MeasuredPerson, skin: ArrayLike<number>, owner: Uint8Array, fit: THREE.Matrix4, fitOf: (skin: ArrayLike<number>, out: THREE.Matrix4) => void, style: HairStyle | null, feminine = 0): Float32Array {
  const m = person.model;
  let usual = averages.get(m);
  if (!usual) {
    const one = new MeasuredPerson(m), up = Float64Array.from({ length: B.COUNT * 4 }, (_, i) => +(i % 4 === 3));
    one.pose(up, ...one.offsets.hips);
    const s = m.skin(one.states, one.surface);
    usual = { skin: s, fit: new THREE.Matrix4() };
    fitOf(s, usual.fit);
    averages.set(m, usual);
  }
  // Where the rig's points are on the average head in the face's frame, and how far this head has them elsewhere.
  const from: number[] = [], by: number[] = [], ids: number[] = [], kept: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), mine = new THREE.Matrix4().copy(fit).invert(), its = new THREE.Matrix4().copy(usual.fit).invert();
  for (let p = 0; p < m.points; p++) {
    if (owner[p] !== B.HEAD && owner[p] !== B.NECK) continue;
    a.fromArray(usual.skin, p * 3).applyMatrix4(its);
    b.fromArray(skin, p * 3).applyMatrix4(mine).sub(a);
    // The neck below belongs to the body.
    if (a.y < -0.135) continue;
    from.push(a.x, a.y, a.z);
    by.push(b.x, b.y, b.z);
    ids.push(p);
  }
  // Only what is seen from outside: not the inside of the mouth, the nose and the lids.
  const seen: number[] = [], most = new Map<number, number>(), spot = (q: number): [number, number, number] => [Math.floor(from[q * 3 + 1] / 0.009) + 40, Math.floor((Math.atan2(from[q * 3], from[q * 3 + 2]) / Math.PI + 1) * 22), Math.hypot(from[q * 3], from[q * 3 + 2])];
  for (let q = 0; q < from.length / 3; q++) { const [h, r, out] = spot(q); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (h + i) * 64 + ((r + j + 44) % 44); most.set(k, Math.max(most.get(k) ?? 0, out)); } }
  for (let q = 0; q < from.length / 3; q++) {
    const [h, r, out] = spot(q);
    if (Math.abs(from[q * 3 + 1]) < 0.1 && out < most.get(h * 64 + (r % 44))! - 0.016) continue;
    seen.push(from[q * 3], from[q * 3 + 1], from[q * 3 + 2], by[q * 3], by[q * 3 + 1], by[q * 3 + 2]);
    kept.push(ids[q]);
  }
  const all6 = Float64Array.from(seen), far = new Float64Array(seen.length / 6);
  const shift = (x: number, y: number, z: number, out: Float32Array | number[], o: number, soft = SOFT): void => {
    let near = Infinity, sum = 0, dx = 0, dy = 0, dz = 0;
    for (let q = 0; q < all6.length; q += 6) { const d = (all6[q] - x) ** 2 + (all6[q + 1] - y) ** 2 + (all6[q + 2] - z) ** 2; far[q / 6] = d; if (d < near) near = d; }
    const most2 = near + 14 * soft * soft;
    for (let q = 0; q < all6.length; q += 6) { const d = far[q / 6]; if (d > most2) continue; const w = Math.exp((near - d) / (2 * soft * soft)); sum += w; dx += w * all6[q + 3]; dy += w * all6[q + 4]; dz += w * all6[q + 5]; }
    // Hair that hangs well off the head goes along less and less.
    const k = Math.exp(-Math.max(0, Math.sqrt(near) - 0.02) / 0.03) / sum;
    out[o] = dx * k; out[o + 1] = dy * k; out[o + 2] = dz * k;
  };

  // ---- This person's surface, as points that know which way is out.
  const outward = new Float32Array(m.points * 3), u3 = new THREE.Vector3(), v3 = new THREE.Vector3(), here = new Float32Array(m.points * 3);
  for (let p = 0; p < m.points; p++) a.fromArray(skin, p * 3).applyMatrix4(mine).toArray(here, p * 3);
  for (let i = 0; i < m.faces.length; i += 3) {
    const [i0, i1, i2] = [m.faces[i] * 3, m.faces[i + 1] * 3, m.faces[i + 2] * 3];
    a.fromArray(here, i0); u3.fromArray(here, i1).sub(a); v3.fromArray(here, i2).sub(a); u3.cross(v3);
    for (const o of [i0, i1, i2]) { outward[o] += u3.x; outward[o + 1] += u3.y; outward[o + 2] += u3.z; }
  }
  const cloud: number[] = [];
  for (const p of kept) { a.fromArray(outward, p * 3).normalize(); if (a.x * here[p * 3] + a.z * here[p * 3 + 2] > -0.02) cloud.push(here[p * 3], here[p * 3 + 1], here[p * 3 + 2], a.x, a.y, a.z); }
  /** Onto the surface those points lie on, evened out over `soft` meters: how far along `n` it is from `p`. */
  const onto = (list: ArrayLike<number>, p: THREE.Vector3, soft: number, n: THREE.Vector3): number => {
    let near = Infinity, sum = 0, away = 0;
    for (let q = 0; q < list.length; q += 6) near = Math.min(near, (list[q] - p.x) ** 2 + (list[q + 1] - p.y) ** 2 + (list[q + 2] - p.z) ** 2);
    n.set(0, 0, 0);
    for (let q = 0; q < list.length; q += 6) {
      const x = p.x - list[q], y = p.y - list[q + 1], z = p.z - list[q + 2], d = x * x + y * y + z * z;
      if (d > near + 12 * soft * soft) continue;
      const w = Math.exp((near - d) / (2 * soft * soft));
      sum += w; away += w * (x * list[q + 3] + y * list[q + 4] + z * list[q + 5]);
      n.x += w * list[q + 3]; n.y += w * list[q + 4]; n.z += w * list[q + 5];
    }
    n.normalize();
    return -away / sum;
  };

  const { count, points, normals, part, index } = livelyFacePoints(style), all = points.length / 3, own = new Float32Array((all + count) * 3), eye = [0, 0, 0, 0, 0, 0], mouth = [0, 0, 0];
  const { x: ex, y: ey } = FACE_AT.eye, my = FACE_AT.mouth.y;
  /** Where the average head has what the face has here, then where this one has it. */
  const go = (x: number, y: number, z: number, out: Float32Array | number[], o: number): void => {
    let sum = 0.35, dx = 0, dy = 0, dz = 0;
    for (const [fx, fy, fz, tx, ty, tz] of MARKS) for (const side of fx ? [1, -1] : [1]) {
      const w = Math.exp(-((x - (side * fx) / 1000) ** 2 + (y - fy / 1000) ** 2 + ((z - fz / 1000) * 0.6) ** 2) / (2 * PULL * PULL));
      sum += w; dx += w * side * (tx - fx); dy += w * (ty - fy); dz += w * (tz - fz);
    }
    dx /= sum * 1000; dy /= sum * 1000; dz /= sum * 1000;
    shift(x + dx, y + dy, z + dz, out, o);
    out[o] += dx; out[o + 1] += dy; out[o + 2] += dz;
  };
  const bell = (x: number, y: number, wide: number, high: number): number => Math.exp(-0.5 * ((x / wide) ** 2 + (y / high) ** 2));
  const ease = (from2: number, to: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - from2) / (to - from2))); return t * t * (3 - 2 * t); };
  const at3 = new THREE.Vector3(), n3 = new THREE.Vector3();
  // The face's own skin the same way, to know what of its form is more than the head it lies on.
  const plain: number[] = [];
  for (let i = 0; i < count; i++) if (part[i * 2] === FACE_PART.SKIN) plain.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2], normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
  for (const side of [0, 1]) {
    const s = side ? -1 : 1, o = side * 3;
    go((s * ex) / 1000, ey / 1000, 0.08, eye, o);
    // As deep as the lids of this head lie.
    let z = 0, sum = 0;
    for (let q = 0; q < cloud.length; q += 6) { const w = bell((cloud[q] - eye[o]) * 1000 - s * ex, (cloud[q + 1] - eye[o + 1]) * 1000 - ey, 7, 5) * +(cloud[q + 2] > 0.04); sum += w; z += w * cloud[q + 2]; }
    eye[o + 2] = z / sum - LIDS;
  }
  go(0, my / 1000, 0.095, mouth, 0);
  at3.set(mouth[0], my / 1000 + mouth[1], 0.095 + mouth[2]);
  mouth[2] += onto(cloud, at3, 0.012, n3) * n3.z - 0.001;
  const done = new Map<string, number>(), key = (i: number): string => `${points[i * 3]},${points[i * 3 + 1]},${points[i * 3 + 2]}`;
  for (let i = 0; i < all; i++) {
    const o = i * 3, x = points[o], y = points[o + 1], z = points[o + 2], what = i < count ? part[i * 2] : FACE_PART.HAIR, side = x < 0 ? 3 : 0, s = x < 0 ? -1 : 1;
    if (what === FACE_PART.TEETH) { own.set(mouth, o); own[o + 2] -= 0.0025; continue; }
    if (what === FACE_PART.EYE || what === FACE_PART.LASH || what === FACE_PART.RIM) {
      for (let c = 0; c < 3; c++) own[o + c] = eye[side + c];
      // The tips of the lashes: longer, up and outward.
      if (feminine && what === FACE_PART.LASH && part[i * 2 + 1] < 0.14) { const out = (Math.abs(x) * 1000 - ex) / 15; own[o] += s * feminine * 0.0018 * (0.4 + out); own[o + 1] += feminine * (0.0021 + 0.0009 * out); own[o + 2] += feminine * 0.0026; }
      continue;
    }
    // The bag of the mouth hangs on the lips.
    if (what === FACE_PART.MOUTH) { const like = done.get(key(i)); if (like === undefined) own.set(mouth, o); else own.copyWithin(o, like * 3, like * 3 + 3); continue; }
    go(x, y, z, own, o);
    const mmX = Math.abs(x) * 1000, mmY = y * 1000;
    if (what === FACE_PART.SKIN && z > -0.02 && mmY < 80) {
      done.set(key(i), i);
      const lips = bell(mmX, mmY - my, 17, 9), nose = bell(mmX, mmY + 18, 14, 17), soft = 0.0095 - 0.0045 * nose + 0.004 * lips;
      // Not up where the hair grows, and not down on the neck.
      const much = ease(-0.02, 0.02, z) * ease(80, 45, mmY) * ease(-119, -108, mmY);
      at3.set(x, y, z);
      const form = -onto(plain, at3, 0.011, n3);
      at3.set(x + own[o], y + own[o + 1], z + own[o + 2]);
      for (let turn = 0; turn < 2; turn++) at3.addScaledVector(n3, onto(cloud, at3, soft, n3) * much);
      // Lips, and the wings of the nose.
      at3.addScaledVector(n3, form * much * Math.max(0.95 * lips, 0.3 * nose));
      own[o] = at3.x - x; own[o + 1] = at3.y - y; own[o + 2] = at3.z - z;
    }
    if (what === FACE_PART.HAIR || z < 0.04) continue;
    // About the eyes all goes as one.
    const e = Math.hypot((mmX - ex) / 1.25, mmY - ey), k = ease(12.8, 27, e);
    for (let c = 0; c < 3; c++) own[o + c] = eye[side + c] + (own[o + c] - eye[side + c]) * k;
    // A mouth at rest: a little wider, its ends a little up. Fuller lips; and a woman's brows higher, most toward the outside.
    const up = mmY - my, lip = Math.exp(-((up / 9) ** 2)) * Math.max(0, 1 - (mmX / FACE_AT.mouth.half) ** 2), round = Math.exp(-((up / 14) ** 2));
    own[o] += (s * 1.8 * round * ease(0, 20, mmX) * ease(48, 26, mmX)) / 1000;
    own[o + 1] += (1.5 * round * bell(mmX - 24, 0, 7, 1) + (0.16 + 0.34 * feminine) * up * lip + feminine * (0.4 + 4.6 * bell(mmX - 38, 0, 9.5, 1) - 1.2 * ease(46, 54, mmX)) * bell(0, mmY - FACE_AT.brow.y, 1, 8) * k) / 1000;
    own[o + 2] += ((0.4 + 1.3 * feminine) * lip) / 1000;
  }
  // The normals of the face so moved, against those it has.
  const g = new THREE.BufferGeometry(), at = points.slice(0, count * 3);
  for (let i = 0; i < at.length; i++) at[i] += own[i];
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  const turned = g.getAttribute('normal').array;
  for (let i = 0; i < count * 3; i++) own[all * 3 + i] = turned[i] - normals[i];
  return own;
}
