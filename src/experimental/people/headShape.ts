/**
 * The head a build has, given to the face that is laid over it.
 *
 * The moving face is a head of its own, made to a measured head's height, width and depth. Whatever else that head has
 * of its own (jaw, chin, nose, brow, cheeks) was hidden under it. So the two are compared: how each point of this
 * head differs from the rig's average head, both made to the same size, is how the points of the face near it move.
 * Eyes and teeth keep their own shape and only go along.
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
  const from: number[] = [], by: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), mine = new THREE.Matrix4().copy(fit).invert(), its = new THREE.Matrix4().copy(usual.fit).invert();
  for (let p = 0; p < m.points; p++) {
    if (owner[p] !== B.HEAD && owner[p] !== B.NECK) continue;
    a.fromArray(usual.skin, p * 3).applyMatrix4(its);
    b.fromArray(skin, p * 3).applyMatrix4(mine).sub(a);
    // The neck below belongs to the body.
    if (a.y < -0.135) continue;
    from.push(a.x, a.y, a.z);
    by.push(b.x, b.y, b.z);
  }
  // Only what is seen from outside: not the inside of the mouth, the nose and the lids.
  const seen: number[] = [], most = new Map<number, number>(), spot = (q: number): [number, number, number] => [Math.floor(from[q * 3 + 1] / 0.009) + 40, Math.floor((Math.atan2(from[q * 3], from[q * 3 + 2]) / Math.PI + 1) * 22), Math.hypot(from[q * 3], from[q * 3 + 2])];
  for (let q = 0; q < from.length / 3; q++) { const [h, r, out] = spot(q); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (h + i) * 64 + ((r + j + 44) % 44); most.set(k, Math.max(most.get(k) ?? 0, out)); } }
  for (let q = 0; q < from.length / 3; q++) {
    const [h, r, out] = spot(q);
    if (Math.abs(from[q * 3 + 1]) < 0.1 && out < most.get(h * 64 + (r % 44))! - 0.016) continue;
    seen.push(from[q * 3], from[q * 3 + 1], from[q * 3 + 2], by[q * 3], by[q * 3 + 1], by[q * 3 + 2]);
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

  const { count, points, normals, part, index } = livelyFacePoints(style), all = points.length / 3, own = new Float32Array((all + count) * 3), eye = [0, 0, 0, 0, 0, 0], mouth = [0, 0, 0];
  const { x: ex, y: ey } = FACE_AT.eye, ez = 0.08;
  for (const side of [0, 1]) shift(((side ? -1 : 1) * ex) / 1000, ey / 1000, ez, eye, side * 3, 0.011);
  shift(0, FACE_AT.mouth.y / 1000, 0.09, mouth, 0, 0.011);
  for (let i = 0; i < all; i++) {
    const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2], what = i < count ? part[i * 2] : FACE_PART.HAIR, side = x < 0 ? 3 : 0;
    if (what === FACE_PART.TEETH) { own.set(mouth, i * 3); continue; }
    shift(x, y, z, own, i * 3);
    if (what === FACE_PART.HAIR || z < 0.04) continue;
    // About the eyes all goes as one, so that the lids keep to the ball.
    const e = what === FACE_PART.EYE || what === FACE_PART.LASH || what === FACE_PART.RIM ? 0 : Math.hypot((Math.abs(x) * 1000 - ex) / 1.25, y * 1000 - ey), t = Math.min(1, Math.max(0, (e - 13) / 20)), k = t * t * (3 - 2 * t);
    for (let c = 0; c < 3; c++) own[i * 3 + c] = eye[side + c] + (own[i * 3 + c] - eye[side + c]) * k;
    if (feminine) {
      const u = Math.abs(x) * 1000, up = y * 1000 - FACE_AT.mouth.y, lip = Math.exp(-((up / 9) ** 2)) * Math.max(0, 1 - (u / FACE_AT.mouth.half) ** 2);
      // Fuller lips; brows higher, and higher outside.
      own[i * 3 + 1] += (feminine * (0.42 * up * lip + (1.6 + 0.05 * Math.min(40, u)) * Math.min(1, u / 16) ** 2 * Math.exp(-(((y * 1000 - FACE_AT.brow.y) / 9) ** 2)) * k)) / 1000;
      own[i * 3 + 2] += (feminine * 1.3 * lip) / 1000;
    }
    // The tips of the lashes: longer, up and outward.
    if (feminine && what === FACE_PART.LASH && part[i * 2 + 1] < 0.14) { const out = (Math.abs(x) * 1000 - ex) / 15; own[i * 3] += (side ? -1 : 1) * feminine * 0.0016 * (0.4 + out); own[i * 3 + 1] += feminine * (0.0018 + 0.0008 * out); own[i * 3 + 2] += feminine * 0.0024; }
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
