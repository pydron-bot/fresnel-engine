/**
 * Low-poly shape builders for the humanoid body (`src/assets/humanoid/shapes.ts`): lofts of elliptical rings with
 * domed, flat or open ends (limbs, torso, shoes, hats), ellipsoids and boxes. Indexed `BufferGeometry` with
 * `position` + `normal` only; smooth-shaded unless flattened.
 */
import * as THREE from 'three';

/** One cross-section of a loft: an ellipse at height `y`, centred at (`x`, `z`), half-axes `rx` × `rz`. */
export interface Ring {
  y: number;
  rx: number;
  rz: number;
  x?: number;
  z?: number;
}

/** End of a loft: open, closed flat, or a dome of height `dome` (over `rings` extra rings). */
export type LoftCap = 'none' | 'flat' | { dome: number; rings?: number };

export interface LoftOptions {
  bottom?: LoftCap;
  top?: LoftCap;
  /** Rotates the ring vertices by this fraction of a side (0.5: a flat face toward +X). */
  phase?: number;
  /** Faceted (per-face normals) instead of smooth. */
  flat?: boolean;
}

function domeRings(end: Ring, dir: 1 | -1, cap: { dome: number; rings?: number }): Ring[] {
  const n = Math.max(0, cap.rings ?? 2);
  const out: Ring[] = [];
  for (let k = 1; k <= n; k++) {
    const t = (k / (n + 1)) * (Math.PI / 2);
    out.push({ y: end.y + dir * cap.dome * Math.sin(t), rx: end.rx * Math.cos(t), rz: end.rz * Math.cos(t), x: end.x, z: end.z });
  }
  return out;
}

/** Loft of `rings` (in increasing `y`) with `sides` vertices per ring. */
export function loft(rings: readonly Ring[], sides: number, opts: LoftOptions = {}): THREE.BufferGeometry {
  const bottom = opts.bottom ?? 'flat';
  const top = opts.top ?? 'flat';
  const all: Ring[] = [];
  let bottomPole: THREE.Vector3 | null = null;
  let topPole: THREE.Vector3 | null = null;
  if (typeof bottom === 'object') {
    const r0 = rings[0];
    all.push(...domeRings(r0, -1, bottom).reverse());
    bottomPole = new THREE.Vector3(r0.x ?? 0, r0.y - bottom.dome, r0.z ?? 0);
  }
  all.push(...rings);
  if (typeof top === 'object') {
    const r1 = rings[rings.length - 1];
    all.push(...domeRings(r1, 1, top));
    topPole = new THREE.Vector3(r1.x ?? 0, r1.y + top.dome, r1.z ?? 0);
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const phase = opts.phase ?? 0;
  const ringStart: number[] = [];
  for (const r of all) {
    ringStart.push(pos.length / 3);
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * (j + phase)) / sides;
      pos.push((r.x ?? 0) + r.rx * Math.cos(a), r.y, (r.z ?? 0) + r.rz * Math.sin(a));
    }
  }
  for (let i = 0; i + 1 < all.length; i++) {
    const a0 = ringStart[i];
    const b0 = ringStart[i + 1];
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      idx.push(a0 + j, b0 + j, a0 + j1, a0 + j1, b0 + j, b0 + j1);
    }
  }
  const addPole = (p: THREE.Vector3, ring: number, up: boolean) => {
    const v = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    const s = ringStart[ring];
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      if (up) idx.push(v, s + j1, s + j);
      else idx.push(v, s + j, s + j1);
    }
  };
  const addFlat = (ring: number, up: boolean) => {
    const r = all[ring];
    const c = pos.length / 3;
    pos.push(r.x ?? 0, r.y, r.z ?? 0);
    const s = ringStart[ring];
    const d = pos.length / 3;
    for (let j = 0; j < sides; j++) pos.push(pos[(s + j) * 3], pos[(s + j) * 3 + 1], pos[(s + j) * 3 + 2]);
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      if (up) idx.push(c, d + j1, d + j);
      else idx.push(c, d + j, d + j1);
    }
  };
  if (bottomPole) addPole(bottomPole, 0, false);
  else if (bottom === 'flat') addFlat(0, false);
  if (topPole) addPole(topPole, all.length - 1, true);
  else if (top === 'flat') addFlat(all.length - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  // Flat caps share no vertices with the sides, so smooth normals keep a hard rim there.
  return opts.flat ? flatten(geo) : smooth(geo);
}

function smooth(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeVertexNormals();
  return geo;
}

/** Per-face normals, still indexed (every triangle its own three vertices). */
export function flatten(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  flat.deleteAttribute('normal');
  flat.computeVertexNormals();
  const n = flat.getAttribute('position').count;
  flat.setIndex(Array.from({ length: n }, (_, i) => i));
  return flat;
}

