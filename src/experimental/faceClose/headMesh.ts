/**
 * High-resolution face surface & anatomical landmark extraction derived directly from the
 * woman's `LivelyFace` (`origin/feat/clothes`) + `headShape` offsets (`face.own`).
 *
 * Replaces only the low-poly mesh tessellation (boundary-preserving Loop subdivision),
 * rough eyeballs, painted lashes, and painted hairline while keeping the exact skull,
 * jaw, nose, lips, neck seam, and shoulders identical to the Before reference.
 */
import * as THREE from 'three/webgpu';
import { FACE_AT, FACE_PART } from '../../assets/humanoid/face';
import { livelyFacePoints } from '../../assets/livelyFaces';

export interface EyeSocketInfo {
  readonly side: 1 | -1; // +1 = person's left (+X), -1 = person's right (-X)
  readonly center: THREE.Vector3; // face-local meters
  readonly radius: number; // meters
  readonly innerCorner: THREE.Vector3;
  readonly outerCorner: THREE.Vector3;
  readonly upperLid: THREE.Vector3[]; // ordered inner -> outer
  readonly lowerLid: THREE.Vector3[]; // ordered inner -> outer
}

export interface HeadSurfaceData {
  /** Subdivided skin/ear/lip-rim/mouth-interior/teeth geometry in face-local meters. */
  readonly skinGeometry: THREE.BufferGeometry;
  /** Original (non-subdivided) deformed triangles for fast brow/hairline ray snapping. */
  readonly headTriangles: Float32Array;
  /** Subdivided front-brow triangles solely for exact zero-offset eyebrow root snapping. */
  readonly browTriangles: Float32Array;
  readonly leftEye: EyeSocketInfo;
  readonly rightEye: EyeSocketInfo;
  /** Simple helper to project a face-local point radially outward onto the actual skin mesh. */
  snapToSkin(dir: THREE.Vector3, out?: THREE.Vector3): THREE.Vector3;
  /** Exact closest skin hit along a ray originating near skull center along unit `dir`. */
  sampleRadius(dir: THREE.Vector3): number;
  /** Exact raycast from `(ox,oy,oz)` along `(dx,dy,dz)` returning nearest hit distance or -1. */
  raycastSkin(o: THREE.Vector3, d: THREE.Vector3, outNormal?: THREE.Vector3): number;
  readonly browCurveLeft: THREE.Vector3[];
  readonly browCurveRight: THREE.Vector3[];
}

interface SubVert {
  p: [number, number, number];
  at: [number, number];
  part: number;
  shade: number;
  thin: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const bell = (x: number, y: number, sx: number, sy: number): number => Math.exp(-0.5 * ((x / sx) ** 2 + (y / sy) ** 2));

/** Anatomical thinness heuristic (0 = thick core, 1 = paper thin ear/nostril/lip rim for backlit SSS). */
function skinThicknessAt(atX: number, atY: number, part: number): number {
  const u = Math.abs(atX);
  if (part === FACE_PART.EAR) return 0.14;
  if (part === FACE_PART.RIM) return 0.34;
  let thick = 0.86;
  // Nose tip and nostril wings transmit warm red scatter under side/back light.
  thick -= 0.56 * bell(u, atY + 25, 11, 9);
  thick -= 0.62 * bell(u - 11.5, atY + 32, 6, 5.5);
  // Lips.
  thick -= 0.38 * bell(u, atY - FACE_AT.mouth.y, 19, 8.5);
  // Eyelid edges.
  thick -= 0.42 * bell(u - FACE_AT.eye.x, atY - (FACE_AT.eye.y + 4), 13, 4.5);
  thick -= 0.32 * bell(u - FACE_AT.eye.x, atY - (FACE_AT.eye.y - 5), 13, 4);
  return Math.max(0.12, Math.min(1.0, thick));
}

/**
 * One pass of boundary-preserving Loop subdivision on a triangle subset.
 * Slit/rim boundary vertices stay smoothly anchored so eye slits, mouth opening,
 * and ear rims stay crisp and match the optical eyes and eyelashes tightly.
 */
function loopSubdivide(verts: SubVert[], tris: number[]): { verts: SubVert[]; tris: number[] } {
  const n = verts.length;
  const edgeMap = new Map<string, { a: number; b: number; opp: number[]; mid: number }>();
  const adj: Set<number>[] = Array.from({ length: n }, () => new Set());
  const eKey = (a: number, b: number): string => (a < b ? `${a}_${b}` : `${b}_${a}`);

  const regEdge = (a: number, b: number, c: number): void => {
    const k = eKey(a, b);
    let e = edgeMap.get(k);
    if (!e) {
      e = { a: Math.min(a, b), b: Math.max(a, b), opp: [], mid: -1 };
      edgeMap.set(k, e);
    }
    e.opp.push(c);
    adj[a].add(b);
    adj[b].add(a);
  };

  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    regEdge(a, b, c);
    regEdge(b, c, a);
    regEdge(c, a, b);
  }

