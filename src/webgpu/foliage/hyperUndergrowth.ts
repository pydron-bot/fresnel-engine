/**
 * Game-budget botanical undergrowth suite (v2):
 *  - **Realistic curved-blade Grass clumps** (multi-blade tapered arched tufts, smooth upward-blended
 *    normals, root-to-tip earthy->lush->straw gradient, world-space patchiness, distance sink fade,
 *    wind waves & subtle golden backlit transmission — **1 instanced draw!**)
 *  - **Tall Ornamental Wild Grass / Sedge** (sweeping fountain clumps with golden seed-head tips — **1 draw!**)
 *  - **Broadleaf Shrubs / Bushes** (volumetric multi-card dome with bent spherical normals & dark core — **1 draw!**)
 *  - **Trimmed Park Hedges** (architectural beveled hedge block with leafy relief — ideal for Curbside — **1 draw!**)
 *  - **Wildflower / Perennial Clumps** (varied buttercup / lavender / daisy / coral blossoms on stems — **1 draw!**)
 *  - **Clover / Ivy Groundcover Mats** (creeping root-transition patches — **1 draw!**)
 *  - **Upgraded Woodland Ferns** (deeper olive-green arched fronds, zero neon lime — **1 draw!**)
 *
 * All atlas-based types share ONE 2×2 `undergrowthAtlas` texture set from `buildHyperTextureLibrary`.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cross, dot, float, Fn,
  length, max, mix, normalWorldGeometry, normalize, positionGeometry, positionWorld, pow,
  select, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '../core/tex';
import { fx } from '../core/shaderfx';
import type { WindField } from './wind';
import type { Season } from './trees';
import { UNDERGROWTH_ATLAS_QUAD, type HyperTextureLibrary } from './hyperTextures';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface UndergrowthSpot {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  /** Optional tint seed [0..1] (used for flower species hue, grass patch tint, etc.). */
  seed?: number;
  /** Optional non-uniform height factor (defaults to 1). */
  scaleY?: number;
}

export interface HedgeSpot extends UndergrowthSpot {
  /** Length along local X (default 3.0 m). */
  length?: number;
  /** Depth along local Z (default 1.0 m). */
  depth?: number;
  /** Height along Y (default 1.05 m). */
  height?: number;
}

export interface HyperUndergrowthLayout {
  grass: UndergrowthSpot[];
  tallGrass: UndergrowthSpot[];
  shrubs: UndergrowthSpot[];
  hedges: HedgeSpot[];
  flowers: UndergrowthSpot[];
  groundcover: UndergrowthSpot[];
  ferns: UndergrowthSpot[];
}

export interface HyperUndergrowthOptions {
  season: Season;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  windAnim: boolean;
  snow: number;
  wetness: number;
  sssStrength: number;
  showGrass?: boolean;
  showShrubs?: boolean;
  showDetails?: boolean;
  /** Distance (m) where grass starts sinking smoothly into ground turf. */
  grassFadeStart?: number;
  /** Distance (m) where grass finishes sinking cleanly to zero. */
  grassFadeEnd?: number;
}

export interface HyperUndergrowthStats {
  grassClumps: number;
  tallGrassClumps: number;
  shrubs: number;
  hedges: number;
  flowers: number;
  groundcover: number;
  ferns: number;
  drawCalls: number;
  triangles: number;
}

export interface HyperUndergrowth {
  group: THREE.Group;
  stats(): HyperUndergrowthStats;
  update(opts: HyperUndergrowthOptions): void;
  dispose(): void;
}

function remapToUnderQuad(geo: THREE.BufferGeometry, kind: keyof typeof UNDERGROWTH_ATLAS_QUAD): void {
  const [qx, qy] = UNDERGROWTH_ATLAS_QUAD[kind];
  const inset = 0.015;
  const span = 0.5 - inset * 2;
  const ox = qx * 0.5 + inset;
  const oy = qy * 0.5 + inset;
  const uvs = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvs.count; i++) {
    uvs.setXY(i, ox + uvs.getX(i) * span, oy + uvs.getY(i) * span);
  }
}

