/**
 * Loader & evaluator for Meta's Momentum Human Rig v1.2.2 LOD 1 head-and-shoulders close-up mesh
 * (`mhr-head.body`, format FHED v1 — see `scripts/mhr/export_head.py` and `LICENSE-MHR.txt`).
 *
 * Loaded lazily only when a close-up head is requested (never bundled into the core engine).
 * Supplies real scanned eyelids (opened cleanly from MHR's bridging strip), lips, nostrils, ears,
 * 40 identity shapes (including `feminineShape`), and all 72 FACS facial expressions.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, sin, vec3, vec4 } from 'three/tsl';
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

/** Parametric facial proportion refinements applied smoothly on top of MHR's average scan shapes. */
export interface FaceDesignProfile {
  /** 0..0.25: narrows lower jaw corners smoothly into a softer oval/heart silhouette. */
  jawNarrow?: number;
  /** 0..0.25: tapers & softens chin width and slight vertical projection. */
  chinSoft?: number;
  /** Meters (0..0.006): subtly lifts high cheekbones. */
  cheekLift?: number;
  /** Meters (0..0.005): gentle mid-cheek fullness. */
  cheekFull?: number;
  /** Meters (0..0.005): compacts long midface slightly (lifts mouth/chin toward eyes). */
  midfaceCompact?: number;
  /** Multiplier (0.95..1.14): modest natural eye aperture & socket scale. */
  eyeScale?: number;
  /** Meters (0..0.004): slightly wider-set eyes. */
  eyeSpacing?: number;
  /** Meters (-0.001..0.002): delicate outer eye-corner lift. */
  eyeCornerLift?: number;
  /** 0..0.25: refines/narrows alar nose width keeping a soft rounded tip. */
  noseNarrow?: number;
  /** Meters (0..0.003): gently refines/lifts nose tip & bridge definition. */
  noseLift?: number;
  /** 0..0.30: subtly fuller defined upper & lower lips. */
  lipFull?: number;
  /** 0..0.28: slims MHR's thick neck column gracefully. */
  neckSlim?: number;
  /** Meters (0..0.012): gently lengthens the neck/lowers collar line. */
  neckLengthen?: number;
  /** Meters (-0.004..0.004): subtly rounds forehead width/fullness. */
  foreheadFull?: number;
}

/** High-level identity settings for evaluating one close-up MHR head. */
export interface MhrHeadIdentity {
  /** -1 = masculine, 0 = neutral, +1 = feminine (applies `feminineShape` from `src/experimental/people/feminine.ts`). */
  feminine?: number;
  /** Weight in standard deviations (negative = slimmer face/neck). */
  weight?: number;
  /** Extra overrides on identity shape vectors 0..39. */
  shape?: Readonly<Record<number, number>>;
  /** Optional smooth anatomical proportion sculpting (`Job 198`). */
  faceDesign?: FaceDesignProfile;
  /** Optional named FACS expression weights (0..1), e.g. `{ eyesClosed_L: 0.14, lipCornerPuller_L: 0.12 }`. */
  expressions?: Readonly<Record<string, number>>;
}

const gBell = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number): number =>
  Math.exp(-0.5 * ((dx / sx) ** 2 + (dy / sy) ** 2 + (dz / sz) ** 2));

/**
 * Smoothly sculpts MHR's evaluated positions (meters, eye midpoint = 0) into designed adult
 * proportions without creating creases or breaking FACS/skinning symmetry.
 */
