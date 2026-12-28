/**
 * Loader & evaluator for Meta's Momentum Human Rig v1.2.2 LOD 1 head-and-shoulders close-up mesh
 * (`mhr-head.body`, format FHED v1 — see `scripts/mhr/export_head.py` and `LICENSE-MHR.txt`).
 *
 * Loaded lazily only when a close-up head is requested (never bundled into the core engine).
 * Supplies real scanned eyelids (opened cleanly from MHR's bridging strip), lips, nostrils, ears,
 * 40 identity shapes (including `feminineShape`), and all 72 FACS facial expressions.
 */
import * as THREE from 'three/webgpu';
import { feminineShape } from '../people/feminine';
import type { EyeSocketInfo, HeadSurfaceData } from './headMesh';

interface ArrayEntry {
  type: 'i8' | 'u8' | 'i16' | 'u16' | 'f32';
  at: number;
  shape: number[];
  scale?: number;
}

interface SparseMeta {
  count: number;
  scale: number;
  idx: string | null;
  val: string | null;
}

interface HeadHeader {
  format: string;
  version: number;
  source: string;
  vertexCount: number;
  faceCount: number;
  originCm: [number, number, number];
  eyeGapCm: number;
  eyeCenterL: [number, number, number];
  eyeCenterR: [number, number, number];
  mouthCenter: [number, number, number];
  noseTip: [number, number, number];
  upperLidL: number[];
  lowerLidL: number[];
  upperLidR: number[];
  lowerLidR: number[];
  expressionNames: string[];
  identityShapes: SparseMeta[];
  expressionShapes: SparseMeta[];
  arrays: Record<string, ArrayEntry>;
}

/** High-level identity settings for evaluating one close-up MHR head. */
export interface MhrHeadIdentity {
  /** -1 = masculine, 0 = neutral, +1 = feminine (applies `feminineShape` from `src/experimental/people/feminine.ts`). */
  feminine?: number;
  /** Weight in standard deviations (negative = slimmer face/neck). */
  weight?: number;
  /** Extra overrides on identity shape vectors 0..39. */
  shape?: Readonly<Record<number, number>>;
  /** Optional named FACS expression weights (0..1), e.g. `{ eyesClosed_L: 0.14, lipCornerPuller_L: 0.12 }`. */
  expressions?: Readonly<Record<string, number>>;
}

export interface MhrHeadBundle {
  readonly data: HeadSurfaceData;
  /** Per-vertex region weights: R=lip, G=ear, B=nostril/noseTip, A=lid/brow. */
  readonly regions: Float32Array;
  readonly vertexCount: number;
  readonly faceCount: number;
  readonly mouthCenter: THREE.Vector3;
  readonly noseTip: THREE.Vector3;
  readonly scalpRadiusMap: (dir: THREE.Vector3) => number;
}

/** Parsed binary container for `mhr-head.body` (reusable across multiple identities). */
export class MhrHeadModel {
  readonly vertexCount: number;
  readonly faceCount: number;
  readonly expressionNames: readonly string[];
  readonly byteLength: number;
  private readonly header: HeadHeader;
  private readonly baseCm: Float32Array; // (V * 3)
  private readonly faces: Uint16Array;
  private readonly regions: Uint8Array;
  private readonly idIdx: (Uint16Array | null)[];
  private readonly idVal: (Int8Array | null)[];
  private readonly exIdx: (Uint16Array | null)[];
  private readonly exVal: (Int8Array | null)[];
  private readonly exprLookup: Map<string, number>;

  constructor(buffer: ArrayBuffer) {
    this.byteLength = buffer.byteLength;
    const view = new DataView(buffer);
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== 'FHED') throw new Error(`Invalid FHED header magic: ${magic}`);
    const headLen = view.getUint32(4, true);
    const headText = new TextDecoder().decode(new Uint8Array(buffer, 8, headLen));
    const header = JSON.parse(headText) as HeadHeader;
    if (header.format !== 'fresnel-head' || header.version !== 1) {
      throw new Error(`Unsupported fresnel-head format/version: ${header.format} v${header.version}`);
    }
    this.header = header;
    this.vertexCount = header.vertexCount;
    this.faceCount = header.faceCount;
    this.expressionNames = header.expressionNames;
    this.exprLookup = new Map(header.expressionNames.map((n, i) => [n, i]));