/** Build a single tapered curved grass blade (2 segments = 3 tris — crisp arc at tiny budget!). */
function addBlade(
  pos: number[], nrm: number[], col: number[], uvs: number[], idx: number[],
  bx: number, bz: number, yaw: number, h: number, wBase: number, lean: number,
  seed: number, tipBoost: number,
): void {
  const baseV = pos.length / 3;
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  const rx = ca, rz = sa;     // width axis
  const fx = -sa, fz = ca;    // curve-out forward axis
  const rows = [0, 0.52, 1.0];

  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    const hw = wBase * (i === 0 ? 1.0 : i === 1 ? 0.62 : 0.0);
    const out = lean * t * t;
    const py = h * t * (1 - lean * 0.28 * t * t);
    // Slight smooth vertical normal bias keeps entire meadow silky under grazing sunlight!
    const ny = 0.94 + 0.05 * t;
    const nx = fx * (0.20 + 0.12 * t);
    const nz = fz * (0.20 + 0.12 * t);
    const inv = 1 / Math.hypot(nx, ny, nz);

    // Bright natural base prevents dark speckles when viewed from high aerial/top-down cameras!
    const r = i === 0 ? 0.78 : i === 1 ? 0.98 : 1.12 * tipBoost;
    const g = i === 0 ? 0.84 : i === 1 ? 1.02 : 1.14 * tipBoost;
    const b = i === 0 ? 0.62 : i === 1 ? 0.82 : 0.92 * tipBoost;

    if (i < 2) {
      for (const s of [-1, 1]) {
        pos.push(bx + rx * hw * s + fx * out, py, bz + rz * hw * s + fz * out);
        nrm.push((nx + rx * s * 0.24) * inv, ny * inv, (nz + rz * s * 0.24) * inv);
        col.push(r, g, b);
        uvs.push(s > 0 ? 1 : 0, t);
      }
    } else {
      pos.push(bx + fx * out, py, bz + fz * out);
      nrm.push(nx * inv, ny * inv, nz * inv);
      col.push(r, g, b);
      uvs.push(seed, 1);
    }
  }
  idx.push(baseV, baseV + 1, baseV + 3, baseV, baseV + 3, baseV + 2, baseV + 2, baseV + 3, baseV + 4);
}

/** Build a natural curved multi-blade grass clump (6 tapered curved blades = 18 tris/clump!). */
export function buildGrassClumpGeometry(blades = 7, height = 0.30, width = 0.044, spread = 0.34, leanMul = 0.30): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + hash2(i, 19) * 0.65;
    // Place inner core blades near center so clumps fill out instead of reading as hollow rings from top-down!
    const d = i < 2 ? spread * (0.04 + hash2(i, 31) * 0.22) : spread * (0.26 + hash2(i, 31) * 0.74);
    const bx = Math.cos(a) * d;
    const bz = Math.sin(a) * d;
    const h = height * (0.64 + hash2(i, 43) * 0.62);
    const lean = leanMul * (0.55 + hash2(i, 59) * 0.90);
    const yaw = a + (hash2(i, 71) - 0.5) * 0.9;
    addBlade(pos, nrm, col, uvs, idx, bx, bz, yaw, h, width * (0.85 + hash2(i, 83) * 0.35), lean, hash2(i, 97), 0.92 + hash2(i, 101) * 0.20);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** Build a tall sweeping ornamental sedge / wild grass fountain clump (8 arching blades = 24 tris). */
export function buildTallGrassGeometry(): THREE.BufferGeometry {
  return buildGrassClumpGeometry(8, 0.88, 0.036, 0.16, 0.58);
}