function applyFaceDesign(
  pos: Float32Array,
  eyeL: [number, number, number],
  eyeR: [number, number, number],
  d: FaceDesignProfile,
): void {
  const jawNarrow = d.jawNarrow ?? 0;
  const chinSoft = d.chinSoft ?? 0;
  const cheekLift = d.cheekLift ?? 0;
  const cheekFull = d.cheekFull ?? 0;
  const midface = d.midfaceCompact ?? 0;
  const eyeScale = d.eyeScale ?? 1;
  const eyeSpacing = d.eyeSpacing ?? 0;
  const eyeCornerLift = d.eyeCornerLift ?? 0;
  const noseNarrow = d.noseNarrow ?? 0;
  const noseLift = d.noseLift ?? 0;
  const lipFull = d.lipFull ?? 0;
  const neckSlim = d.neckSlim ?? 0;
  const neckLengthen = d.neckLengthen ?? 0;
  const foreheadFull = d.foreheadFull ?? 0;

  const exL = eyeL[0] * 0.01, eyL = eyeL[1] * 0.01, ezL = eyeL[2] * 0.01;
  const exR = eyeR[0] * 0.01, eyR = eyeR[1] * 0.01, ezR = eyeR[2] * 0.01;
  const vn = pos.length / 3;

  for (let i = 0; i < vn; i++) {
    const o = i * 3;
    let x = pos[o], y = pos[o + 1], z = pos[o + 2];
    const ax = Math.abs(x);

    // 1. Midface compaction (gently lifts nose base, lips, jaw & chin toward eyes).
    if (midface !== 0 && y < -0.010 && z > 0.010) {
      const mW = Math.min(1, (-0.010 - y) / 0.055) * Math.max(0, 1 - Math.max(0, -0.105 - y) / 0.05) * Math.max(0, Math.min(1, (z - 0.010) / 0.06));
      y += midface * mW;
    }

    // 2. Slim & gently lengthen neck (strictly below jawline, leaving chin tip untouched).
    if ((neckSlim !== 0 || neckLengthen !== 0) && y < -0.088) {
      const neckT = Math.max(0, Math.min(1, (-0.088 - y) / 0.042));
      const shoulderFade = Math.max(0, Math.min(1, (y - (-0.195)) / 0.045));
      const sideBack = z < 0.075 ? 1 : Math.max(0, 1 - (z - 0.075) / 0.045);
      const nw = neckT * shoulderFade * sideBack;
      if (neckSlim !== 0) {
        x *= 1 - neckSlim * nw;
        z = 0.005 + (z - 0.005) * (1 - neckSlim * 0.52 * nw);
      }
      if (neckLengthen !== 0 && y < -0.125) {
        const dropT = Math.max(0, Math.min(1, (-0.125 - y) / 0.06));
        y -= neckLengthen * dropT;
      }
    }

    // 3. Narrower softer jaw angles & tapered rounded chin.
    if (jawNarrow !== 0 && y > -0.120 && y < -0.025 && z > -0.020) {
      const jawW = gBell(ax - 0.050, y + 0.068, z - 0.052, 0.036, 0.032, 0.048);
      x *= 1 - jawNarrow * jawW;
    }
    if (chinSoft !== 0 && y > -0.125 && y < -0.068 && z > 0.055) {
      const cW = gBell(x, y + 0.095, z - 0.118, 0.034, 0.024, 0.038);
      x *= 1 - chinSoft * 1.15 * cW;
      y += chinSoft * 0.012 * cW;
    }

    // 4. Higher cheekbones & subtle mid-cheek fullness.
    if ((cheekLift !== 0 || cheekFull !== 0) && z > 0.045) {
      const ckW = gBell(ax - 0.044, y + 0.019, z - 0.092, 0.024, 0.018, 0.032);
      y += cheekLift * ckW;
      z += cheekFull * ckW;
      x += Math.sign(x) * cheekFull * 0.45 * ckW;
    }

    // 5. Gently wider-set, slightly larger eyes & calm subtle outer-corner lift.
    if (eyeScale !== 1 || eyeSpacing !== 0 || eyeCornerLift !== 0) {
      const isLeft = x >= 0;
      const ex = isLeft ? exL : exR;
      const ey = isLeft ? eyL : eyR;
      const ez = isLeft ? ezL : ezR;
      const dx = x - ex, dy = y - ey, dz = z - ez;
      const eW = gBell(dx, dy, dz, 0.023, 0.014, 0.024);
      if (eW > 0.002) {
        if (eyeSpacing !== 0) x += (isLeft ? 1 : -1) * eyeSpacing * eW;
        if (eyeScale !== 1) {
          const s = (eyeScale - 1) * eW;
          x += dx * s * 0.55;
          y += dy * s * 1.15;
        }
        if (eyeCornerLift !== 0) {
          const outer = Math.max(0, Math.min(1, ((isLeft ? dx : -dx) + 0.004) / 0.020));
          y += eyeCornerLift * outer * eW;
        }
      }
    }

    // 6. Refined smaller nose (narrower wings/alar, softer tip, clear bridge).
    if ((noseNarrow !== 0 || noseLift !== 0) && z > 0.105 && y > -0.052 && y < 0.004 && ax < 0.028) {
      const alarW = gBell(x, y + 0.036, z - 0.136, 0.018, 0.013, 0.024);
      const bridgeW = gBell(x, y + 0.016, z - 0.138, 0.011, 0.018, 0.018);
      if (noseNarrow !== 0) {
        x *= 1 - noseNarrow * (alarW * 1.05 + bridgeW * 0.45);
        z -= noseNarrow * 0.010 * gBell(x, y + 0.038, z - 0.152, 0.014, 0.012, 0.016);
      }
      if (noseLift !== 0) {
        y += noseLift * alarW;
        z += noseLift * 0.35 * bridgeW;
      }
    }

    // 7. Fuller, softly defined upper & lower lips.
    if (lipFull !== 0 && z > 0.100 && y > -0.088 && y < -0.048 && ax < 0.030) {
      const upLip = gBell(x, y + 0.062, z - 0.138, 0.017, 0.006, 0.016);
      const loLip = gBell(x, y + 0.075, z - 0.136, 0.018, 0.007, 0.016);
      y += lipFull * 0.0065 * upLip - lipFull * 0.0070 * loLip;
      z += lipFull * 0.0075 * (upLip + loLip);
    }

    // 8. Soft forehead shaping.
    if (foreheadFull !== 0 && y > 0.025 && y < 0.095 && z > 0.020) {
      const fW = gBell(x, y - 0.056, z - 0.075, 0.062, 0.034, 0.046);
      z += foreheadFull * fW;
    }

    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
  }
}

