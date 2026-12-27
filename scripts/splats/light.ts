/**
 * Lights the painted place: a low sun, the sky, and light thrown back once by whatever it falls on, with rays against all
 * triangles. The result is what a camera would have seen, as the colours of a screen, a little different from each side.
 */
import * as THREE from 'three';
import { DoubleSide } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { emptyCloud, type SplatCloud } from '../../src/experimental/splats/cloud';
import { add, beside, clampN, cross3, dice, dot3, mix3, step, times, unit, type V3 } from './noise';
import { Painter, SPOT } from './painter';

/** Towards the sun: late in the afternoon, from the left and a little from the front. */
export const SUN: V3 = unit([-0.83, 0.37, 0.36]);
const SUNLIGHT: V3 = [6.7, 4.25, 2.15];
/** The evening sky; the page draws the same one. */
export function sky(d: V3): V3 {
  const up = clampN(d[1]), s = Math.max(0, dot3(d, SUN)), flat = unit([d[0], 0, d[2]]), side = 0.5 + 0.5 * (flat[0] * SUN[0] + flat[2] * SUN[2]) / Math.hypot(SUN[0], SUN[2]);
  const low = mix3([0.95, 0.76, 0.66], [1.7, 1.08, 0.5], side ** 1.4), high: V3 = [0.24, 0.42, 0.74], c = mix3(low, high, 1 - Math.exp(-3.1 * up));
  return add(add(c, [1.1, 0.62, 0.24], 0.6 * s ** 8), [1, 0.8, 0.5], 1.6 * s ** 64);
}
/** From light to a screen: a gentle film curve. */
export function film(c: V3, exposure = 0.62): V3 {
  return c.map((v) => {
    const x = Math.max(0, v * exposure), y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return clampN(y) ** (1 / 2.2);
  }) as V3;
}