/** Build a cupped V-folded quad/card (4 tris). */
function buildCard(width: number, length: number, arch: number, vFold: number, center = true): THREE.BufferGeometry {
  const segW = 2, segL = 1;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let iz = 0; iz <= segL; iz++) {
    const v = iz / segL;
    const z = center ? (v - 0.5) * length : v * length;
    const bt = center ? (v - 0.5) * 2 : v;
    const droop = -arch * bt * bt + (center ? arch * 0.3 : arch * 0.2 * v);
    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW;
      const wing = Math.abs(u - 0.5) * 2;
      pos.push((u - 0.5) * width, droop + wing * vFold, z);
      uvs.push(u, v);
    }
  }
  idx.push(0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function paintVolume(
  raw: THREE.BufferGeometry,
  center: THREE.Vector3,
  radius: number,
  normalBlend: number,
  quad: keyof typeof UNDERGROWTH_ATLAS_QUAD,
  aoFloor = 0.26,
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  remapToUnderQuad(g, quad);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const hAttr = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const lx = px - center.x, ly = py - center.y, lz = pz - center.z;
    const d = Math.hypot(lx, ly * 1.05, lz) / Math.max(0.2, radius);
    const up = Math.max(0, Math.min(1, (ly / Math.max(0.2, radius)) * 0.55 + 0.5));
    const ao = Math.max(aoFloor, Math.min(1.0, aoFloor + Math.min(1, d) * 0.42 + up * (1 - aoFloor - 0.34)));
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao;
    cols[i * 3 + 2] = ao;
    hAttr[i] = Math.max(0, Math.min(1, py / Math.max(0.25, radius * 1.8)));

    const bl = Math.max(1e-4, Math.hypot(lx, ly + radius * 0.22, lz));
    const nx = nrm.getX(i) * (1 - normalBlend) + (lx / bl) * normalBlend;
    const ny = nrm.getY(i) * (1 - normalBlend) + ((ly + radius * 0.22) / bl) * normalBlend;
    const nz = nrm.getZ(i) * (1 - normalBlend) + (lz / bl) * normalBlend;
    const nl = Math.max(1e-4, Math.hypot(nx, ny, nz));
    nrm.setXYZ(i, nx / nl, ny / nl, nz / nl);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('aHeight', new THREE.Float32BufferAttribute(hAttr, 1));
  return g;
}

/** Build a volumetric rounded broadleaf shrub / boxwood bush (10 crossed cupped cards = 40 tris!). */
export function buildShrubGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const center = new THREE.Vector3(0, 0.58, 0);
  const golden = 2.3999632;
  const euler = new THREE.Euler();
  const q = new THREE.Quaternion();

  for (let i = 0; i < 10; i++) {
    const t = (i + 0.5) / 10;
    const yaw = i * golden;
    const pitch = (i % 3 === 0) ? 0.32 : (t - 0.45) * 1.25;
    euler.set(pitch, yaw, (i % 2 === 0 ? 1 : -1) * 0.35, 'YXZ');
    q.setFromEuler(euler);
    const g = buildCard(1.22, 1.12, 0.16, 0.14 * (i % 2 === 0 ? 1 : -1), true);
    g.applyQuaternion(q);
    g.translate(Math.cos(yaw) * 0.24, 0.52 + (t - 0.4) * 0.36, Math.sin(yaw) * 0.24);
    parts.push(paintVolume(g, center, 0.92, 0.84, 'shrub', 0.48));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Build a crisp chamfered trimmed park hedge block with subtle leafy overhang cards (~68 tris). */
export function buildHedgeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Unit hedge (length 1 along X, height 1 along Y, depth 1 along Z) — scaled per instance!
  const core = new THREE.BoxGeometry(0.96, 0.92, 0.92, 2, 2, 2);
  core.translate(0, 0.46, 0);
  // Gently bevel top shoulders so sunlight rolls softly over the trimmed hedge top
  const cp = core.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cp.count; i++) {
    if (cp.getY(i) > 0.82) {
      cp.setZ(i, cp.getZ(i) * 0.86);
      cp.setX(i, cp.getX(i) * 0.94);
    }
  }
  core.computeVertexNormals();
  // Map box faces tightly inside the guaranteed-opaque dark leafy center circle!
  const uvAttr = core.attributes.uv as THREE.BufferAttribute;
  const [qx, qy] = UNDERGROWTH_ATLAS_QUAD.shrub;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, qx * 0.5 + 0.19 + uvAttr.getX(i) * 0.12, qy * 0.5 + 0.19 + uvAttr.getY(i) * 0.12);
  }
  const coreNI = core.toNonIndexed();
  core.dispose();
  const n = coreNI.attributes.position.count;
  const cols = new Float32Array(n * 3);
  const hAttr = new Float32Array(n);
  const p = coreNI.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < n; i++) {
    const y = p.getY(i);
    const ao = 0.34 + 0.62 * Math.max(0, Math.min(1, y));
    cols[i * 3] = ao * 0.78;
    cols[i * 3 + 1] = ao * 0.84;
    cols[i * 3 + 2] = ao * 0.74;
    hAttr[i] = y;
  }
  coreNI.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  coreNI.setAttribute('aHeight', new THREE.Float32BufferAttribute(hAttr, 1));
  parts.push(coreNI);

  // Perimeter leafy tuft cards break up the straight box silhouette cleanly!
  const sideCards: [number, number, number, number, number][] = [
    [-0.28, 0.55, 0.46, 0, 0.55], [0.28, 0.58, 0.46, 0.1, 0.55],
    [-0.26, 0.54, -0.46, Math.PI, 0.55], [0.26, 0.58, -0.46, Math.PI - 0.1, 0.55],
    [0, 0.90, 0, 0, 0.82],
  ];
  for (const [cx, cy, cz, yaw, tilt] of sideCards) {
    const g = buildCard(0.68, 0.58, 0.06, 0.05, true);
    g.rotateX(tilt);
    g.rotateY(yaw);
    g.translate(cx, cy, cz);
    parts.push(paintVolume(g, new THREE.Vector3(0, 0.5, 0), 0.75, 0.76, 'shrub', 0.40));
    g.dispose();
  }

  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p0) => p0.dispose());
  return merged;
}