  const boundaryVert = new Uint8Array(n);
  const boundaryNbrs: number[][] = Array.from({ length: n }, () => []);
  for (const e of edgeMap.values()) {
    if (e.opp.length !== 2) {
      boundaryVert[e.a] = 1;
      boundaryVert[e.b] = 1;
      boundaryNbrs[e.a].push(e.b);
      boundaryNbrs[e.b].push(e.a);
    }
  }

  const outVerts: SubVert[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = verts[i];
    if (boundaryVert[i]) {
      // Keep slit rims/boundaries crisp (gentle smoothing along boundary only).
      const bn = boundaryNbrs[i];
      if (bn.length === 2 && v.part !== FACE_PART.TEETH && v.part !== FACE_PART.MOUTH) {
        const a = verts[bn[0]], b = verts[bn[1]];
        outVerts[i] = {
          p: [
            0.78 * v.p[0] + 0.11 * (a.p[0] + b.p[0]),
            0.78 * v.p[1] + 0.11 * (a.p[1] + b.p[1]),
            0.78 * v.p[2] + 0.11 * (a.p[2] + b.p[2]),
          ],
          at: [v.at[0], v.at[1]],
          part: v.part,
          shade: v.shade,
          thin: v.thin,
        };
      } else {
        outVerts[i] = { ...v, p: [...v.p], at: [...v.at] };
      }
      continue;
    }
    const nbrs = [...adj[i]];
    const k = nbrs.length;
    if (k < 3) {
      outVerts[i] = { ...v, p: [...v.p], at: [...v.at] };
      continue;
    }
    const beta = k === 3 ? 3 / 16 : (5 / 8 - (3 / 8 + 0.25 * Math.cos((2 * Math.PI) / k)) ** 2) / k;
    const selfW = 1 - k * beta;
    let px = v.p[0] * selfW, py = v.p[1] * selfW, pz = v.p[2] * selfW;
    let ax = v.at[0] * selfW, ay = v.at[1] * selfW;
    let sh = v.shade * selfW, th = v.thin * selfW;
    for (const j of nbrs) {
      const nb = verts[j];
      px += nb.p[0] * beta; py += nb.p[1] * beta; pz += nb.p[2] * beta;
      ax += nb.at[0] * beta; ay += nb.at[1] * beta;
      sh += nb.shade * beta; th += nb.thin * beta;
    }
    outVerts[i] = { p: [px, py, pz], at: [ax, ay], part: v.part, shade: sh, thin: th };
  }

  for (const e of edgeMap.values()) {
    const a = verts[e.a], b = verts[e.b];
    e.mid = outVerts.length;
    if (e.opp.length === 2) {
      const c = verts[e.opp[0]], d = verts[e.opp[1]];
      const samePart = a.part === b.part;
      outVerts.push({
        p: [
          0.375 * (a.p[0] + b.p[0]) + 0.125 * (c.p[0] + d.p[0]),
          0.375 * (a.p[1] + b.p[1]) + 0.125 * (c.p[1] + d.p[1]),
          0.375 * (a.p[2] + b.p[2]) + 0.125 * (c.p[2] + d.p[2]),
        ],
        at: [0.375 * (a.at[0] + b.at[0]) + 0.125 * (c.at[0] + d.at[0]), 0.375 * (a.at[1] + b.at[1]) + 0.125 * (c.at[1] + d.at[1])],
        part: samePart ? a.part : (a.part === FACE_PART.EAR || b.part === FACE_PART.EAR ? FACE_PART.EAR : a.part),
        shade: 0.5 * (a.shade + b.shade),
        thin: 0.5 * (a.thin + b.thin),
      });
    } else {
      outVerts.push({
        p: [0.5 * (a.p[0] + b.p[0]), 0.5 * (a.p[1] + b.p[1]), 0.5 * (a.p[2] + b.p[2])],
        at: [0.5 * (a.at[0] + b.at[0]), 0.5 * (a.at[1] + b.at[1])],
        part: a.part,
        shade: 0.5 * (a.shade + b.shade),
        thin: 0.5 * (a.thin + b.thin),
      });
    }
  }