export function light(m: Painter, rays: number, say: (text: string) => void): SplatCloud {
  const random = dice(99), n = m.count, s = m.spots.data, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.corners.data.slice(0, m.corners.n), 3));
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: m.corners.n / 3 }, (_, i) => i), 1));
  say(`${n} spots, ${m.corners.n / 9} triangles`);
  const bvh = new MeshBVH(g, { maxLeafSize: 8 } as never), index = g.index!.array as Uint32Array, ray = new THREE.Ray(), shades = m.shades.data, corners = m.corners.data;
  say('tree built');
  // The tree puts the triangles in another order: each still knows its corners, and so its colour.
  const hit = (p: V3, d: V3, far: number): THREE.Intersection | null => {
    ray.origin.set(...p);
    ray.direction.set(...d);
    return bvh.raycastFirst(ray, DoubleSide, 0.0005, far) as THREE.Intersection | null;
  };
  const sunT = beside(SUN), sunB = cross3(SUN, sunT);
  const toSun = (wide = 0.014): V3 => {
    const a = random() * 6.283, r = Math.sqrt(random()) * wide;
    return unit(add(add(SUN, sunT, Math.cos(a) * r), sunB, Math.sin(a) * r));
  };
  /** Light that a ray brings back. */
  const bring = (p: V3, d: V3): V3 => {
    const h = hit(p, d, 200);
    if (!h) return sky(d);
    const t = Math.floor(index[h.faceIndex! * 3] / 3), c: V3 = [shades[t * 4], shades[t * 4 + 1], shades[t * 4 + 2]], through = shades[t * 4 + 3];
    const a = t * 9, e1: V3 = [corners[a + 3] - corners[a], corners[a + 4] - corners[a + 1], corners[a + 5] - corners[a + 2]], e2: V3 = [corners[a + 6] - corners[a], corners[a + 7] - corners[a + 1], corners[a + 8] - corners[a + 2]];
    let f = unit(cross3(e1, e2));
    if (dot3(f, d) > 0) f = times(f, -1);
    const q = add([h.point.x, h.point.y, h.point.z], f, 0.002), nl = dot3(f, SUN), lit = nl > 0 ? nl : -nl * through;
    const e: V3 = [0.17 + 0.1 * f[1], 0.19 + 0.12 * f[1], 0.22 + 0.16 * f[1]];
    if (lit > 0.01 && !hit(q, SUN, 200)) for (let k = 0; k < 3; k++) e[k] += SUNLIGHT[k] * lit;
    return [c[0] * e[0], c[1] * e[1], c[2] * e[2]];
  };
  // First how much of the sun and which light from all round each gets; then smoothed; then colours.
  const sunny = new Float32Array(n * 2), round = new Float32Array(n * 6), at = (i: number, k: number): V3 => [s[i * SPOT + k], s[i * SPOT + k + 1], s[i * SPOT + k + 2]];
  for (let i = 0; i < n; i++) {
    if (i % 50000 === 0) say(`light ${i}`);
    const p = at(i, 0), face = at(i, 3), nn = at(i, 15), through = s[i * SPOT + 19], far = Math.hypot(p[0], p[2] - 6), wide = Math.max(s[i * SPOT + 9], s[i * SPOT + 10]);
    const from = add(p, face, 0.004 + wide * 0.12 + s[i * SPOT + 24]), count = far > 20 ? Math.ceil(rays / 6) : rays, sides = through > 0.25 ? 2 : 1;
    const nl = dot3(nn, SUN), t1 = beside(unit(face)), t2 = cross3(unit(face), t1);
    if (nl > 0 || sides === 2) {
      const origin = nl > 0 ? from : add(p, face, -(0.004 + wide * 0.12)), tests = far > 20 ? 1 : 6;
      let free = 0;
      for (let k = 0; k < tests; k++) if (!hit(add(add(origin, t1, (random() - 0.5) * wide), t2, (random() - 0.5) * wide), toSun(), 200)) free++;
      sunny[i * 2 + (nl > 0 ? 0 : 1)] = (free / tests) * Math.abs(nl);
    }
    for (let side = 0; side < sides; side++) {
      const up = side ? times(nn, -1) : nn, o = side ? add(p, face, -(0.004 + wide * 0.12)) : from;
      for (let k = 0; k < count; k++) {
        const d = unit(add(up, unit(ball3(random)), 0.999)), c = bring(o, d);
        for (let a = 0; a < 3; a++) round[i * 6 + side * 3 + a] += c[a] / count;
      }
      if (sides === 1) for (let a = 0; a < 3; a++) round[i * 6 + 3 + a] = round[i * 6 + a];
    }
  }
  say('light done');
  smooth(n, s, round, sunny);
  say('smoothed');

  const cloud = emptyCloud(n, 1), sway = new Uint8Array(n), views: V3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) views.push(unit([x, y, z]));
  const q = new THREE.Quaternion(), M = new THREE.Matrix4(), v3 = (v: V3): THREE.Vector3 => new THREE.Vector3(...v);
  for (let i = 0; i < n; i++) {
    const o = i * SPOT, p = at(i, 0), face = unit(at(i, 3)), t = unit(add(at(i, 6), face, -dot3(at(i, 6), face))), b = cross3(face, t), color = at(i, 12), nn = unit(at(i, 15)), gloss = s[o + 18], through = s[o + 19], glow = s[o + 23];
    M.makeBasis(v3(t), v3(b), v3(face));
    q.setFromRotationMatrix(M);
    cloud.position.set(p, i * 3);
    cloud.scale.set([s[o + 9], s[o + 10], Math.max(0.0008, s[o + 11])], i * 3);
    cloud.rotation.set(q.toArray(), i * 4);
    sway[i] = Math.round(clampN(s[o + 21]) * 255);
    const front: V3 = [0, 0, 0], back: V3 = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      front[a] = SUNLIGHT[a] * sunny[i * 2] + round[i * 6 + a];
      back[a] = SUNLIGHT[a] * sunny[i * 2 + 1] + round[i * 6 + 3 + a];
    }
    // Light that has gone through a leaf is yellower and stronger in colour.
    const pass: V3 = [color[0] ** 0.8 * 1.15, color[1] ** 0.8 * 1.15, color[2] * 0.75], haze = 1 - Math.exp(-Math.max(0, Math.hypot(p[0], p[1], p[2] - 6) - 12) / 260), seen: V3[] = [];
    for (const d of views) {
      // `d` is the way the eye looks.
      const w = clampN(0.5 - dot3(d, face) * 1.2), side = through > 0.05 ? w : 1, f = add(times(front, 1), back, 0), c: V3 = [0, 0, 0];
      const spec = specular(d, nn, gloss, sunny[i * 2] > 0.02 ? 1 : 0), mirror = gloss > 0 ? sky(unit(add(d, nn, -2 * dot3(d, nn)))) : ([0, 0, 0] as V3), rim = gloss * (0.04 + 0.5 * Math.pow(1 - Math.min(1, Math.abs(dot3(d, nn))), 5));
      for (let a = 0; a < 3; a++) {
        const lit = color[a] * f[a] + through * pass[a] * back[a] * 0.75, other = color[a] * back[a] + through * pass[a] * front[a] * 0.75;
        c[a] = (side * lit + (1 - side) * other) + SUNLIGHT[a] * spec * 0.16 + mirror[a] * (rim + glow * 0.8);
      }
      const far: V3 = mix3(c, times(sky(unit([p[0], 0.03, p[2] - 6])), 0.92), haze * 0.92);
      seen.push(grade(film(far)));
    }
    // Opaque spots are only ever seen from their front.
    const used = through > 0.05 ? views.map((_, k) => k) : views.map((_, k) => k).filter((k) => dot3(views[k], face) < 0.2);
    fit(cloud, i, views, seen, used);
    cloud.color[i * 4 + 3] = Math.round(clampN(s[o + 20]) * 255);
  }
  cloud.sway = sway;
  return cloud;
}
/** A little warmth in the lights and blue in the shade, as film has. */
function grade(c: V3): V3 {
  const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], w = step(0.15, 0.85, l);
  return [clampN(l + (c[0] - l) * 1.06 + 0.012 * w - 0.006), clampN(l + (c[1] - l) * 1.06), clampN(l + (c[2] - l) * 1.06 - 0.012 * w + 0.012 * (1 - w))];
}
function specular(d: V3, n: V3, gloss: number, lit: number): number {
  if (!gloss || !lit) return 0;
  const h = unit(add(SUN, d, -1)), power = 4 + 60 * gloss;
  return Math.pow(Math.max(0, dot3(h, n)), power) * gloss * (0.3 + gloss * 1.4);
}
function ball3(random: () => number): V3 {
  for (;;) {
    const v: V3 = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1], l = dot3(v, v);
    if (l < 1 && l > 1e-4) return v;
  }
}