/**
 * Curved natural ivory upper & lower teeth arcs tucked cleanly behind MHR's rest lips
 * (hidden when mouth is closed; revealed naturally during wide smile with `jawDrop` / `upperLipRaiser`).
 */
export function buildSmileTeeth(mouthCenter: THREE.Vector3): { group: THREE.Group; setSmileOpen(v: number): void; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'face-close-teeth';
  const makeArch = (yOff: number, zOff: number, rX: number, rZ: number, h: number, tint: number, isTeeth = true, arcSpan = 2.45): { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material } => {
    const segU = 28;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segU; i++) {
      const t = i / segU;
      const a = (t - 0.5) * arcSpan;
      const x = Math.sin(a) * rX;
      const z = mouthCenter.z + zOff + (Math.cos(a) - 1) * rZ;
      pos.push(x, mouthCenter.y + yOff - h * 0.5, z);
      pos.push(x, mouthCenter.y + yOff + h * 0.5, z);
      uv.push(t, 0, t, 1);
      if (i < segU) {
        const b = i * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    if (!isTeeth) {
      const mat = new THREE.MeshBasicNodeMaterial({ color: tint, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      return { mesh, geo, mat };
    }
    const mat = new THREE.MeshStandardNodeMaterial({ color: tint, roughness: 0.30, metalness: 0.0, side: THREE.DoubleSide });
    const tc = new THREE.Color(tint);
    const toothU = attribute('uv', 'vec2').x;
    const toothV = attribute('uv', 'vec2').y;
    const seam = float(0.80).add(float(0.20).mul(sin(toothU.mul(Math.PI * 14)).abs().pow(0.32)));
    const gumShade = float(0.82).add(float(0.18).mul(float(1).sub(toothV)));
    const cornerAO = float(0.76).add(float(0.24).mul(sin(toothU.mul(Math.PI)).pow(0.5)));
    mat.colorNode = vec4(vec3(tc.r, tc.g, tc.b).mul(seam.mul(gumShade).mul(cornerAO)), 1.0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return { mesh, geo, mat };
  };
  // Full-width natural dental arch tucked cleanly BEHIND outer lip corners so lips frame the smile!
  const upper = makeArch(0.0042, -0.0076, 0.0225, 0.0110, 0.0072, 0xf2ece1, true, 2.15);
  const lower = makeArch(-0.0050, -0.0098, 0.0210, 0.0105, 0.0054, 0xd8d0c0, true, 2.05);
  const backing = makeArch(0.0002, -0.0124, 0.0210, 0.0110, 0.0155, 0x220a0d, false, 2.00);
  group.add(backing.mesh, upper.mesh, lower.mesh);
  group.visible = false;
  return {
    group,
    setSmileOpen(v: number) {
      const k = Math.max(0, Math.min(1, v));
      group.visible = k > 0.08;
      lower.mesh.position.y = -k * 0.0020;
    },
    dispose() {
      upper.geo.dispose(); upper.mat.dispose();
      lower.geo.dispose(); lower.mat.dispose();
      backing.geo.dispose(); backing.mat.dispose();
    },
  };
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
  private readonly openMouthFaces: Uint16Array;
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

    // Strip the ~30 hidden mouth-seam bridge triangles that MHR stitches across closed lips
    // (rest span < 2 mm, stretch > 8 mm under `jawDrop`) so smiles open cleanly to show real teeth!
    const jawIdx = this.exprLookup.get('jawDrop');
    if (jawIdx !== undefined && this.exIdx[jawIdx] && this.exVal[jawIdx]) {
      const openCm = this.baseCm.slice();
      const ii = this.exIdx[jawIdx]!;
      const vv = this.exVal[jawIdx]!;
      const sc = this.header.expressionShapes[jawIdx].scale;
      for (let k = 0; k < ii.length; k++) {
        const o = ii[k] * 3;
        openCm[o] += vv[k * 3] * sc;
        openCm[o + 1] += vv[k * 3 + 1] * sc;
        openCm[o + 2] += vv[k * 3 + 2] * sc;
      }
      const keep: number[] = [];
      for (let f = 0; f < this.faces.length; f += 3) {
        const a = this.faces[f], b = this.faces[f + 1], c = this.faces[f + 2];
        const mx = Math.abs(this.baseCm[a * 3] + this.baseCm[b * 3] + this.baseCm[c * 3]) / 3;
        const my = (this.baseCm[a * 3 + 1] + this.baseCm[b * 3 + 1] + this.baseCm[c * 3 + 1]) / 3;
        const mz = (this.baseCm[a * 3 + 2] + this.baseCm[b * 3 + 2] + this.baseCm[c * 3 + 2]) / 3;
        if (mx < 3.0 && my > -7.6 && my < -6.0 && mz > 11.0) {
          const rSpan = Math.max(this.baseCm[a * 3 + 1], this.baseCm[b * 3 + 1], this.baseCm[c * 3 + 1])
            - Math.min(this.baseCm[a * 3 + 1], this.baseCm[b * 3 + 1], this.baseCm[c * 3 + 1]);
          const oSpan = Math.max(openCm[a * 3 + 1], openCm[b * 3 + 1], openCm[c * 3 + 1])
            - Math.min(openCm[a * 3 + 1], openCm[b * 3 + 1], openCm[c * 3 + 1]);
          if (oSpan - rSpan > 0.8) continue; // drop hidden lip-bridge curtain!
        }
        keep.push(a, b, c);
      }
      this.openMouthFaces = Uint16Array.from(keep);
    } else {
      this.openMouthFaces = this.faces;
    }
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
    // Apply smooth anatomical proportion design BEFORE eye sockets/brows/hair snap to skin!
    if (id.faceDesign) applyFaceDesign(pos, this.header.eyeCenterL, this.header.eyeCenterR, id.faceDesign);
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
    skinGeometry.setIndex(new THREE.BufferAttribute(this.openMouthFaces, 1));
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

    // Sample anatomical eyebrow arches with a calm, level-to-softly-arched rest contour (never worried/drooping).
    const buildBrowCurve = (side: 1 | -1): THREE.Vector3[] => {
      const eye = side > 0 ? centerL : centerR;
      const fem = Math.max(0, id.feminine ?? 0);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = eye.x + side * (-0.0148 + t * 0.0410);
        const arch = Math.sin(Math.min(1, t) * Math.PI) * (0.0020 + fem * 0.0018);
        const y = eye.y + 0.0128 + fem * 0.0006 + arch + t * 0.0011 - t * t * 0.0012;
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

    // Derive exact mouth parting slit center directly from deformed lip vertices (matches real smile opening!).
    let mYSum = 0, mZSum = 0, mCnt = 0;
    for (let i = 0; i < vn; i++) {
      if (regionsF[i * 4] > 0.72 && Math.abs(pos[i * 3]) < 0.010 && pos[i * 3 + 2] > 0.120) {
        mYSum += pos[i * 3 + 1];
        mZSum += pos[i * 3 + 2];
        mCnt++;
      }
    }
    const mouthCenter = mCnt > 0
      ? new THREE.Vector3(0, mYSum / mCnt - 0.0010, mZSum / mCnt)
      : new THREE.Vector3(0, -0.068, 0.138);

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
      mouthCenter,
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