  const outTris: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    const ab = edgeMap.get(eKey(a, b))!.mid;
    const bc = edgeMap.get(eKey(b, c))!.mid;
    const ca = edgeMap.get(eKey(c, a))!.mid;
    outTris.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { verts: outVerts, tris: outTris };
}

/** Fit sphere center & radius to eyeball vertices on one side. */
function fitEyeSphere(points: ArrayLike<number>, part: ArrayLike<number>, own: Float32Array | null, count: number, side: 1 | -1): { center: THREE.Vector3; radius: number } {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    if (part[i * 2] !== FACE_PART.EYE) continue;
    const x = points[i * 3] + (own ? own[i * 3] : 0);
    if (side > 0 ? x <= 0 : x >= 0) continue;
    pts.push(new THREE.Vector3(x, points[i * 3 + 1] + (own ? own[i * 3 + 1] : 0), points[i * 3 + 2] + (own ? own[i * 3 + 2] : 0)));
  }
  // Exact 4x4 linear least-squares sphere fit: x²+y²+z² = 2cx*x + 2cy*y + 2cz*z + d
  const A = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const B = [0, 0, 0, 0];
  for (const p of pts) {
    const r = [p.x, p.y, p.z, 1];
    const rhs = p.x * p.x + p.y * p.y + p.z * p.z;
    for (let i = 0; i < 4; i++) {
      B[i] += r[i] * rhs;
      for (let j = 0; j < 4; j++) A[i][j] += r[i] * r[j];
    }
  }
  // Tiny ridge for numerical safety on partial eye cap
  A[0][0] += 1e-8; A[1][1] += 1e-8; A[2][2] += 1e-8; A[3][3] += 1e-8;
  // Gaussian elimination
  for (let i = 0; i < 4; i++) {
    let piv = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    [A[i], A[piv]] = [A[piv], A[i]];
    [B[i], B[piv]] = [B[piv], B[i]];
    const div = A[i][i] || 1;
    for (let j = i; j < 4; j++) A[i][j] /= div;
    B[i] /= div;
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const f = A[r][i];
      for (let j = i; j < 4; j++) A[r][j] -= f * A[i][j];
      B[r] -= f * B[i];
    }
  }
  const cx = B[0] * 0.5, cy = B[1] * 0.5, cz = B[2] * 0.5;
  const r2 = Math.max(0.00012, B[3] + cx * cx + cy * cy + cz * cz);
  return { center: new THREE.Vector3(cx, cy, cz), radius: Math.sqrt(r2) };
}

/** Extract ordered eyelid curve samples (inner -> outer) directly from the deformed `LASH` (upper) / `RIM` (lower) strips. */
function extractLidCurve(
  points: ArrayLike<number>,
  part: ArrayLike<number>,
  own: Float32Array | null,
  count: number,
  side: 1 | -1,
  targetPart: number,
  shadePick: number,
): THREE.Vector3[] {
  const list: { p: THREE.Vector3; xAbs: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (part[i * 2] !== targetPart) continue;
    // Strip pushes (rim, back) pairs with shades (s, s * 0.8); pick outer rim vertices.
    if (Math.abs(part[i * 2 + 1] - shadePick) > 0.015) continue;
    const x = points[i * 3] + (own ? own[i * 3] : 0);
    if (side > 0 ? x <= 0 : x >= 0) continue;
    const y = points[i * 3 + 1] + (own ? own[i * 3 + 1] : 0);
    const z = points[i * 3 + 2] + (own ? own[i * 3 + 2] : 0);
    list.push({ p: new THREE.Vector3(x, y, z), xAbs: Math.abs(x) });
  }
  list.sort((a, b) => a.xAbs - b.xAbs);
  // Deduplicate any coincident corners
  const out: THREE.Vector3[] = [];
  for (const item of list) {
    if (out.length === 0 || out[out.length - 1].distanceTo(item.p) > 0.0008) out.push(item.p);
  }
  return out;
}