/** The mean over all views, and the best straight change with the view. */
function fit(cloud: SplatCloud, i: number, views: V3[], seen: V3[], used: number[]): void {
  const C1 = 0.4886025, mean: V3 = [0, 0, 0], n = used.length || 1;
  for (const k of used) for (let a = 0; a < 3; a++) mean[a] += seen[k][a] / n;
  for (let a = 0; a < 3; a++) cloud.color[i * 4 + a] = Math.round(clampN(mean[a]) * 255);
  const A = [[0.35, 0, 0], [0, 0.35, 0], [0, 0, 0.35]], b = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const k of used) for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) A[r][c] += views[k][r] * views[k][c];
    for (let a = 0; a < 3; a++) b[r][a] += views[k][r] * (seen[k][a] - mean[a]);
  }
  const m = new THREE.Matrix3().set(A[0][0], A[0][1], A[0][2], A[1][0], A[1][1], A[1][2], A[2][0], A[2][1], A[2][2]).invert();
  for (let a = 0; a < 3; a++) {
    const v = new THREE.Vector3(b[0][a], b[1][a], b[2][a]).applyMatrix3(m), q = (x: number): number => Math.max(-127, Math.min(127, Math.round((x / C1) * 128)));
    cloud.sh[i * 9 + a] = q(-v.y);
    cloud.sh[i * 9 + 3 + a] = q(v.z);
    cloud.sh[i * 9 + 6 + a] = q(-v.x);
  }
}

/** Few rays leave grain: each takes the light of its neighbours that face the same way. */
function smooth(n: number, s: Float32Array, round: Float32Array, sunny: Float32Array): void {
  const H = 0.09, table = new Map<number, number[]>(), key = (x: number, y: number, z: number): number => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
  for (let i = 0; i < n; i++) {
    const o = i * SPOT;
    if (Math.hypot(s[o], s[o + 2] - 6) > 18) continue;
    const k = key(Math.floor(s[o] / H), Math.floor(s[o + 1] / H), Math.floor(s[o + 2] / H)), list = table.get(k);
    if (list) list.push(i);
    else table.set(k, [i]);
  }
  const out = round.slice(), sun = sunny.slice();
  for (const list of table.values()) for (const i of list) {
    const o = i * SPOT, x = Math.floor(s[o] / H), y = Math.floor(s[o + 1] / H), z = Math.floor(s[o + 2] / H), leaf = s[o + 19] > 0.25, sum = [0, 0, 0, 0, 0, 0];
    let weight = 0, near = 0, sunSum = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const other = table.get(key(x + a, y + b, z + c));
      if (!other) continue;
      const jump = Math.max(1, Math.floor(other.length / 24));
      for (let k = 0; k < other.length; k += jump) {
        const j = other[k], q = j * SPOT, d2 = (s[o] - s[q]) ** 2 + (s[o + 1] - s[q + 1]) ** 2 + (s[o + 2] - s[q + 2]) ** 2;
        if (d2 > H * H || s[q + 19] > 0.25 !== leaf) continue;
        const same = s[o + 3] * s[q + 3] + s[o + 4] * s[q + 4] + s[o + 5] * s[q + 5], w = Math.max(0, same) ** (leaf ? 2 : 6) * (1 - d2 / (H * H));
        weight += w;
        for (let e = 0; e < 6; e++) sum[e] += round[j * 6 + e] * w;
        if (d2 < 0.0004 && !leaf) {
          near += w;
          sunSum += sunny[j * 2] * w;
        }
      }
    }
    if (weight > 0) for (let e = 0; e < 6; e++) out[i * 6 + e] = (sum[e] + round[i * 6 + e] * 0.5) / (weight + 0.5);
    if (near > 0) sun[i * 2] = sunny[i * 2] * 0.6 + (sunSum / near) * 0.4;
  }
  round.set(out);
  sunny.set(sun);
}