/** Build a delicate pinpoint wildflower clump (RDR2-scale tiny blossoms nestled in grass = 12 tris!). */
export function buildFlowerClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const headPositions: [number, number, number, number, number][] = [
    [0, 0.28, 0, 0.22, 0.2],
    [0.24, 0.23, 0.18, 0.38, 1.8],
    [-0.22, 0.21, -0.15, 0.34, 4.0],
  ];
  for (const [hx, hy, hz, tilt, yaw] of headPositions) {
    const g = buildCard(0.22, 0.22, 0.025, 0.03, true);
    g.rotateX(tilt);
    g.rotateY(yaw);
    g.translate(hx, hy, hz);
    const pv = paintVolume(g, new THREE.Vector3(0, 0.25, 0), 0.45, 0.72, 'flowers', 0.68);
    parts.push(pv);
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Build a low creeping clover / ivy groundcover patch (3 gently arched low cards = 12 tris!). */
export function buildGroundcoverGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = buildCard(1.05, 1.05, 0.08, 0.04, true);
    g.rotateY((i / 3) * Math.PI * 2 + 0.3);
    g.rotateX(0.08 * (i % 2 === 0 ? 1 : -1));
    g.translate(Math.cos(i * 2.1) * 0.16, 0.06 + i * 0.015, Math.sin(i * 2.1) * 0.16);
    parts.push(paintVolume(g, new THREE.Vector3(0, 0.0, 0), 0.85, 0.85, 'groundcover', 0.56));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Build a natural woodland fern clump using the packed `undergrowthAtlas` (5 fronds = 20 tris!). */
export function buildUnderFernGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2 + hash2(i, 7) * 0.35;
    const len = 0.68 + hash2(i, 13) * 0.32;
    const g = buildCard(len * 0.46, len, 0.32, -0.05, false);
    g.rotateX(-0.54 - hash2(i, 23) * 0.22);
    g.rotateY(yaw);
    parts.push(paintVolume(g, new THREE.Vector3(0, 0.22, 0), 0.72, 0.72, 'fern', 0.42));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

// Authentic desaturated RDR2 sage-olive & warm dry straw seasonal palettes
const SEASON_TINT: Record<Season, { grass: number; shrub: number; dry: number }> = {
  Spring: { grass: 0x9ab06c, shrub: 0x9cb474, dry: 0x98945e },
  Summer: { grass: 0x8ea062, shrub: 0x8c9e64, dry: 0xb2a670 },
  Autumn: { grass: 0xa4945c, shrub: 0x9c8852, dry: 0xa8864c },
  Winter: { grass: 0x8d9486, shrub: 0x868e80, dry: 0x908876 },
};

const FLOWER_PALETTE = [
  0xe8b824, // golden buttercup
  0x9a7ad8, // wild lavender
  0xf4f0e4, // cream daisy
  0xde6248, // warm coral poppy
  0xf0a630, // marigold amber
];

export function buildHyperUndergrowth(
  layout: HyperUndergrowthLayout,
  wind: WindField,
  texLib: HyperTextureLibrary,
): HyperUndergrowth {
  const group = new THREE.Group();
  group.name = 'hyper-undergrowth';

  const uSunDir = uniform(new THREE.Vector3(0.4, 0.4, 0.6).normalize());
  const uSunCol = uniform(new THREE.Color(1, 0.9, 0.75));
  const uWindOn = uniform(1);
  const uGrassCol = uniform(new THREE.Color(SEASON_TINT.Autumn.grass));
  const uDryCol = uniform(new THREE.Color(SEASON_TINT.Autumn.dry));
  const uShrubCol = uniform(new THREE.Color(SEASON_TINT.Autumn.shrub));
  const uAutumn = uniform(1);
  const uSnow = uniform(0);
  const uWetness = uniform(0);
  const uSssStrength = uniform(0.8);
  const uGrassFadeStart = uniform(24);
  const uGrassFadeEnd = uniform(54);

  const atlAlb = texture(texLib.undergrowthAtlas.albedo);
  const atlNrm = texture(texLib.undergrowthAtlas.normal);
  const atlDat = texture(texLib.undergrowthAtlas.data);

  const disposables: { dispose(): void }[] = [];
  let grassMesh: THREE.InstancedMesh | null = null;
  let tallMesh: THREE.InstancedMesh | null = null;
  let shrubMesh: THREE.InstancedMesh | null = null;
  let hedgeMesh: THREE.InstancedMesh | null = null;
  let flowerMesh: THREE.InstancedMesh | null = null;
  let cloverMesh: THREE.InstancedMesh | null = null;
  let fernMesh: THREE.InstancedMesh | null = null;

  const triOf = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const fillInst = (mesh: THREE.InstancedMesh, spots: UndergrowthSpot[], ySink = 0.03, colorFn?: (s: UndergrowthSpot, i: number, out: THREE.Color) => void) => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      p.set(sp.x, sp.y - ySink, sp.z);
      q.setFromAxisAngle(up, sp.rotY);
      s.set(sp.scale, sp.scale * (sp.scaleY ?? 1), sp.scale);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      if (colorFn) {
        colorFn(sp, i, c);
        mesh.setColorAt(i, c);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.count = spots.length;
  };

  // ---- 1. Realistic multi-blade curved grass (NO alpha cutout = zero overdraw waste!)
  const makeGrassMat = (isTall: boolean) => {
    const hMax = isTall ? 0.88 : 0.30;
    const mat = new THREE.MeshLambertNodeMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    mat.name = isTall ? 'hyper:tall-grass' : 'hyper:grass';
    fx(mat).add({
      id: isTall ? 'hyper-tall-grass-wind' : 'hyper-grass-wind',
      slots: {
        position: (p) => Fn(() => {
          const tt = clamp(positionGeometry.y.div(hMax), 0.0, 1.0).toVar();
          const dist = length(cameraPosition.sub(positionWorld));
          // Smooth sink into ground turf beyond fadeStart -> ZERO pop!
          const fade = isTall
            ? float(1.0).sub(smoothstep(uGrassFadeStart.mul(1.15), uGrassFadeEnd.mul(1.25), dist))
            : float(1.0).sub(smoothstep(uGrassFadeStart, uGrassFadeEnd, dist));
          const wv = wind.windAt(positionWorld.xz).toVar();
          const flutter = sin(wind.uTime.mul(4.2).add(positionWorld.x.mul(1.8)).add(positionWorld.z.mul(1.6))).mul(0.04);
          const bend = tt.mul(tt).mul(isTall ? 0.42 : 0.24).mul(uWindOn);
          const dx = wv.x.mul(bend).add(flutter.mul(tt).mul(uWindOn));
          const dz = wv.y.mul(bend).add(flutter.mul(-0.55).mul(tt).mul(uWindOn));
          const droop = length(vec2(dx, dz)).mul(-0.32);
          // Collapse all 3 axes by fade so distant grass becomes zero-area (never flat dark ribbons on hills!)
          const scaledY = p.y.mul(fade).add(droop.mul(fade));
          return vec3(p.x.mul(fade).add(dx.mul(fade)), scaledY, p.z.mul(fade).add(dz.mul(fade)));
        })(),
      },
    });
    fx(mat).add({
      id: isTall ? 'hyper-tall-grass-shade' : 'hyper-grass-shade',
      slots: {
        // Explicit un-flipped world-up normal bypasses DoubleSide's negateOnBackSide() so grass blades NEVER turn black!
        normal: () => Fn(() => {
          const jx = sin(positionWorld.x.mul(2.3)).mul(0.08);
          const jz = sin(positionWorld.z.mul(2.1)).mul(0.08);
          return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(jx, float(1.0), jz)), 0.0)).xyz);
        })(),
        color: (prev) => Fn(() => {
          const tt = clamp(positionGeometry.y.div(hMax), 0.0, 1.0);
          // Smooth macro patchiness breaks up uniform carpet into natural lush & dry meadow drifts
          const patch = sin(positionWorld.x.mul(0.14)).mul(sin(positionWorld.z.mul(0.11)))
            .add(sin(positionWorld.x.mul(0.055).add(positionWorld.z.mul(0.07))).mul(0.6))
            .mul(0.32).add(0.45);
          const patchT = clamp(patch, 0.0, 1.0);
          const meadow = mix(uGrassCol.rgb, uDryCol.rgb, patchT.mul(isTall ? 0.72 : 0.48));
          // Golden plume tint at tips of tall wild grass
          const tipMix = isTall ? mix(meadow, vec3(0.76, 0.64, 0.34), smoothstep(0.62, 1.0, tt).mul(0.72)) : meadow;
          const base = prev.rgb.mul(tipMix).mul(1.22);
          const wetDark = mix(float(1.0), float(0.68), uWetness);
          const snowMix = smoothstep(0.30, 0.85, uSnow).mul(smoothstep(0.35, 1.0, tt)).mul(0.82);
          return vec4(mix(base.mul(wetDark), vec3(0.86, 0.90, 0.96), snowMix), 1.0);
        })(),
        emissive: (prev) => Fn(() => {
          const tt = clamp(positionGeometry.y.div(hMax), 0.0, 1.0);
          const V = normalize(cameraPosition.sub(positionWorld));
          const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 3.4);
          const sunUp = smoothstep(-0.02, 0.22, uSunDir.y);
          return prev.add(vec3(0.36, 0.46, 0.14).mul(uSunCol).mul(fwd).mul(tt).mul(sunUp).mul(uSssStrength).mul(0.36));
        })(),
      },
    });
    return mat;
  };

  if (layout.grass.length > 0) {
    const geo = buildGrassClumpGeometry(7, 0.30, 0.044, 0.34, 0.30);
    const mat = makeGrassMat(false);
    grassMesh = new THREE.InstancedMesh(geo, mat, layout.grass.length);
    grassMesh.castShadow = false;
    grassMesh.receiveShadow = true;
    grassMesh.name = 'hyper:grass';
    fillInst(grassMesh, layout.grass, 0.02, (s, _i, out) => {
      const k = 0.84 + (s.seed ?? 0.5) * 0.30;
      out.setRGB(k, k * (0.98 + (s.seed ?? 0.5) * 0.06), k * 0.90);
    });
    group.add(grassMesh);
    disposables.push(geo, mat);
  }

  if (layout.tallGrass.length > 0) {
    const geo = buildTallGrassGeometry();
    const mat = makeGrassMat(true);
    tallMesh = new THREE.InstancedMesh(geo, mat, layout.tallGrass.length);
    tallMesh.castShadow = false;
    tallMesh.receiveShadow = true;
    tallMesh.name = 'hyper:tall-grass';
    fillInst(tallMesh, layout.tallGrass, 0.03, (s, _i, out) => {
      const k = 0.82 + (s.seed ?? 0.5) * 0.32;
      out.setRGB(k, k * 0.96, k * 0.80);
    });
    group.add(tallMesh);
    disposables.push(geo, mat);
  }

  // ---- Shared shader builder for atlas-based foliage (shrubs, hedges, flowers, clover, ferns!)
  const makeAtlasMat = (
    name: string,
    opts: { alphaCut: number; sway: number; colorMode: 'shrub' | 'flower' | 'fern' | 'clover' | 'hedge'; rough?: number },
  ) => {
    const mat = new THREE.MeshLambertNodeMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    mat.name = name;
    const aH = attribute<'float'>('aHeight', 'float');
    const s = atlAlb.sample(uv()).level(float(0));
    mat.maskNode = mat.maskShadowNode = s.a.greaterThanEqual(opts.alphaCut);

    fx(mat).add({
      id: `${name}-wind`,
      slots: {
        position: (p) => Fn(() => {
          const wv = wind.windAt(positionWorld.xz).toVar();
          const bend = aH.mul(aH).mul(opts.sway).mul(uWindOn);
          return p.add(vec3(wv.x.mul(bend), float(0), wv.y.mul(bend)));
        })(),
      },
    });

    fx(mat).add({
      id: `${name}-shade`,
      slots: {
        color: (prev) => Fn(() => {
          let rgb: N;
          if (opts.colorMode === 'flower') {
            // Preserve crisp bright flower petals multiplied by instance palette color!
            rgb = s.rgb.mul(prev.rgb).mul(1.06).toVar();
          } else if (opts.colorMode === 'fern') {
            const t = mix(uShrubCol.rgb.mul(2.0), vec3(0.95, 0.78, 0.42), uAutumn.mul(0.55));
            rgb = prev.rgb.mul(s.rgb).mul(mix(vec3(1.0), t, 0.50)).mul(1.22).toVar();
          } else if (opts.colorMode === 'clover') {
            const t = mix(uGrassCol.rgb.mul(2.0), vec3(0.94, 0.86, 0.52), uAutumn.mul(0.35));
            rgb = prev.rgb.mul(s.rgb).mul(mix(vec3(1.0), t, 0.50)).mul(1.24).toVar();
          } else {
            const t = opts.colorMode === 'hedge'
              ? mix(vec3(0.86, 0.96, 0.80), vec3(0.94, 0.88, 0.72), uAutumn.mul(0.45))
              : mix(vec3(1.0), uShrubCol.rgb.mul(2.1), 0.52);
            rgb = prev.rgb.mul(s.rgb).mul(t).mul(opts.colorMode === 'hedge' ? 1.16 : 1.32).toVar();
          }
          const wetDark = mix(float(1.0), float(0.68), uWetness);
          const snowAmt = smoothstep(0.32, 0.76, normalWorldGeometry.y).mul(uSnow).mul(0.82);
          rgb.assign(mix(rgb.mul(wetDark), vec3(0.88, 0.92, 0.98), snowAmt));
          return vec4(rgb, 1.0);
        })(),
        normal: () => Fn(() => {
          const lN = atlNrm.sample(uv()).level(float(0)).xy.mul(2).sub(1).mul(0.68);
          const Nw = normalWorldGeometry;
          const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
          const B = cross(Nw, T);
          return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(lN.x)).add(B.mul(lN.y))), 0)).xyz);
        })(),
        emissive: (prev) => Fn(() => {
          const thick = atlDat.sample(uv()).level(float(0)).r;
          const V = normalize(cameraPosition.sub(positionWorld));
          const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 4.0);
          const sunUp = smoothstep(-0.02, 0.22, uSunDir.y);
          const tint = opts.colorMode === 'flower' ? vec3(0.48, 0.42, 0.30) : vec3(0.18, 0.36, 0.08);
          return prev.add(tint.mul(uSunCol).mul(fwd).mul(thick).mul(sunUp).mul(uSssStrength).mul(0.42));
        })(),
      },
    });
    return mat;
  };

  if (layout.shrubs.length > 0) {
    const geo = buildShrubGeometry();
    const mat = makeAtlasMat('hyper:shrub', { alphaCut: 0.38, sway: 0.06, colorMode: 'shrub', rough: 0.76 });
    shrubMesh = new THREE.InstancedMesh(geo, mat, layout.shrubs.length);
    shrubMesh.castShadow = true;
    shrubMesh.receiveShadow = true;
    shrubMesh.name = 'hyper:shrubs';
    fillInst(shrubMesh, layout.shrubs, 0.06, (s, _i, out) => {
      const k = 0.80 + (s.seed ?? 0.5) * 0.32;
      out.setRGB(k, k * (0.98 + (s.seed ?? 0.5) * 0.06), k * 0.90);
    });
    group.add(shrubMesh);
    disposables.push(geo, mat);
  }

  if (layout.hedges.length > 0) {
    const geo = buildHedgeGeometry();
    const mat = makeAtlasMat('hyper:hedge', { alphaCut: 0.36, sway: 0.015, colorMode: 'hedge', rough: 0.78 });
    hedgeMesh = new THREE.InstancedMesh(geo, mat, layout.hedges.length);
    hedgeMesh.castShadow = true;
    hedgeMesh.receiveShadow = true;
    hedgeMesh.name = 'hyper:hedges';
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < layout.hedges.length; i++) {
      const h = layout.hedges[i];
      p.set(h.x, h.y - 0.03, h.z);
      q.setFromAxisAngle(up, h.rotY);
      s.set((h.length ?? 3.0) * h.scale, (h.height ?? 1.05) * h.scale, (h.depth ?? 1.0) * h.scale);
      m.compose(p, q, s);
      hedgeMesh.setMatrixAt(i, m);
    }
    hedgeMesh.instanceMatrix.needsUpdate = true;
    hedgeMesh.count = layout.hedges.length;
    group.add(hedgeMesh);
    disposables.push(geo, mat);
  }

  if (layout.flowers.length > 0) {
    const geo = buildFlowerClumpGeometry();
    const mat = makeAtlasMat('hyper:flowers', { alphaCut: 0.38, sway: 0.12, colorMode: 'flower', rough: 0.52 });
    flowerMesh = new THREE.InstancedMesh(geo, mat, layout.flowers.length);
    flowerMesh.castShadow = false;
    flowerMesh.receiveShadow = true;
    flowerMesh.name = 'hyper:flowers';
    fillInst(flowerMesh, layout.flowers, 0.02, (s, i, out) => {
      const idx = Math.floor(((s.seed ?? hash2(i, 17)) * FLOWER_PALETTE.length)) % FLOWER_PALETTE.length;
      out.setHex(FLOWER_PALETTE[idx]);
    });
    group.add(flowerMesh);
    disposables.push(geo, mat);
  }

  if (layout.groundcover.length > 0) {
    const geo = buildGroundcoverGeometry();
    const mat = makeAtlasMat('hyper:groundcover', { alphaCut: 0.36, sway: 0.02, colorMode: 'clover', rough: 0.66 });
    cloverMesh = new THREE.InstancedMesh(geo, mat, layout.groundcover.length);
    cloverMesh.castShadow = false;
    cloverMesh.receiveShadow = true;
    cloverMesh.name = 'hyper:groundcover';
    fillInst(cloverMesh, layout.groundcover, 0.01);
    group.add(cloverMesh);
    disposables.push(geo, mat);
  }

  if (layout.ferns.length > 0) {
    const geo = buildUnderFernGeometry();
    const mat = makeAtlasMat('hyper:ferns-v2', { alphaCut: 0.36, sway: 0.11, colorMode: 'fern', rough: 0.60 });
    fernMesh = new THREE.InstancedMesh(geo, mat, layout.ferns.length);
    fernMesh.castShadow = false;
    fernMesh.receiveShadow = true;
    fernMesh.name = 'hyper:ferns-v2';
    fillInst(fernMesh, layout.ferns, 0.03);
    group.add(fernMesh);
    disposables.push(geo, mat);
  }

  const meshes = [
    { mesh: grassMesh, count: layout.grass.length, kind: 'grass' as const },
    { mesh: tallMesh, count: layout.tallGrass.length, kind: 'grass' as const },
    { mesh: shrubMesh, count: layout.shrubs.length, kind: 'shrub' as const },
    { mesh: hedgeMesh, count: layout.hedges.length, kind: 'shrub' as const },
    { mesh: flowerMesh, count: layout.flowers.length, kind: 'detail' as const },
    { mesh: cloverMesh, count: layout.groundcover.length, kind: 'detail' as const },
    { mesh: fernMesh, count: layout.ferns.length, kind: 'detail' as const },
  ];

  const computeStats = (): HyperUndergrowthStats => {
    let drawCalls = 0, triangles = 0;
    for (const m of meshes) {
      if (m.mesh && m.mesh.visible && m.count > 0) {
        drawCalls++;
        triangles += triOf(m.mesh.geometry) * m.count;
      }
    }
    return {
      grassClumps: layout.grass.length,
      tallGrassClumps: layout.tallGrass.length,
      shrubs: layout.shrubs.length,
      hedges: layout.hedges.length,
      flowers: layout.flowers.length,
      groundcover: layout.groundcover.length,
      ferns: layout.ferns.length,
      drawCalls,
      triangles: Math.round(triangles),
    };
  };

  return {
    group,
    stats: computeStats,
    update(opts) {
      uSunDir.value.copy(opts.sunDir);
      uSunCol.value.copy(opts.sunColor);
      uWindOn.value = opts.windAnim ? 1 : 0;
      const st = SEASON_TINT[opts.season] ?? SEASON_TINT.Summer;
      uGrassCol.value.setHex(st.grass);
      uDryCol.value.setHex(st.dry);
      uShrubCol.value.setHex(st.shrub);
      uAutumn.value = opts.season === 'Autumn' ? 1 : 0;
      uSnow.value = Math.max(0, Math.min(1, opts.snow + (opts.season === 'Winter' ? 0.55 : 0)));
      uWetness.value = Math.max(0, Math.min(1, opts.wetness));
      uSssStrength.value = Math.max(0, opts.sssStrength);
      uGrassFadeStart.value = opts.grassFadeStart ?? 24;
      uGrassFadeEnd.value = opts.grassFadeEnd ?? 54;

      const sg = opts.showGrass ?? true;
      const ss = opts.showShrubs ?? true;
      const sd = opts.showDetails ?? true;
      if (grassMesh) grassMesh.visible = sg;
      if (tallMesh) tallMesh.visible = sg;
      if (shrubMesh) shrubMesh.visible = ss;
      if (hedgeMesh) hedgeMesh.visible = ss;
      if (flowerMesh) flowerMesh.visible = sd;
      if (cloverMesh) cloverMesh.visible = sd;
      if (fernMesh) fernMesh.visible = sd;
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