/** Ellipsoid of half-axes (rx, ry, rz) at `c`, `sides` around and `stacks` rings between the poles. */
export function ellipsoid(
  c: THREE.Vector3Like,
  rx: number,
  ry: number,
  rz: number,
  sides: number,
  stacks: number,
  shape?: (lat: number, ring: Ring) => void,
  flat = false,
): THREE.BufferGeometry {
  const rings: Ring[] = [];
  for (let k = 1; k <= stacks; k++) {
    const lat = -Math.PI / 2 + (Math.PI * k) / (stacks + 1);
    const r: Ring = { y: c.y + ry * Math.sin(lat), rx: rx * Math.cos(lat), rz: rz * Math.cos(lat), x: c.x, z: c.z };
    shape?.(lat, r);
    rings.push(r);
  }
  const first = rings[0];
  const last = rings[rings.length - 1];
  return loft(rings, sides, {
    bottom: { dome: first.y - (c.y - ry), rings: 0 },
    top: { dome: c.y + ry - last.y, rings: 0 },
    flat,
  });
}

/** Box of size (w, h, d) centred at `c` (flat-shaded, 12 triangles). */
export function box(c: THREE.Vector3Like, w: number, h: number, d: number): THREE.BufferGeometry {
  const s = Math.SQRT1_2 * 2;
  const g = loft(
    [
      { y: c.y - h / 2, rx: (w / 2) * s, rz: (d / 2) * s, x: c.x, z: c.z },
      { y: c.y + h / 2, rx: (w / 2) * s, rz: (d / 2) * s, x: c.x, z: c.z },
    ],
    4,
    { phase: 0.5, flat: true },
  );
  return g;
}

/** Applies a rotation (Euler radians, order XYZ) about `pivot`, then returns `geo`. */
export function rotateAbout(geo: THREE.BufferGeometry, pivot: THREE.Vector3Like, x: number, y: number, z: number): THREE.BufferGeometry {
  const m = new THREE.Matrix4()
    .makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  geo.applyMatrix4(m);
  return geo;
}

/** Number of triangles in an indexed or non-indexed geometry. */
export function triangleCount(geo: THREE.BufferGeometry): number {
  return (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
}

/** Tube of `sides` round a polyline `path` (radius per point, or one radius), closed flat at both ends. */
export function tube(path: readonly THREE.Vector3[], radius: number | readonly number[], sides: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = path.length;
  const t = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  let prevU: THREE.Vector3 | null = null;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(n - 1, i + 1)];
    t.subVectors(b, a).normalize();
    if (!prevU) {
      u.set(0, 0, 1);
      if (Math.abs(t.dot(u)) > 0.9) u.set(1, 0, 0);
    } else u.copy(prevU);
    u.addScaledVector(t, -u.dot(t)).normalize();
    v.crossVectors(t, u).normalize();
    prevU = u.clone();
    const r = typeof radius === 'number' ? radius : radius[i];
    for (let j = 0; j < sides; j++) {
      const ang = (2 * Math.PI * j) / sides;
      const c = Math.cos(ang) * r;
      const s = Math.sin(ang) * r;
      pos.push(path[i].x + u.x * c + v.x * s, path[i].y + u.y * c + v.y * s, path[i].z + u.z * c + v.z * s);
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      const a0 = i * sides;
      const b0 = (i + 1) * sides;
      idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j);
    }
  }
  const cap = (ring: number, flip: boolean) => {
    const c = path[ring];
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      if (flip) idx.push(ci, ring * sides + j1, ring * sides + j);
      else idx.push(ci, ring * sides + j, ring * sides + j1);
    }
  };
  cap(0, true);
  cap(n - 1, false);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return flatten(geo);
}

/** Mirror across x = 0 (keeps the triangles facing out). */
export function mirrorX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const index = g.index;
  if (index) {
    const a = index.array as ArrayLike<number> & { [i: number]: number };
    for (let i = 0; i < index.count; i += 3) {
      const t = a[i + 1];
      a[i + 1] = a[i + 2];
      a[i + 2] = t;
    }
    index.needsUpdate = true;
  }
  return g;
}

/** Shell over the top of an ellipsoid (hair, a beanie): open at a hem from `frontLat` (forehead) to `backLat` (nape). */
export function shell(
  c: THREE.Vector3Like,
  rx: number,
  ry: number,
  rz: number,
  frontLat: number,
  backLat: number,
  sides: number,
  stacks: number,
  flat = false,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k <= stacks; k++) {
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * j) / sides;
      const hem = backLat + (frontLat - backLat) * ((1 + Math.sin(a)) / 2);
      const lat = hem + (Math.PI / 2 - hem) * (k / (stacks + 1));
      pos.push(c.x + rx * Math.cos(lat) * Math.cos(a), c.y + ry * Math.sin(lat), c.z + rz * Math.cos(lat) * Math.sin(a));
    }
  }
  for (let k = 0; k < stacks; k++) {
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      const a0 = k * sides;
      const b0 = (k + 1) * sides;
      idx.push(a0 + j, b0 + j, a0 + j1, a0 + j1, b0 + j, b0 + j1);
    }
  }
  const pole = pos.length / 3;
  pos.push(c.x, c.y + ry, c.z);
  const top = stacks * sides;
  for (let j = 0; j < sides; j++) idx.push(pole, top + (j + 1) % sides, top + j);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return flat ? flatten(geo) : smooth(geo);
}