/** Moller-Trumbore ray-triangle hit returning `t > 0` or `-1`. */
function rayTri(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tris: Float32Array, o: number): number {
  const ax = tris[o], ay = tris[o + 1], az = tris[o + 2];
  const e1x = tris[o + 3] - ax, e1y = tris[o + 4] - ay, e1z = tris[o + 5] - az;
  const e2x = tris[o + 6] - ax, e2y = tris[o + 7] - ay, e2z = tris[o + 8] - az;
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-10) return -1;
  const inv = 1 / det;
  const sx = ox - ax, sy = oy - ay, sz = oz - az;
  const u = (sx * hx + sy * hy + sz * hz) * inv;
  if (u < -1e-4 || u > 1 + 1e-4) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -1e-4 || u + v > 1 + 1e-4) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-5 ? t : -1;
}

/** Build the high-resolution close-up head geometry and landmark queries for `own`. */
export function buildCloseHeadSurface(own: Float32Array | null, subdividePasses = 1): HeadSurfaceData {
  const base = livelyFacePoints(null);
  const { count, points, part, index } = base;
  const atAttr = (() => {
    // Reconstruct rest millimeter face coordinates `(atX, atY)` from rest vertex positions.
    // On `LivelyFace`, front-facing vertices match `pos * 1000` closely along x/y; ears carry `(±90, y)`.
    const out = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const p = part[i * 2];
      const x = points[i * 3] * 1000;
      const y = points[i * 3 + 1] * 1000;
      if (p === FACE_PART.EAR) {
        out[i * 2] = (x >= 0 ? 90 : -90);
        out[i * 2 + 1] = y;
      } else {
        out[i * 2] = x;
        out[i * 2 + 1] = y;
      }
    }
    return out;
  })();

  // Extract skin/ear/rim/mouth/teeth subset (drop EYE, LASH, HAIR — replaced by optical eyes & real single hairs).
  const keepMap = new Int32Array(count).fill(-1);
  let verts: SubVert[] = [];
  const getKeep = (idx: number): number => {
    if (keepMap[idx] >= 0) return keepMap[idx];
    const pKind = part[idx * 2];
    const dx = own ? own[idx * 3] : 0;
    const dy = own ? own[idx * 3 + 1] : 0;
    const dz = own ? own[idx * 3 + 2] : 0;
    const ax = atAttr[idx * 2];
    const ay = atAttr[idx * 2 + 1];
    const id = verts.length;
    keepMap[idx] = id;
    verts.push({
      p: [points[idx * 3] + dx, points[idx * 3 + 1] + dy, points[idx * 3 + 2] + dz],
      at: [ax, ay],
      part: pKind,
      shade: part[idx * 2 + 1],
      thin: skinThicknessAt(ax, ay, pKind),
    });
    return id;
  };

  let tris: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const pa = part[a * 2], pb = part[b * 2], pc = part[c * 2];
    if (pa === FACE_PART.EYE || pb === FACE_PART.EYE || pc === FACE_PART.EYE) continue;
    if (pa === FACE_PART.LASH || pb === FACE_PART.LASH || pc === FACE_PART.LASH) continue;
    if (pa === FACE_PART.HAIR || pb === FACE_PART.HAIR || pc === FACE_PART.HAIR) continue;
    tris.push(getKeep(a), getKeep(b), getKeep(c));
  }

  // Extract un-subdivided skin triangles solely for fast O(1) scalp radius map & brow ray snapping.
  const coarseSkinTris: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    if (verts[a].part === FACE_PART.SKIN && verts[b].part === FACE_PART.SKIN && verts[c].part === FACE_PART.SKIN) {
      coarseSkinTris.push(
        verts[a].p[0], verts[a].p[1], verts[a].p[2],
        verts[b].p[0], verts[b].p[1], verts[b].p[2],
        verts[c].p[0], verts[c].p[1], verts[c].p[2],
      );
    }
  }
  const headTriangles = Float32Array.from(coarseSkinTris);

  for (let pass = 0; pass < subdividePasses; pass++) {
    const next = loopSubdivide(verts, tris);
    verts = next.verts;
    tris = next.tris;
  }

  // Separate crisp normals for SKIN/EAR/RIM vs teeth/mouth so vertex shading stays clean.
  const vn = verts.length;
  const posArr = new Float32Array(vn * 3);
  const atArr = new Float32Array(vn * 2);
  const localMmArr = new Float32Array(vn * 3);
  const partArr = new Float32Array(vn * 2);
  const thickArr = new Float32Array(vn);

  for (let i = 0; i < vn; i++) {
    const v = verts[i];
    posArr[i * 3] = v.p[0];
    posArr[i * 3 + 1] = v.p[1];
    posArr[i * 3 + 2] = v.p[2];
    // For the back of the head, keep `aAt` away from face features using a large sentinel offset if z < -0.004 m.
    const isBack = v.p[2] < -0.005 && v.part === FACE_PART.SKIN;
    atArr[i * 2] = isBack ? (v.at[0] >= 0 ? 320 : -320) : v.at[0];
    atArr[i * 2 + 1] = v.at[1];
    localMmArr[i * 3] = v.p[0] * 1000;
    localMmArr[i * 3 + 1] = v.p[1] * 1000;
    localMmArr[i * 3 + 2] = v.p[2] * 1000;
    partArr[i * 2] = v.part;
    partArr[i * 2 + 1] = v.shade;
    thickArr[i] = clamp01(v.thin);
  }
  // Build tiny subset of subdivided front-brow triangles (~200 tris) so brow hairs sit ON the rendered skin!
  const browTriList: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = verts[tris[i]], b = verts[tris[i + 1]], c = verts[tris[i + 2]];
    if (a.part !== FACE_PART.SKIN && b.part !== FACE_PART.SKIN && c.part !== FACE_PART.SKIN) continue;
    const my = (a.p[1] + b.p[1] + c.p[1]) / 3;
    const mz = (a.p[2] + b.p[2] + c.p[2]) / 3;
    const mx = Math.abs(a.p[0] + b.p[0] + c.p[0]) / 3;
    if (mz > 0.04 && my > 0.020 && my < 0.068 && mx < 0.072) {
      browTriList.push(
        a.p[0], a.p[1], a.p[2],
        b.p[0], b.p[1], b.p[2],
        c.p[0], c.p[1], c.p[2],
      );
    }
  }
  const browTriangles = Float32Array.from(browTriList);
  const skinGeometry = new THREE.BufferGeometry();
  skinGeometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  skinGeometry.setAttribute('aAtMm', new THREE.BufferAttribute(atArr, 2));
  skinGeometry.setAttribute('aLocalMm', new THREE.BufferAttribute(localMmArr, 3));
  skinGeometry.setAttribute('aPart', new THREE.BufferAttribute(partArr, 2));
  skinGeometry.setAttribute('aThickness', new THREE.BufferAttribute(thickArr, 1));
  skinGeometry.setIndex(tris);
  skinGeometry.computeVertexNormals();

  // Compute exact spherical radius lookup for fast hair/brow root placement.
  const tmpOrigin = new THREE.Vector3(0, 0.004, -0.004);
  const tmpDir = new THREE.Vector3();
  const raycastSkin = (o: THREE.Vector3, d: THREE.Vector3, outNormal?: THREE.Vector3): number => {
    let bestT = Infinity;
    let bestO = -1;
    for (let i = 0; i < headTriangles.length; i += 9) {
      const t = rayTri(o.x, o.y, o.z, d.x, d.y, d.z, headTriangles, i);
      if (t > 0 && t < bestT) {
        bestT = t;
        bestO = i;
      }
    }
    if (bestO < 0) return -1;
    if (outNormal) {
      const e1x = headTriangles[bestO + 3] - headTriangles[bestO];
      const e1y = headTriangles[bestO + 4] - headTriangles[bestO + 1];
      const e1z = headTriangles[bestO + 5] - headTriangles[bestO + 2];
      const e2x = headTriangles[bestO + 6] - headTriangles[bestO];
      const e2y = headTriangles[bestO + 7] - headTriangles[bestO + 1];
      const e2z = headTriangles[bestO + 8] - headTriangles[bestO + 2];
      outNormal.set(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x,
      ).normalize();
      if (outNormal.dot(d) < 0) outNormal.negate();
    }
    return bestT;
  };

  // Precompute a compact 48 x 24 spherical distance map over coarse tris (~12 ms CPU!).
  const azN = 48, elN = 24;
  const rGrid = new Float32Array(azN * elN);
  for (let ey = 0; ey < elN; ey++) {
    const el = ((ey / (elN - 1)) * 1.0 - 0.5) * Math.PI * 0.98;
    const ce = Math.cos(el), se = Math.sin(el);
    for (let ax = 0; ax < azN; ax++) {
      const az = (ax / azN) * Math.PI * 2;
      tmpDir.set(Math.sin(az) * ce, se, Math.cos(az) * ce);
      const hit = raycastSkin(tmpOrigin, tmpDir);
      rGrid[ey * azN + ax] = hit > 0 ? hit : 0.095;
    }
  }

  const sampleRadius = (dir: THREE.Vector3): number => {
    const d = tmpDir.copy(dir).normalize();
    let az = Math.atan2(d.x, d.z);
    if (az < 0) az += Math.PI * 2;
    const el = Math.asin(Math.max(-0.99, Math.min(0.99, d.y)));
    const u = (az / (Math.PI * 2)) * azN;
    const v = Math.max(0, Math.min(elN - 1.001, ((el / (Math.PI * 0.98)) + 0.5) * (elN - 1)));
    const i0 = Math.floor(u) % azN, i1 = (i0 + 1) % azN, tu = u - Math.floor(u);
    const j0 = Math.floor(v), j1 = Math.min(elN - 1, j0 + 1), tv = v - j0;
    const r00 = rGrid[j0 * azN + i0], r10 = rGrid[j0 * azN + i1];
    const r01 = rGrid[j1 * azN + i0], r11 = rGrid[j1 * azN + i1];
    return (r00 * (1 - tu) + r10 * tu) * (1 - tv) + (r01 * (1 - tu) + r11 * tu) * tv;
  };

  const snapToSkin = (dir: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 => {
    const d = tmpDir.copy(dir).normalize();
    const r = sampleRadius(d);
    return out.copy(tmpOrigin).addScaledVector(d, r);
  };

  const buildEye = (side: 1 | -1): EyeSocketInfo => {
    const fit = fitEyeSphere(points, part, own, count, side);
    // Upper lash rim strip pushed shade 0.16; lower rim strip pushed shade 0.9.
    const upperLid = extractLidCurve(points, part, own, count, side, FACE_PART.LASH, 0.16);
    const lowerLid = extractLidCurve(points, part, own, count, side, FACE_PART.RIM, 0.9);
    return {
      side,
      center: fit.center,
      radius: fit.radius,
      innerCorner: upperLid[0] ?? new THREE.Vector3(side * 0.017, 0.015, 0.088),
      outerCorner: upperLid[upperLid.length - 1] ?? new THREE.Vector3(side * 0.044, 0.016, 0.081),
      upperLid,
      lowerLid,
    };
  };

  // Sample feminine brow arches directly onto the actual RENDERED subdivided forehead surface!
  const raycastBrow = (o: THREE.Vector3, d: THREE.Vector3): number => {
    let bestT = Infinity;
    for (let i = 0; i < browTriangles.length; i += 9) {
      const t = rayTri(o.x, o.y, o.z, d.x, d.y, d.z, browTriangles, i);
      if (t > 0 && t < bestT) bestT = t;
    }
    return bestT < Infinity ? bestT : -1;
  };
  const buildBrowCurve = (side: 1 | -1): THREE.Vector3[] => {
    const pts: THREE.Vector3[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const xMm = 18.5 + t * 32.5; // relaxed natural gap across bridge
      // Calm gentle feminine arch peaking around t ~ 0.65 (never surprised/worried!)
      const arch = Math.sin(Math.min(1, t * 1.02) * Math.PI * 0.85) * 2.8;
      const yMm = 32.2 + arch - t * t * 1.8;
      const origin = new THREE.Vector3((side * xMm) / 1000, yMm / 1000, 0.16);
      const dir = new THREE.Vector3(-side * 0.08, 0, -1).normalize();
      const hit = raycastBrow(origin, dir);
      if (hit > 0) pts.push(origin.addScaledVector(dir, hit));
      else pts.push(new THREE.Vector3((side * xMm) / 1000, yMm / 1000, 0.095));
    }
    return pts;
  };

  return {
    skinGeometry,
    headTriangles,
    browTriangles,
    leftEye: buildEye(1),
    rightEye: buildEye(-1),
    snapToSkin,
    sampleRadius,
    raycastSkin,
    browCurveLeft: buildBrowCurve(1),
    browCurveRight: buildBrowCurve(-1),
  };
}