    const bodyStart = 8 + headLen;
    const readArr = <T extends Uint8Array | Int8Array | Uint16Array | Int16Array | Float32Array>(name: string): T => {
      const e = header.arrays[name];
      const len = e.shape.reduce((a, b) => a * b, 1);
      const off = bodyStart + e.at;
      switch (e.type) {
        case 'i8': return new Int8Array(buffer, off, len) as T;
        case 'u8': return new Uint8Array(buffer, off, len) as T;
        case 'i16': return new Int16Array(buffer, off, len) as T;
        case 'u16': return new Uint16Array(buffer, off, len) as T;
        case 'f32': return new Float32Array(buffer, off, len) as T;
      }
    };

    const baseQ = readArr<Int16Array>('base');
    const baseScale = header.arrays.base.scale ?? 1;
    this.baseCm = new Float32Array(baseQ.length);
    for (let i = 0; i < baseQ.length; i++) this.baseCm[i] = baseQ[i] * baseScale;
    this.faces = readArr<Uint16Array>('faces');
    this.regions = readArr<Uint8Array>('regions');

    this.idIdx = header.identityShapes.map((m) => (m.idx ? readArr<Uint16Array>(m.idx) : null));
    this.idVal = header.identityShapes.map((m) => (m.val ? readArr<Int8Array>(m.val) : null));
    this.exIdx = header.expressionShapes.map((m) => (m.idx ? readArr<Uint16Array>(m.idx) : null));
    this.exVal = header.expressionShapes.map((m) => (m.val ? readArr<Int8Array>(m.val) : null));
  }

  /** Approximate heap memory of decoded typed arrays + source buffer (bytes). */
  get decodedBytes(): number {
    return this.byteLength + this.baseCm.byteLength;
  }

  /** Triangle index buffer (`faceCount * 3`) for live sparse normal-delta computation. */
  getFaces(): Uint16Array {
    return this.faces;
  }

  /** Sparse vertex deltas (meters) for one named FACS expression (`0..71`). */
  getExpressionDeltaMeters(name: string): { indices: Uint16Array; deltas: Float32Array } | null {
    const idx = this.exprLookup.get(name);
    if (idx === undefined) return null;
    const idxs = this.exIdx[idx];
    const vals = this.exVal[idx];
    if (!idxs || !vals) return null;
    const sc = this.header.expressionShapes[idx].scale * 0.01; // cm -> meters
    const deltas = new Float32Array(idxs.length * 3);
    for (let i = 0; i < vals.length; i++) deltas[i] = vals[i] * sc;
    return { indices: idxs, deltas };
  }

  /** Evaluate vertex positions (meters, origin at rest eye midpoint) for an identity + expression. */
  evaluatePositionsMeters(id: MhrHeadIdentity = {}): Float32Array {
    const pos = this.baseCm.slice();
    const shape = new Float64Array(45);
    if (id.feminine) feminineShape(id.feminine, shape);
    if (id.weight) shape[0] += id.weight;
    if (id.shape) {
      for (const [k, v] of Object.entries(id.shape)) {
        const idx = Number(k);
        if (idx >= 0 && idx < 40) shape[idx] += v;
      }
    }

    // Apply identity shapes 0..39.
    for (let s = 0; s < this.header.identityShapes.length; s++) {
      const w = shape[s];
      if (!w) continue;
      const idxs = this.idIdx[s];
      const vals = this.idVal[s];
      if (!idxs || !vals) continue;
      const sc = this.header.identityShapes[s].scale * w;
      for (let i = 0; i < idxs.length; i++) {
        const o = idxs[i] * 3;
        const v3 = i * 3;
        pos[o] += vals[v3] * sc;
        pos[o + 1] += vals[v3 + 1] * sc;
        pos[o + 2] += vals[v3 + 2] * sc;
      }
    }

    // Apply FACS expressions 0..71.
    if (id.expressions) {
      for (const [name, w] of Object.entries(id.expressions)) {
        if (!w) continue;
        const idx = this.exprLookup.get(name);
        if (idx === undefined) continue;
        const idxs = this.exIdx[idx];
        const vals = this.exVal[idx];
        if (!idxs || !vals) continue;
        const sc = this.header.expressionShapes[idx].scale * w;
        for (let i = 0; i < idxs.length; i++) {
          const o = idxs[i] * 3;
          const v3 = i * 3;
          pos[o] += vals[v3] * sc;
          pos[o + 1] += vals[v3 + 1] * sc;
          pos[o + 2] += vals[v3 + 2] * sc;
        }
      }
    }

    // Convert cm -> meters.
    for (let i = 0; i < pos.length; i++) pos[i] *= 0.01;
    return pos;
  }

  /** Build a complete `HeadSurfaceData` + skin attributes + anatomical eye sockets for rendering. */
  buildHeadBundle(id: MhrHeadIdentity = {}, opts: { clay?: boolean } = {}): MhrHeadBundle {
    const pos = this.evaluatePositionsMeters(id);
    const vn = this.vertexCount;
    const regionsF = new Float32Array(vn * 4);
    const thickArr = new Float32Array(vn);
    const atArr = new Float32Array(vn * 2);
    const localMmArr = new Float32Array(vn * 3);
    const partArr = new Float32Array(vn * 2);
    const vertIdxArr = new Float32Array(vn);

    // Derive eye shift by tracking centroid shift of the eyelid corners from rest pose!
    const eyeShift = (upper: number[], lower: number[], restCenterCm: [number, number, number]): THREE.Vector3 => {
      const rest = this.baseCm;
      let dx = 0, dy = 0, dz = 0, n = 0;
      const seen = new Set<number>();
      for (const vi of [...upper, ...lower]) {
        if (seen.has(vi)) continue;
        seen.add(vi);
        dx += pos[vi * 3] - rest[vi * 3] * 0.01;
        dy += pos[vi * 3 + 1] - rest[vi * 3 + 1] * 0.01;
        dz += pos[vi * 3 + 2] - rest[vi * 3 + 2] * 0.01;
        n++;
      }
      // Subtle Z fit: keep eyeball centered cleanly behind the lid margins (adult eyeball r ~ 12.6 mm).
      return new THREE.Vector3(
        restCenterCm[0] * 0.01 + dx / Math.max(1, n),
        restCenterCm[1] * 0.01 + dy / Math.max(1, n),
        restCenterCm[2] * 0.01 + dz / Math.max(1, n),
      );
    };

    const centerL = eyeShift(this.header.upperLidL, this.header.lowerLidL, this.header.eyeCenterL);
    const centerR = eyeShift(this.header.upperLidR, this.header.lowerLidR, this.header.eyeCenterR);
    // Measure minimum distance from eye center to the actual eyelid rims so eyeballs NEVER poke through or float back!
    const fitEyeballRadius = (center: THREE.Vector3, upper: number[], lower: number[]): number => {
      let minD = Infinity;
      const p = new THREE.Vector3();
      for (const vi of [...upper, ...lower]) {
        p.set(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
        const d = p.distanceTo(center);
        if (d < minD) minD = d;
      }
      // Real eye sclera sits ~0.4–0.6 mm inside the soft eyelid margin.
      return Math.max(0.0115, Math.min(0.0136, minD - 0.00055));
    };
    const rL = fitEyeballRadius(centerL, this.header.upperLidL, this.header.lowerLidL);
    const rR = fitEyeballRadius(centerR, this.header.upperLidR, this.header.lowerLidR);

    for (let i = 0; i < vn; i++) {
      const lip = this.regions[i * 4] / 255;
      const ear = this.regions[i * 4 + 1] / 255;
      const nos = this.regions[i * 4 + 2] / 255;
      const lid = this.regions[i * 4 + 3] / 255;
      regionsF[i * 4] = lip;
      regionsF[i * 4 + 1] = ear;
      regionsF[i * 4 + 2] = nos;
      regionsF[i * 4 + 3] = lid;

      const xMm = pos[i * 3] * 1000;
      const yMm = pos[i * 3 + 1] * 1000;
      const zMm = pos[i * 3 + 2] * 1000;
      localMmArr[i * 3] = xMm;
      localMmArr[i * 3 + 1] = yMm;
      localMmArr[i * 3 + 2] = zMm;
      vertIdxArr[i] = i;

      // Face UV coordinates in mm for anatomical shader zones (lip crease, cheek blush, nose tip, T-zone).
      // Sentinels push back of skull out of front feature bells.
      atArr[i * 2] = zMm < 15 ? (xMm >= 0 ? 320 : -320) : xMm;
      atArr[i * 2 + 1] = yMm;
      partArr[i * 2] = 0; // SKIN (real MHR head uses continuous region masks instead of hard discrete part IDs)
      partArr[i * 2 + 1] = lip; // store lip mask in secondary channel as well

      // Thinness (0.14 = paper-thin backlit ear, 0.28 = nostrils, 0.36 = lips, 0.9 = thick core).
      thickArr[i] = Math.max(0.12, Math.min(1.0, 0.90 - ear * 0.74 - nos * 0.54 - lip * 0.40 - lid * 0.26));
    }

    const skinGeometry = new THREE.BufferGeometry();
    skinGeometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (!opts.clay) {
      skinGeometry.setAttribute('aAtMm', new THREE.BufferAttribute(atArr, 2));
      skinGeometry.setAttribute('aLocalMm', new THREE.BufferAttribute(localMmArr, 3));
      skinGeometry.setAttribute('aPart', new THREE.BufferAttribute(partArr, 2));
      skinGeometry.setAttribute('aRegion', new THREE.BufferAttribute(regionsF, 4));
      skinGeometry.setAttribute('aThickness', new THREE.BufferAttribute(thickArr, 1));
      skinGeometry.setAttribute('aVertIdx', new THREE.BufferAttribute(vertIdxArr, 1));
    }
    skinGeometry.setIndex(new THREE.BufferAttribute(this.faces, 1));
    skinGeometry.computeVertexNormals();

    // Build head triangles solely for the cranium/brow ray snapping (skip neck/shoulders for speed).
    const browTriList: number[] = [];
    const skullTriList: number[] = [];
    const f = this.faces;
    for (let i = 0; i < f.length; i += 3) {
      const a = f[i], b = f[i + 1], c = f[i + 2];
      const my = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
      if (my < -0.105) continue;
      const mz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
      const mx = Math.abs(pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
      skullTriList.push(
        pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
        pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
        pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
      );
      if (mz > 0.08 && my > 0.008 && my < 0.056 && mx < 0.068) {
        browTriList.push(
          pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
          pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
          pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
        );
      }
    }
    const headTriangles = Float32Array.from(skullTriList);
    const browTriangles = Float32Array.from(browTriList);

    // Moller-Trumbore ray hit helper.
    const rayTri = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tris: Float32Array, o: number): number => {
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
    };

    const raycastSkin = (o: THREE.Vector3, d: THREE.Vector3, outNormal?: THREE.Vector3): number => {
      let bestT = Infinity, bestO = -1;
      for (let i = 0; i < headTriangles.length; i += 9) {
        const t = rayTri(o.x, o.y, o.z, d.x, d.y, d.z, headTriangles, i);
        if (t > 0 && t < bestT) { bestT = t; bestO = i; }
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

    // Cranium center in MHR head space (eye midpoint is y=0, back of head ~ z=-0.095, face ~ z=+0.125).
    const skullOrigin = new THREE.Vector3(0, 0.015, 0.016);
    const azN = 64, elN = 32;
    const rGrid = new Float32Array(azN * elN);
    const tmpDir = new THREE.Vector3();
    for (let ey = 0; ey < elN; ey++) {
      const el = ((ey / (elN - 1)) - 0.5) * Math.PI * 0.96;
      const ce = Math.cos(el), se = Math.sin(el);
      for (let ax = 0; ax < azN; ax++) {
        const az = (ax / azN) * Math.PI * 2;
        tmpDir.set(Math.sin(az) * ce, se, Math.cos(az) * ce);
        const t = raycastSkin(skullOrigin, tmpDir);
        rGrid[ey * azN + ax] = t > 0.055 && t < 0.124 ? t : 0.092;
      }
    }
    // Keep exact outer skull envelope (never shrink convex forehead/occiput inward below real triangles!).
    const rSmooth = new Float32Array(azN * elN);
    for (let ey = 0; ey < elN; ey++) {
      for (let ax = 0; ax < azN; ax++) {
        let sum = 0, cnt = 0, maxR = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = Math.max(0, Math.min(elN - 1, ey + dy));
          for (let dx = -1; dx <= 1; dx++) {
            const nx = (ax + dx + azN) % azN;
            const rv = rGrid[ny * azN + nx];
            sum += rv; cnt++;
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && rv > maxR) maxR = rv;
          }
        }
        // Blend heavily toward local max so hair roots NEVER burrow beneath MHR skin triangles!
        const avg = sum / cnt;
        rSmooth[ey * azN + ax] = Math.max(rGrid[ey * azN + ax], avg * 0.65 + maxR * 0.35);
      }
    }
    rGrid.set(rSmooth);

    const sampleRadius = (dir: THREE.Vector3): number => {
      const d = tmpDir.copy(dir).normalize();
      let az = Math.atan2(d.x, d.z);
      if (az < 0) az += Math.PI * 2;
      const el = Math.asin(Math.max(-0.98, Math.min(0.98, d.y)));
      const u = (az / (Math.PI * 2)) * azN;
      const v = Math.max(0, Math.min(elN - 1.001, (el / (Math.PI * 0.96) + 0.5) * (elN - 1)));
      const i0 = Math.floor(u) % azN, i1 = (i0 + 1) % azN, tu = u - Math.floor(u);
      const j0 = Math.floor(v), j1 = Math.min(elN - 1, j0 + 1), tv = v - j0;
      const r00 = rGrid[j0 * azN + i0], r10 = rGrid[j0 * azN + i1];
      const r01 = rGrid[j1 * azN + i0], r11 = rGrid[j1 * azN + i1];
      return (r00 * (1 - tu) + r10 * tu) * (1 - tv) + (r01 * (1 - tu) + r11 * tu) * tv;
    };

    const snapToSkin = (dir: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 => {
      const d = tmpDir.copy(dir).normalize();
      return out.copy(skullOrigin).addScaledVector(d, sampleRadius(d));
    };

    const buildEye = (side: 1 | -1, center: THREE.Vector3, radius: number, upIdx: number[], loIdx: number[]): EyeSocketInfo => {
      const upperLid = upIdx.map((vi) => new THREE.Vector3(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]));
      const lowerLid = loIdx.map((vi) => new THREE.Vector3(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]));
      return {
        side,
        center,
        radius,
        innerCorner: upperLid[0],
        outerCorner: upperLid[upperLid.length - 1],
        upperLid,
        lowerLid,
      };
    };

    // Sample anatomical eyebrow arches with a natural ~1 eye-width glabella gap (~37 mm inner-corner separation).
    const buildBrowCurve = (side: 1 | -1): THREE.Vector3[] => {
      const eye = side > 0 ? centerL : centerR;
      const fem = Math.max(0, id.feminine ?? 0);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = eye.x + side * (-0.0124 + t * 0.0360);
        const arch = Math.sin(Math.min(1, t * 1.06) * Math.PI * 0.86) * (0.0014 + fem * 0.0012);
        const y = eye.y + 0.0146 + fem * 0.0005 + arch - t * t * 0.0026;
        const origin = new THREE.Vector3(x, y, 0.19);
        const dir = new THREE.Vector3(-side * 0.08, 0, -1).normalize();
        let bestT = Infinity;
        for (let k = 0; k < browTriangles.length; k += 9) {
          const hit = rayTri(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, browTriangles, k);
          if (hit > 0 && hit < bestT) bestT = hit;
        }
        pts.push(bestT < Infinity ? origin.addScaledVector(dir, bestT) : new THREE.Vector3(x, y, 0.125));
      }
      return pts;
    };

    return {
      data: {
        skinGeometry,
        headTriangles,
        browTriangles,
        leftEye: buildEye(1, centerL, rL, this.header.upperLidL, this.header.lowerLidL),
        rightEye: buildEye(-1, centerR, rR, this.header.upperLidR, this.header.lowerLidR),
        snapToSkin,
        sampleRadius,
        raycastSkin,
        browCurveLeft: buildBrowCurve(1),
        browCurveRight: buildBrowCurve(-1),
      },
      regions: regionsF,
      vertexCount: this.vertexCount,
      faceCount: this.faceCount,
      mouthCenter: new THREE.Vector3(...this.header.mouthCenter).multiplyScalar(0.01),
      noseTip: new THREE.Vector3(...this.header.noseTip).multiplyScalar(0.01),
      scalpRadiusMap: sampleRadius,
    };
  }
}

/** Convenience helper to fetch and decode `mhr-head.body` only when a close-up view opens. */
export async function loadMhrHeadModel(url: string | URL): Promise<MhrHeadModel> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch MHR close-up head (${res.status}): ${url}`);
  return new MhrHeadModel(await res.arrayBuffer());
}
