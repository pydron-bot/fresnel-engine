/**
 * Skeleton-worn hanging cloth panels, wrap-around pleated skirts, and weighted
 * braid/ribbon/hair guide strands (`src/experimental/cloth/worn.ts`).
 *
 * Works with ANY `THREE.Object3D` skeleton / `HumanoidRig` — ZERO dependency on
 * `MeasuredBody` or `human.body`. Complements `ClothSim` (`./sim.ts`) by allowing:
 *   - arbitrary `(cols, rows)` resolution per panel (full hip-wrapping side-seam width)
 *   - closed circular/elliptical wrap-around skirts (`addSkirt`) with optional pleats
 *   - weighted braid, ribbon, and loose hair guide strands (`addStrand`) sharing the
 *     exact same capsule colliders, teleport carry, and hitstop/slow-motion behavior
 *   - exact determinism (no `Math.random()`, no wall clock inside solver)
 *   - adaptive grid sizing (`recommendPanelGrid`, `recommendSkirtGrid`) so budgets
 *     scale down gracefully without freezing the garment
 */
import * as THREE from 'three';

export interface WornCapsuleCollider {
  /** Bone providing the local frame for this capsule. */
  bone: THREE.Object3D;
  /** Segment endpoints in `bone` local space (meters). */
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  /** Capsule radius (meters), including garment thickness clearance. */
  radius: number;
}

/**
 * NOTE: Kept stable on purpose — external callers (`mo-game` `feat/child-model`)
 * already build on `WornPanelSpec`. Add new garment shapes via `WornSkirtSpec` /
 * `WornStrandSpec` rather than mutating this interface.
 */
export interface WornPanelSpec {
  id: string;
  /** Bone to which the top row (`row = 0`) pins follow. */
  pinBone: THREE.Object3D;
  /** Points across (`>= 2`) and down (`>= 2`). */
  cols: number;
  rows: number;
  /** Width at top pin row (m), width at hem (m), total hanging length (m). */
  widthTop: number;
  widthBottom: number;
  length: number;
  /** Pin-row offset in `pinBone` local space (m). */
  offset: readonly [number, number, number];
  /** Initial curve outward along `+Z` (positive = front panel, negative = back panel). */
  outBias?: number;
  /** Mild stiffness (`0.05` silk .. `0.95` heavy wool). */
  stiffness?: number;
  /** Air drag damping (`0.02` flowy .. `0.15` damped). */
  damping?: number;
  /** Optional vertex color RGB hex for simple previews. */
  color?: number;
}

export interface WornSkirtSpec {
  id: string;
  /** Bone (usually `hips`) whose waist ring (`row = 0`) anchors the skirt. */
  pinBone: THREE.Object3D;
  /** Segments around the waist (`>= 6`). */
  segments: number;
  /** Rings from waist to hem (`>= 2`). */
  rows: number;
  /** Elliptical waist radii (`X` side-to-side, `Z` front-to-back, m). */
  radiusXTop: number;
  radiusZTop: number;
  /** Elliptical hem radii (`X`, `Z`, m). */
  radiusXBottom: number;
  radiusZBottom: number;
  /** Waist-to-hem hanging length (m). */
  length: number;
  /** Waist-center offset in `pinBone` local space (m). */
  offset: readonly [number, number, number];
  /** Optional integer number of pleats around circumference (`0` = smooth bell). */
  pleats?: number;
  /** Radial pleat depth at the hem (m). Default `0.012`. */
  pleatDepth?: number;
  /** Mild stiffness (`0.05` silk .. `0.95` heavy wool). Default `0.48`. */
  stiffness?: number;
  /** Air drag damping (`0.02` flowy .. `0.15` damped). Default `0.09`. */
  damping?: number;
}

export interface WornStrandSpec {
  id: string;
  /** Bone to which the root (`i = 0`) attaches (e.g. `head` for braid/hair, `hat` for ribbons). */
  pinBone: THREE.Object3D;
  /** Number of flexible links (`2..16`; e.g. `8–10` for a braid, `5–6` for ribbons/guides). */
  links: number;
  /** Total hanging length (m). */
  length: number;
  /** Root attachment offset in `pinBone` local space (m). */
  offset: readonly [number, number, number];
  /** Cross-section radius/half-width at root (m). Default `0.018`. */
  radiusTop?: number;
  /** Cross-section radius/half-width at tip (m). Default `0.008`. */
  radiusBottom?: number;
  /** Rest drape direction in `pinBone` local space. Default `[0, -0.95, -0.3]`. */
  outBiasDir?: readonly [number, number, number];
  /** Tip weight multiplier (`1..5`) for natural weighted braid follow-through. Default `1`. */
  tipWeight?: number;
  /** Link stretch stiffness (`0.1..0.98`). Default `0.85`. */
  stiffness?: number;
  /** Air drag damping (`0.02..0.25`). Default `0.07`. */
  damping?: number;
  /** Mesh cross-section when a material is supplied (`'tube'` for braids/hair, `'ribbon'` for flat ribbons). */
  crossSection?: 'tube' | 'ribbon';
  /** Helical braid relief amplitude along `'tube'` meshes (m). Default `0`. */
  twist?: number;
  /** Optional material for a small twin-tail bow/ribbon attached to the strand tip (zero extra physics verts). */
  ribbonMaterial?: THREE.Material;
  /** Ribbon tail span at the strand end (m). Default `0.065`. */
  ribbonLength?: number;
  /** Ribbon strip width at the strand end (m). Default `0.018`. */
  ribbonWidth?: number;
  /** Optional bone chain oriented along this strand each frame (e.g. `[mane, plait, tip]` or hair bones). */
  driveBones?: readonly THREE.Object3D[];
}

export interface WornStrandHandle {
  readonly id: string;
  readonly links: number;
  readonly positions: Float64Array;
  readonly mesh: THREE.Mesh | null;
  readonly ribbonMesh: THREE.Mesh | null;
  reset(): void;
  driveBones(bones: readonly THREE.Object3D[]): void;
}

export interface WornClothOptions {
  /** Max root translation in a single step before treating it as a teleport (m). */
  teleportThreshold?: number;
  /** Constraint iterations per substep (default `3`, phone-friendly & crisp). */
  iterations?: number;
  /** Gravity (`m/s²`, default `9.81`). */
  gravity?: number;
  /** Cloth-to-capsule clearance margin (m, default `0.014`). */
  skinClearance?: number;
}

export interface WornGridBudget {
  cols: number;
  rows: number;
}

export interface WornSkirtBudget {
  segments: number;
  rows: number;
}

/**
 * Adaptive panel resolution helper: drops resolution gracefully if frame cost
 * creeps above budget — never stops updating or freezes the garment.
 */
export function recommendPanelGrid(
  tier: 'phone' | 'medium' | 'high' | 'close',
  lastStepMs = 0,
  budgetMs = tier === 'phone' ? 0.5 : 1.5,
): WornGridBudget {
  const base: WornGridBudget =
    tier === 'phone'
      ? { cols: 6, rows: 5 }
      : tier === 'medium'
        ? { cols: 8, rows: 6 }
        : tier === 'high'
          ? { cols: 10, rows: 8 }
          : { cols: 12, rows: 10 };
  if (lastStepMs <= budgetMs * 0.92 || lastStepMs <= 0) return base;
  const ratio = Math.max(0.45, Math.sqrt(budgetMs / lastStepMs));
  return {
    cols: Math.max(4, Math.floor(base.cols * ratio)),
    rows: Math.max(3, Math.floor(base.rows * ratio)),
  };
}

/** Adaptive closed wrap-around skirt resolution helper. */
export function recommendSkirtGrid(
  tier: 'phone' | 'medium' | 'high' | 'close',
  lastStepMs = 0,
  budgetMs = tier === 'phone' ? 0.5 : 1.5,
): WornSkirtBudget {
  const base: WornSkirtBudget =
    tier === 'phone'
      ? { segments: 12, rows: 4 }
      : tier === 'medium'
        ? { segments: 16, rows: 5 }
        : tier === 'high'
          ? { segments: 20, rows: 6 }
          : { segments: 24, rows: 8 };
  if (lastStepMs <= budgetMs * 0.92 || lastStepMs <= 0) return base;
  const ratio = Math.max(0.5, Math.sqrt(budgetMs / lastStepMs));
  return {
    segments: Math.max(8, Math.floor(base.segments * ratio)),
    rows: Math.max(3, Math.floor(base.rows * ratio)),
  };
}

interface InternalConstraint {
  i: number;
  j: number;
  rest: number;
  stiff: number;
}

interface InternalPanel {
  spec: WornPanelSpec;
  cols: number;
  rows: number;
  count: number;
  /** True for closed wrap-around skirts (`cols` segments wrapping back to `0`). */
  wrapped: boolean;
  /** Radial center offset in `pinBone` local space for wrap-around skirt out-bias. */
  radialCenter?: readonly [number, number, number];
  pos: Float64Array;
  prev: Float64Array;
  pinLocal: Float64Array;
  pinned: Uint8Array;
  constraints: InternalConstraint[];
  geometry?: THREE.BufferGeometry;
  mesh?: THREE.Mesh;
}

interface InternalStrand {
  spec: WornStrandSpec;
  links: number;
  count: number;
  segLen: number;
  pos: Float64Array;
  prev: Float64Array;
  pinLocal: Float64Array;
  gravScale: Float32Array;
  drag: Float32Array;
  radiusTop: number;
  radiusBottom: number;
  twist: number;
  crossSection: 'tube' | 'ribbon';
  geometry?: THREE.BufferGeometry;
  mesh?: THREE.Mesh;
  ribbonGeo?: THREE.BufferGeometry;
  ribbonMesh?: THREE.Mesh;
  driveBones?: readonly THREE.Object3D[];
}

interface WorldCapsule {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  r: number;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _down = new THREE.Vector3(0, -1, 0);

/**
 * Build simple standard capsule colliders for any `HumanoidRig` (or bone dictionary
 * matching `hips`, `spine`, `chest`, `thighL/R`, `shinL/R`, `upperArmL/R`, `lowerArmL/R`, `handL/R`).
 * Scales automatically to the rig's leg length (zero dependency on measured body files).
 */
export function createHumanoidClothColliders(
  bones: Record<string, THREE.Object3D>,
  heightScale = 1.0,
): WornCapsuleCollider[] {
  const s = heightScale;
  const list: WornCapsuleCollider[] = [];
  const add = (
    name: string,
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    radius: number,
  ) => {
    const bone = bones[name];
    if (bone) list.push({ bone, a: [a[0] * s, a[1] * s, a[2] * s], b: [b[0] * s, b[1] * s, b[2] * s], radius: radius * s });
  };
  // Pelvis / hips lying capsule across the trunk width
  add('hips', [-0.075, 0.0, 0.0], [0.075, 0.0, 0.0], 0.115);
  add('hips', [-0.068, -0.095, 0.01], [0.068, -0.095, 0.01], 0.118);
  add('spine', [-0.072, 0.05, 0.0], [0.072, 0.05, 0.0], 0.112);
  add('chest', [-0.085, 0.08, 0.0], [0.085, 0.08, 0.0], 0.12);
  // Head capsule so braids/hair strands glide cleanly behind the skull & shoulders
  add('head', [0, 0.06, 0], [0, 0.14, 0], 0.112);
  // Legs (thigh + shin)
  for (const side of ['L', 'R'] as const) {
    add(`thigh${side}`, [0, -0.04, 0], [0, -0.37, 0.01], 0.074);
    add(`shin${side}`, [0, -0.03, -0.01], [0, -0.36, -0.015], 0.055);
    add(`upperArm${side}`, [0, -0.02, 0], [0, -0.25, 0], 0.046);
    add(`lowerArm${side}`, [0, -0.02, 0], [0, -0.22, 0], 0.04);
    add(`hand${side}`, [0, 0, 0], [0, -0.09, 0], 0.035);
  }
  return list;
}

export class WornClothRig {
  readonly panels: InternalPanel[] = [];
  readonly strands: InternalStrand[] = [];
  readonly colliders: WornCapsuleCollider[];
  readonly root: THREE.Object3D;
  private readonly worldCaps: WorldCapsule[];
  private readonly prevRootPos = new THREE.Vector3();
  private readonly teleportThreshold: number;
  private readonly iterations: number;
  private readonly gravity: number;
  private readonly skinClearance: number;
  private initialized = false;
  lastStepMs = 0;

  constructor(root: THREE.Object3D, colliders: WornCapsuleCollider[], options: WornClothOptions = {}) {
    this.root = root;
    this.colliders = colliders;
    this.worldCaps = colliders.map(() => ({ ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, r: 0.05 }));
    this.teleportThreshold = options.teleportThreshold ?? 0.65;
    this.iterations = options.iterations ?? 3;
    this.gravity = options.gravity ?? 9.81;
    this.skinClearance = options.skinClearance ?? 0.014;
    this.root.updateMatrixWorld(true);
    this.prevRootPos.setFromMatrixPosition(this.root.matrixWorld);
  }

  /**
   * Add a hanging cloth panel. Wide waist/hip panels (`cols >= 5`, `widthTop >= 0.16`,
   * `|offset.z| >= 0.04`) automatically span full `widthTop` side-seam to side-seam and
   * wrap smoothly around the hips; narrow collars and guide strips stay flat.
   */
  addPanel(spec: WornPanelSpec, material?: THREE.Material): THREE.Mesh | null {
    const cols = Math.max(2, Math.floor(spec.cols));
    const rows = Math.max(2, Math.floor(spec.rows));
    const count = cols * rows;
    const pos = new Float64Array(count * 3);
    const prev = new Float64Array(count * 3);
    const pinLocal = new Float64Array(count * 3);
    const pinned = new Uint8Array(count);
    const outBias = spec.outBias ?? 0;
    const stiff = Math.max(0.05, Math.min(0.95, spec.stiffness ?? 0.35));
    const wideHipWrap = cols >= 5 && spec.widthTop >= 0.16 && Math.abs(spec.offset[2]) >= 0.04;
    const sideSign = outBias !== 0 ? Math.sign(outBias) : Math.sign(spec.offset[2] || 1);
    const wrapDepth = wideHipWrap
      ? Math.min(Math.abs(spec.offset[2]) * 0.92, Math.max(0.028, Math.abs(outBias) * 1.15))
      : Math.abs(outBias);

    const idx = (c: number, r: number) => r * cols + c;
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const w = spec.widthTop + (spec.widthBottom - spec.widthTop) * v;
      for (let c = 0; c < cols; c++) {
        const u = cols > 1 ? c / (cols - 1) - 0.5 : 0;
        const arcAngle = wideHipWrap ? u * Math.PI : u * 1.45;
        // For wide waist/hip panels, treat `width` as true laid-flat arc length (`π * rX`),
        // so the panel wraps smoothly 180° side-seam to side-seam without a hip shelf.
        const lx = spec.offset[0] + (wideHipWrap ? Math.sin(arcAngle) * (w / Math.PI) : Math.sin(arcAngle) * w * 0.52);
        const ly = spec.offset[1] - v * spec.length;
        const lz = spec.offset[2] + (
          wideHipWrap
            ? sideSign * (Math.cos(arcAngle) - 1) * wrapDepth + outBias * v * 0.55
            : outBias !== 0
              ? Math.sign(outBias) * (Math.cos(arcAngle) - 0.72) * Math.abs(outBias) + outBias * v * 0.55
              : 0
        );
        const i = idx(c, r);
        pinLocal[i * 3] = lx;
        pinLocal[i * 3 + 1] = ly;
        pinLocal[i * 3 + 2] = lz;
        if (r === 0) pinned[i] = 1;
      }
    }

    const constraints: InternalConstraint[] = [];
    const link = (i: number, j: number, k: number) => {
      const dx = pinLocal[j * 3] - pinLocal[i * 3];
      const dy = pinLocal[j * 3 + 1] - pinLocal[i * 3 + 1];
      const dz = pinLocal[j * 3 + 2] - pinLocal[i * 3 + 2];
      constraints.push({ i, j, rest: Math.hypot(dx, dy, dz), stiff: k });
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        if (c + 1 < cols) link(i, idx(c + 1, r), Math.min(0.95, stiff * 1.65));
        if (r + 1 < rows) link(i, idx(c, r + 1), Math.min(0.95, stiff * 1.15));
        if (cols >= 8 && c + 2 < cols) link(i, idx(c + 2, r), Math.min(0.92, stiff * 1.15));
        if (c + 1 < cols && r + 1 < rows) {
          link(i, idx(c + 1, r + 1), stiff * 0.65);
          link(idx(c + 1, r), idx(c, r + 1), stiff * 0.65);
        }
        if (r + 2 < rows) link(i, idx(c, r + 2), stiff * 0.3);
      }
    }

    const panel: InternalPanel = { spec, cols, rows, count, wrapped: false, pos, prev, pinLocal, pinned, constraints };
    this.panels.push(panel);
    this.resetPanel(panel);

    if (material) {
      const geo = this.createPanelGeometry(panel);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `worn-cloth:${spec.id}`;
      mesh.frustumCulled = false;
      panel.geometry = geo;
      panel.mesh = mesh;
      this.syncMesh(panel);
      return mesh;
    }
    return null;
  }

  /**
   * Add a true closed wrap-around elliptical skirt (seamless around 360°, optional pleats).
   * Stored in `this.panels` with `wrapped = true` so it shares determinism, capsule settle,
   * teleport carry, hitstop/slow-mo, and `minClearance()`.
   */
  addSkirt(spec: WornSkirtSpec, material?: THREE.Material): THREE.Mesh | null {
    const cols = Math.max(6, Math.floor(spec.segments));
    const rows = Math.max(2, Math.floor(spec.rows));
    const count = cols * rows;
    const pos = new Float64Array(count * 3);
    const prev = new Float64Array(count * 3);
    const pinLocal = new Float64Array(count * 3);
    const pinned = new Uint8Array(count);
    const stiff = Math.max(0.05, Math.min(0.95, spec.stiffness ?? 0.48));
    const pleats = Math.max(0, Math.round(spec.pleats ?? 0));
    const pleatDepth = spec.pleatDepth ?? 0.012;

    const idx = (c: number, r: number) => r * cols + (c % cols);
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const rx = spec.radiusXTop + (spec.radiusXBottom - spec.radiusXTop) * v;
      const rz = spec.radiusZTop + (spec.radiusZBottom - spec.radiusZTop) * v;
      const pAmp = pleats > 0 ? pleatDepth * (0.25 + 0.75 * v) : 0;
      for (let c = 0; c < cols; c++) {
        const theta = (c / cols) * Math.PI * 2;
        const pOff = pleats > 0 ? Math.cos(theta * pleats) * pAmp : 0;
        const i = idx(c, r);
        pinLocal[i * 3] = spec.offset[0] + Math.sin(theta) * (rx + pOff);
        pinLocal[i * 3 + 1] = spec.offset[1] - v * spec.length;
        pinLocal[i * 3 + 2] = spec.offset[2] + Math.cos(theta) * (rz + pOff);
        if (r === 0) pinned[i] = 1;
      }
    }

    const constraints: InternalConstraint[] = [];
    const link = (i: number, j: number, k: number) => {
      const dx = pinLocal[j * 3] - pinLocal[i * 3];
      const dy = pinLocal[j * 3 + 1] - pinLocal[i * 3 + 1];
      const dz = pinLocal[j * 3 + 2] - pinLocal[i * 3 + 2];
      constraints.push({ i, j, rest: Math.hypot(dx, dy, dz), stiff: k });
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        const iNext = idx(c + 1, r);
        link(i, iNext, Math.min(0.95, stiff * 1.35));
        if (r + 1 < rows) {
          const iDown = idx(c, r + 1);
          const iDiag = idx(c + 1, r + 1);
          link(i, iDown, Math.min(0.95, stiff * 1.2));
          link(i, iDiag, stiff * 0.6);
          link(iNext, iDown, stiff * 0.6);
        }
        if (cols >= 12 && r > 0) link(i, idx(c + 2, r), Math.min(0.85, stiff * 0.65));
        if (r + 2 < rows) link(i, idx(c, r + 2), stiff * 0.28);
      }
    }

    // Compatible read-only view stored in `this.panels`.
    const compatSpec: WornPanelSpec = {
      id: spec.id,
      pinBone: spec.pinBone,
      cols,
      rows,
      widthTop: spec.radiusXTop * 2,
      widthBottom: spec.radiusXBottom * 2,
      length: spec.length,
      offset: spec.offset,
      outBias: 0.035,
      stiffness: stiff,
      damping: spec.damping ?? 0.09,
    };
    const panel: InternalPanel = {
      spec: compatSpec,
      cols,
      rows,
      count,
      wrapped: true,
      radialCenter: spec.offset,
      pos,
      prev,
      pinLocal,
      pinned,
      constraints,
    };
    this.panels.push(panel);
    this.resetPanel(panel);

    if (material) {
      const geo = this.createPanelGeometry(panel);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `worn-skirt:${spec.id}`;
      mesh.frustumCulled = false;
      panel.geometry = geo;
      panel.mesh = mesh;
      this.syncMesh(panel);
      return mesh;
    }
    return null;
  }

  /**
   * Add a flexible weighted strand (braid, hat ribbon, or loose hair guide strand).
   * Collides against the exact same world capsule array as panels and skirts, carries
   * rigidly on teleport, freezes under hitstop (`timeScale = 0`), and slows under
   * noticing (`timeScale = 0.5`).
   */
  addStrand(spec: WornStrandSpec, material?: THREE.Material): WornStrandHandle {
    const links = Math.max(2, Math.min(16, Math.floor(spec.links)));
    const count = links + 1;
    const segLen = spec.length / links;
    const pos = new Float64Array(count * 3);
    const prev = new Float64Array(count * 3);
    const pinLocal = new Float64Array(count * 3);
    const gravScale = new Float32Array(count);
    const drag = new Float32Array(count);
    const tipWeight = Math.max(1, Math.min(5, spec.tipWeight ?? 1.0));
    const baseDamp = Math.max(0.02, Math.min(0.25, spec.damping ?? 0.07));
    const radiusTop = spec.radiusTop ?? 0.018;
    const radiusBottom = spec.radiusBottom ?? 0.008;
    const twist = spec.twist ?? 0;
    const crossSection = spec.crossSection ?? 'tube';

    const rawDir = spec.outBiasDir ?? [0, -0.95, -0.3];
    const dLen = Math.hypot(rawDir[0], rawDir[1], rawDir[2]) || 1;
    const dx = rawDir[0] / dLen;
    const dy = rawDir[1] / dLen;
    const dz = rawDir[2] / dLen;

    for (let i = 0; i < count; i++) {
      const v = i / links;
      pinLocal[i * 3] = spec.offset[0] + dx * segLen * i;
      pinLocal[i * 3 + 1] = spec.offset[1] + dy * segLen * i;
      pinLocal[i * 3 + 2] = spec.offset[2] + dz * segLen * i;
      // Weighted tips feel heavier and swing with gentle follow-through while staying calm.
      gravScale[i] = 1 + (tipWeight - 1) * v * v;
      drag[i] = 1 - Math.max(0.015, baseDamp * (1 - 0.35 * v * Math.min(1, tipWeight - 1)));
    }

    const strand: InternalStrand = {
      spec,
      links,
      count,
      segLen,
      pos,
      prev,
      pinLocal,
      gravScale,
      drag,
      radiusTop,
      radiusBottom,
      twist,
      crossSection,
      driveBones: spec.driveBones,
    };
    this.strands.push(strand);
    this.resetStrand(strand);

    if (material) {
      const geo = this.createStrandGeometry(strand);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `worn-strand:${spec.id}`;
      mesh.frustumCulled = false;
      strand.geometry = geo;
      strand.mesh = mesh;
      this.syncStrandMesh(strand);
    }
    if (spec.ribbonMaterial) {
      const rGeo = this.createRibbonTailGeometry();
      const rMesh = new THREE.Mesh(rGeo, spec.ribbonMaterial);
      rMesh.name = `worn-strand-ribbon:${spec.id}`;
      rMesh.frustumCulled = false;
      strand.ribbonGeo = rGeo;
      strand.ribbonMesh = rMesh;
      this.syncRibbonTail(strand);
    }

    const self = this;
    return {
      id: spec.id,
      links,
      positions: pos,
      mesh: strand.mesh ?? null,
      ribbonMesh: strand.ribbonMesh ?? null,
      reset: () => {
        self.resetStrand(strand);
        self.syncStrandMesh(strand);
        self.syncRibbonTail(strand);
      },
      driveBones: (bones) => self.driveStrandBones(strand, bones),
    };
  }

  private createPanelGeometry(panel: InternalPanel): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const { cols, rows, wrapped } = panel;
    const geomCols = wrapped ? cols + 1 : cols;
    const positions = new Float32Array(geomCols * rows * 3);
    const uvs = new Float32Array(geomCols * rows * 2);
    const indices: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < geomCols; c++) {
        const i = r * geomCols + c;
        uvs[i * 2] = c / (wrapped ? cols : cols - 1);
        uvs[i * 2 + 1] = 1 - r / (rows - 1);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < geomCols - 1; c++) {
        const a = r * geomCols + c;
        const b = a + 1;
        const d = (r + 1) * geomCols + c;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private createStrandGeometry(strand: InternalStrand): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const { count, crossSection } = strand;
    const ringVerts = crossSection === 'ribbon' ? 2 : 5; // 4-sided tube + UV seam
    const positions = new Float32Array(count * ringVerts * 3);
    const uvs = new Float32Array(count * ringVerts * 2);
    const indices: number[] = [];
    for (let r = 0; r < count; r++) {
      const v = 1 - r / strand.links;
      for (let s = 0; s < ringVerts; s++) {
        const i = r * ringVerts + s;
        uvs[i * 2] = ringVerts > 1 ? s / (ringVerts - 1) : 0;
        uvs[i * 2 + 1] = v;
      }
    }
    for (let r = 0; r < count - 1; r++) {
      for (let s = 0; s < ringVerts - 1; s++) {
        const a = r * ringVerts + s;
        const b = a + 1;
        const d = (r + 1) * ringVerts + s;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private createRibbonTailGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    // 2 forked tails + 2 bow loops = 4 quads (16 verts, 8 tris), zero extra physics particles.
    const positions = new Float32Array(16 * 3);
    const uvs = new Float32Array([
      0, 1, 1, 1, 0, 0, 1, 0,
      0, 1, 1, 1, 0, 0, 1, 0,
      0, 1, 1, 1, 0, 0, 1, 0,
      0, 1, 1, 1, 0, 0, 1, 0,
    ]);
    const indices = [
      0, 2, 1, 1, 2, 3,
      4, 6, 5, 5, 6, 7,
      8, 10, 9, 9, 10, 11,
      12, 14, 13, 13, 14, 15,
    ];
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  /** Snap all panels, skirts, and strands cleanly to rest poses in current skeleton world space. */
  reset(): void {
    this.root.updateMatrixWorld(true);
    this.prevRootPos.setFromMatrixPosition(this.root.matrixWorld);
    for (const panel of this.panels) this.resetPanel(panel);
    for (const strand of this.strands) this.resetStrand(strand);
    this.updateWorldCapsules();
    for (const panel of this.panels) {
      for (let p = 0; p < 12 && this.projectColliders(panel, false, 0, 0, 1, p >= 2) > 0; p++) { /* settle */ }
      this.syncMesh(panel);
    }
    for (const strand of this.strands) {
      for (let p = 0; p < 8 && this.projectStrandColliders(strand, p >= 2) > 0; p++) { /* settle */ }
      this.syncStrandMesh(strand);
      this.syncRibbonTail(strand);
      if (strand.driveBones) this.driveStrandBones(strand, strand.driveBones);
    }
    this.initialized = true;
  }

  private resetPanel(panel: InternalPanel): void {
    panel.spec.pinBone.updateMatrixWorld(true);
    _m.copy(panel.spec.pinBone.matrixWorld);
    for (let i = 0; i < panel.count; i++) {
      _v.set(panel.pinLocal[i * 3], panel.pinLocal[i * 3 + 1], panel.pinLocal[i * 3 + 2]).applyMatrix4(_m);
      panel.pos[i * 3] = panel.prev[i * 3] = _v.x;
      panel.pos[i * 3 + 1] = panel.prev[i * 3 + 1] = _v.y;
      panel.pos[i * 3 + 2] = panel.prev[i * 3 + 2] = _v.z;
    }
  }

  private resetStrand(strand: InternalStrand): void {
    strand.spec.pinBone.updateMatrixWorld(true);
    _m.copy(strand.spec.pinBone.matrixWorld);
    for (let i = 0; i < strand.count; i++) {
      _v.set(strand.pinLocal[i * 3], strand.pinLocal[i * 3 + 1], strand.pinLocal[i * 3 + 2]).applyMatrix4(_m);
      strand.pos[i * 3] = strand.prev[i * 3] = _v.x;
      strand.pos[i * 3 + 1] = strand.prev[i * 3 + 1] = _v.y;
      strand.pos[i * 3 + 2] = strand.prev[i * 3 + 2] = _v.z;
    }
  }

  private updateWorldCapsules(): void {
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i];
      const out = this.worldCaps[i];
      _m.copy(col.bone.matrixWorld);
      _v.set(col.a[0], col.a[1], col.a[2]).applyMatrix4(_m);
      _v2.set(col.b[0], col.b[1], col.b[2]).applyMatrix4(_m);
      out.ax = _v.x; out.ay = _v.y; out.az = _v.z;
      out.bx = _v2.x; out.by = _v2.y; out.bz = _v2.z;
      out.r = col.radius + this.skinClearance;
    }
  }

  /** Step all panels, skirts, and strands deterministically. `timeScale = 0` freezes; `0.5` slows. */
  step(dt: number, windX = 0, windY = 0, windZ = 0, timeScale = 1.0): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const effDt = Math.max(0, Math.min(0.05, dt)) * Math.max(0, timeScale);
    if (effDt <= 0) {
      this.lastStepMs = 0;
      return;
    }

    this.root.updateMatrixWorld(true);
    if (!this.initialized) this.reset();

    // Sudden teleport jumps carry panels, skirts, AND strands rigidly with zero whip.
    _v.setFromMatrixPosition(this.root.matrixWorld);
    const jx = _v.x - this.prevRootPos.x;
    const jy = _v.y - this.prevRootPos.y;
    const jz = _v.z - this.prevRootPos.z;
    if (Math.hypot(jx, jy, jz) > this.teleportThreshold) {
      for (const panel of this.panels) {
        for (let i = 0; i < panel.count; i++) {
          const k = i * 3;
          panel.pos[k] += jx; panel.pos[k + 1] += jy; panel.pos[k + 2] += jz;
          panel.prev[k] += jx; panel.prev[k + 1] += jy; panel.prev[k + 2] += jz;
        }
      }
      for (const strand of this.strands) {
        for (let i = 0; i < strand.count; i++) {
          const k = i * 3;
          strand.pos[k] += jx; strand.pos[k + 1] += jy; strand.pos[k + 2] += jz;
          strand.prev[k] += jx; strand.prev[k + 1] += jy; strand.prev[k + 2] += jz;
        }
      }
    }
    this.prevRootPos.copy(_v);

    this.updateWorldCapsules();
    const dt2 = effDt * effDt;

    for (let pi = 0; pi < this.panels.length; pi++) {
      const panel = this.panels[pi];
      const damping = 1 - (panel.spec.damping ?? 0.08);
      const { pos, prev, pinned, pinLocal, count, cols } = panel;
      _m.copy(panel.spec.pinBone.matrixWorld);

      for (let i = 0; i < count; i++) {
        const k = i * 3;
        if (pinned[i]) {
          _v.set(pinLocal[k], pinLocal[k + 1], pinLocal[k + 2]).applyMatrix4(_m);
          pos[k] = prev[k] = _v.x;
          pos[k + 1] = prev[k + 1] = _v.y;
          pos[k + 2] = prev[k + 2] = _v.z;
        } else {
          const vx = (pos[k] - prev[k]) * damping;
          const vy = (pos[k + 1] - prev[k + 1]) * damping;
          const vz = (pos[k + 2] - prev[k + 2]) * damping;
          prev[k] = pos[k];
          prev[k + 1] = pos[k + 1];
          prev[k + 2] = pos[k + 2];
          const spd = Math.hypot(vx, vy, vz);
          const sScale = spd > 0.22 ? 0.22 / spd : 1;
          pos[k] += vx * sScale + windX * dt2;
          pos[k + 1] += vy * sScale + (windY - this.gravity) * dt2;
          pos[k + 2] += vz * sScale + windZ * dt2;
        }
      }

      const me = _m.elements;
      const fwdX = me[8];
      const fwdY = me[9];
      const fwdZ = me[10];
      const cons = panel.constraints;
      const consLen = cons.length;
      for (let iter = 0; iter < this.iterations; iter++) {
        for (let ci = 0; ci < consLen; ci++) {
          const c = cons[ci];
          const ia = c.i * 3;
          const ib = c.j * 3;
          const dx = pos[ib] - pos[ia];
          const dy = pos[ib + 1] - pos[ia + 1];
          const dz = pos[ib + 2] - pos[ia + 2];
          const len2 = dx * dx + dy * dy + dz * dz;
          if (len2 < 1e-12) continue;
          const len = Math.sqrt(len2);
          const diff = ((len - c.rest) / len) * c.stiff;
          const pa = pinned[c.i];
          const pb = pinned[c.j];
          if (pa && pb) continue;
          if (pa) {
            pos[ib] -= dx * diff;
            pos[ib + 1] -= dy * diff;
            pos[ib + 2] -= dz * diff;
          } else if (pb) {
            pos[ia] += dx * diff;
            pos[ia + 1] += dy * diff;
            pos[ia + 2] += dz * diff;
          } else {
            const half = diff * 0.5;
            pos[ia] += dx * half;
            pos[ia + 1] += dy * half;
            pos[ia + 2] += dz * half;
            pos[ib] -= dx * half;
            pos[ib + 1] -= dy * half;
            pos[ib + 2] -= dz * half;
          }
        }
        this.projectColliders(panel, iter < 2, fwdX, fwdY, fwdZ, false);
      }

      const maxReach = panel.spec.length * 1.15;
      const maxReach2 = maxReach * maxReach;
      for (let i = cols; i < count; i++) {
        const pIdx = (i % cols) * 3;
        const k = i * 3;
        const dx = pos[k] - pos[pIdx];
        const dy = pos[k + 1] - pos[pIdx + 1];
        const dz = pos[k + 2] - pos[pIdx + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > maxReach2) {
          const s = maxReach / Math.sqrt(d2);
          pos[k] = pos[pIdx] + dx * s;
          pos[k + 1] = pos[pIdx + 1] + dy * s;
          pos[k + 2] = pos[pIdx + 2] + dz * s;
        }
      }
      for (let p = 0; p < 12 && this.projectColliders(panel, false, 0, 0, 1, p >= 2) > 0; p++) { /* settle */ }
      this.syncMesh(panel);
    }

    for (let si = 0; si < this.strands.length; si++) {
      this.stepStrand(this.strands[si], windX, windY, windZ, dt2);
    }

    this.lastStepMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
  }

  private stepStrand(strand: InternalStrand, windX: number, windY: number, windZ: number, dt2: number): void {
    const { pos, prev, pinLocal, gravScale, drag, count, segLen } = strand;
    const stiff = Math.max(0.1, Math.min(0.98, strand.spec.stiffness ?? 0.85));
    const bendRest = segLen * 1.98;
    _m.copy(strand.spec.pinBone.matrixWorld);

    // Pin root node to `pinBone` local offset.
    _v.set(pinLocal[0], pinLocal[1], pinLocal[2]).applyMatrix4(_m);
    pos[0] = prev[0] = _v.x;
    pos[1] = prev[1] = _v.y;
    pos[2] = prev[2] = _v.z;

    for (let i = 1; i < count; i++) {
      const k = i * 3;
      const d = drag[i];
      const vx = (pos[k] - prev[k]) * d;
      const vy = (pos[k + 1] - prev[k + 1]) * d;
      const vz = (pos[k + 2] - prev[k + 2]) * d;
      prev[k] = pos[k];
      prev[k + 1] = pos[k + 1];
      prev[k + 2] = pos[k + 2];
      const spd = Math.hypot(vx, vy, vz);
      const sScale = spd > 0.16 ? 0.16 / spd : 1;
      const gs = gravScale[i];
      pos[k] += vx * sScale + windX * dt2 * (1.2 - 0.3 * Math.min(1, gs - 1));
      pos[k + 1] += vy * sScale + (windY - this.gravity * gs) * dt2;
      pos[k + 2] += vz * sScale + windZ * dt2 * (1.2 - 0.3 * Math.min(1, gs - 1));
    }

    const iters = Math.max(2, this.iterations);
    for (let iter = 0; iter < iters; iter++) {
      for (let i = 0; i < count - 1; i++) {
        const ia = i * 3;
        const ib = (i + 1) * 3;
        const dx = pos[ib] - pos[ia];
        const dy = pos[ib + 1] - pos[ia + 1];
        const dz = pos[ib + 2] - pos[ia + 2];
        const len2 = dx * dx + dy * dy + dz * dz;
        if (len2 < 1e-12) continue;
        const len = Math.sqrt(len2);
        const diff = ((len - segLen) / len) * stiff;
        if (i === 0) {
          pos[ib] -= dx * diff;
          pos[ib + 1] -= dy * diff;
          pos[ib + 2] -= dz * diff;
        } else {
          const half = diff * 0.5;
          pos[ia] += dx * half;
          pos[ia + 1] += dy * half;
          pos[ia + 2] += dz * half;
          pos[ib] -= dx * half;
          pos[ib + 1] -= dy * half;
          pos[ib + 2] -= dz * half;
        }
      }
      // Mild skip-1 bend constraint keeps braids hanging naturally without kinking.
      for (let i = 0; i < count - 2; i++) {
        const ia = i * 3;
        const ib = (i + 2) * 3;
        const dx = pos[ib] - pos[ia];
        const dy = pos[ib + 1] - pos[ia + 1];
        const dz = pos[ib + 2] - pos[ia + 2];
        const len2 = dx * dx + dy * dy + dz * dz;
        if (len2 < 1e-12) continue;
        const len = Math.sqrt(len2);
        if (len < bendRest) {
          const diff = ((len - bendRest) / len) * (stiff * 0.22);
          if (i === 0) {
            pos[ib] -= dx * diff;
            pos[ib + 1] -= dy * diff;
            pos[ib + 2] -= dz * diff;
          } else {
            const half = diff * 0.5;
            pos[ia] += dx * half;
            pos[ia + 1] += dy * half;
            pos[ia + 2] += dz * half;
            pos[ib] -= dx * half;
            pos[ib + 1] -= dy * half;
            pos[ib + 2] -= dz * half;
          }
        }
      }
      this.projectStrandColliders(strand, false);
    }
    // Exact final root-to-tip pass guarantees zero over-stretch after teleport/whip.
    for (let i = 0; i < count - 1; i++) {
      const ia = i * 3;
      const ib = (i + 1) * 3;
      const dx = pos[ib] - pos[ia];
      const dy = pos[ib + 1] - pos[ia + 1];
      const dz = pos[ib + 2] - pos[ia + 2];
      const len = Math.hypot(dx, dy, dz);
      if (len > segLen * 1.06) {
        const s = (segLen * 1.06) / len;
        pos[ib] = pos[ia] + dx * s;
        pos[ib + 1] = pos[ia + 1] + dy * s;
        pos[ib + 2] = pos[ia + 2] + dz * s;
      }
    }
    for (let p = 0; p < 8 && this.projectStrandColliders(strand, p >= 2) > 0; p++) { /* settle */ }
    if (strand.mesh) this.syncStrandMesh(strand);
    if (strand.ribbonMesh) this.syncRibbonTail(strand);
    if (strand.driveBones) this.driveStrandBones(strand, strand.driveBones);
  }

  private projectColliders(
    panel: InternalPanel,
    applyBias: boolean,
    fwdX = 0,
    fwdY = 0,
    fwdZ = 1,
    overRelax = false,
  ): number {
    const { pos, pinned, count, wrapped, radialCenter } = panel;
    const caps = this.worldCaps;
    const capsLen = caps.length;
    const bias = applyBias ? (panel.spec.outBias ?? 0) : 0;
    const usePanelBias = !wrapped && Math.abs(bias) > 1e-4;
    const sideSign = usePanelBias ? Math.sign(bias) : 0;
    let rcx = 0, rcz = 0;
    if (wrapped && applyBias && radialCenter) {
      _v.set(radialCenter[0], radialCenter[1], radialCenter[2]).applyMatrix4(panel.spec.pinBone.matrixWorld);
      rcx = _v.x;
      rcz = _v.z;
    }

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const py = pos[i * 3 + 1];
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    let hits = 0;
    for (let ci = 0; ci < capsLen; ci++) {
      const cap = caps[ci];
      const capMinY = (cap.ay < cap.by ? cap.ay : cap.by) - cap.r;
      const capMaxY = (cap.ay > cap.by ? cap.ay : cap.by) + cap.r;
      if (capMaxY < minY || capMinY > maxY) continue;
      const abx = cap.bx - cap.ax;
      const aby = cap.by - cap.ay;
      const abz = cap.bz - cap.az;
      const len2 = abx * abx + aby * aby + abz * abz;
      const invLen2 = len2 > 1e-8 ? 1 / len2 : 0;
      const r2 = cap.r * cap.r;
      for (let i = 0; i < count; i++) {
        if (pinned[i]) continue;
        const k = i * 3;
        let px = pos[k];
        let py = pos[k + 1];
        let pz = pos[k + 2];
        const t = invLen2 > 0
          ? Math.max(0, Math.min(1, ((px - cap.ax) * abx + (py - cap.ay) * aby + (pz - cap.az) * abz) * invLen2))
          : 0;
        const cx = cap.ax + abx * t;
        const cy = cap.ay + aby * t;
        const cz = cap.az + abz * t;
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const dist2 = dx * dx + dy * dy + dz * dz;
        if (dist2 < r2) {
          hits++;
          const dist = Math.sqrt(dist2);
          if (dist > 1e-6) {
            const targetR = overRelax ? cap.r + 0.0025 : cap.r;
            const push = (targetR - dist) / dist;
            px += dx * push;
            py += dy * push;
            pz += dz * push;
          } else if (wrapped && applyBias) {
            const rx = px - rcx;
            const rz = pz - rcz;
            const rl = Math.hypot(rx, rz) || 1;
            px += (rx / rl) * cap.r;
            pz += (rz / rl) * cap.r;
          } else if (usePanelBias) {
            px += fwdX * sideSign * cap.r;
            py += fwdY * sideSign * cap.r;
            pz += fwdZ * sideSign * cap.r;
          } else {
            pz += cap.r;
          }
          if (usePanelBias) {
            const intoGap = ((px - cx) * fwdX + (py - cy) * fwdY + (pz - cz) * fwdZ) * sideSign;
            if (intoGap < 0.016) {
              const bump = (0.016 - intoGap) * 0.45 * sideSign;
              px += fwdX * bump;
              py += fwdY * bump;
              pz += fwdZ * bump;
            }
          }
          pos[k] = px;
          pos[k + 1] = py;
          pos[k + 2] = pz;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const ky = i * 3 + 1;
      if (pos[ky] < 0.015) pos[ky] = 0.015;
    }
    return hits;
  }

  private projectStrandColliders(strand: InternalStrand, overRelax: boolean): number {
    const { pos, count } = strand;
    const caps = this.worldCaps;
    const capsLen = caps.length;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < count; i++) {
      const py = pos[i * 3 + 1];
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    let hits = 0;
    for (let ci = 0; ci < capsLen; ci++) {
      const cap = caps[ci];
      const capMinY = (cap.ay < cap.by ? cap.ay : cap.by) - cap.r;
      const capMaxY = (cap.ay > cap.by ? cap.ay : cap.by) + cap.r;
      if (capMaxY < minY || capMinY > maxY) continue;
      const abx = cap.bx - cap.ax;
      const aby = cap.by - cap.ay;
      const abz = cap.bz - cap.az;
      const len2 = abx * abx + aby * aby + abz * abz;
      const invLen2 = len2 > 1e-8 ? 1 / len2 : 0;
      const r2 = cap.r * cap.r;
      for (let i = 1; i < count; i++) {
        const k = i * 3;
        const px = pos[k];
        const py = pos[k + 1];
        const pz = pos[k + 2];
        const t = invLen2 > 0
          ? Math.max(0, Math.min(1, ((px - cap.ax) * abx + (py - cap.ay) * aby + (pz - cap.az) * abz) * invLen2))
          : 0;
        const cx = cap.ax + abx * t;
        const cy = cap.ay + aby * t;
        const cz = cap.az + abz * t;
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const dist2 = dx * dx + dy * dy + dz * dz;
        if (dist2 < r2) {
          hits++;
          const dist = Math.sqrt(dist2);
          if (dist > 1e-6) {
            const targetR = overRelax ? cap.r + 0.0025 : cap.r;
            const push = (targetR - dist) / dist;
            pos[k] = px + dx * push;
            pos[k + 1] = py + dy * push;
            pos[k + 2] = pz + dz * push;
          } else {
            pos[k + 2] = pz - cap.r;
          }
        }
      }
    }
    for (let i = 1; i < count; i++) {
      const ky = i * 3 + 1;
      if (pos[ky] < 0.015) pos[ky] = 0.015;
    }
    return hits;
  }

  /** Minimum signed clearance across ALL panels, skirts, and strands (`>= 0` = zero penetration). */
  minClearance(): number {
    let minD = Infinity;
    const caps = this.worldCaps;
    const checkVerts = (pos: Float64Array, startIdx: number, count: number, pinned?: Uint8Array) => {
      for (let i = startIdx; i < count; i++) {
        if (pinned && pinned[i]) continue;
        const px = pos[i * 3];
        const py = pos[i * 3 + 1];
        const pz = pos[i * 3 + 2];
        for (let ci = 0; ci < caps.length; ci++) {
          const cap = caps[ci];
          const abx = cap.bx - cap.ax;
          const aby = cap.by - cap.ay;
          const abz = cap.bz - cap.az;
          const len2 = abx * abx + aby * aby + abz * abz;
          const t = len2 > 1e-8
            ? Math.max(0, Math.min(1, ((px - cap.ax) * abx + (py - cap.ay) * aby + (pz - cap.az) * abz) / len2))
            : 0;
          const cx = cap.ax + abx * t;
          const cy = cap.ay + aby * t;
          const cz = cap.az + abz * t;
          const d = Math.hypot(px - cx, py - cy, pz - cz) - cap.r;
          if (d < minD) minD = d;
        }
      }
    };
    for (const panel of this.panels) checkVerts(panel.pos, 0, panel.count, panel.pinned);
    for (const strand of this.strands) checkVerts(strand.pos, 1, strand.count);
    return minD;
  }

  private driveStrandBones(strand: InternalStrand, bones: readonly THREE.Object3D[]): void {
    const nBones = bones.length;
    if (nBones === 0) return;
    const segsPerBone = strand.links / nBones;
    for (let bi = 0; bi < nBones; bi++) {
      const joint = bones[bi];
      const parent = joint.parent;
      if (!parent) continue;
      const sIdx = Math.min(strand.links - 1, Math.floor(bi * segsPerBone));
      const eIdx = Math.min(strand.links, Math.max(sIdx + 1, Math.round((bi + 1) * segsPerBone)));
      _m.copy(parent.matrixWorld).invert();
      _v.set(strand.pos[sIdx * 3], strand.pos[sIdx * 3 + 1], strand.pos[sIdx * 3 + 2]).applyMatrix4(_m);
      _v2.set(strand.pos[eIdx * 3], strand.pos[eIdx * 3 + 1], strand.pos[eIdx * 3 + 2]).applyMatrix4(_m).sub(_v);
      if (_v2.lengthSq() < 1e-8) continue;
      joint.quaternion.setFromUnitVectors(_down, _v2.normalize());
      joint.updateMatrixWorld(true);
    }
  }

  private syncMesh(panel: InternalPanel): void {
    if (!panel.geometry) return;
    const attr = panel.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    if (!panel.wrapped) {
      for (let i = 0; i < panel.count * 3; i++) arr[i] = panel.pos[i];
    } else {
      const { cols, rows, pos } = panel;
      const geomCols = cols + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const src = (r * cols + c) * 3;
          const dst = (r * geomCols + c) * 3;
          arr[dst] = pos[src];
          arr[dst + 1] = pos[src + 1];
          arr[dst + 2] = pos[src + 2];
        }
        // Seamless UV seam column duplicates col 0.
        const src0 = r * cols * 3;
        const dstEnd = (r * geomCols + cols) * 3;
        arr[dstEnd] = pos[src0];
        arr[dstEnd + 1] = pos[src0 + 1];
        arr[dstEnd + 2] = pos[src0 + 2];
      }
    }
    attr.needsUpdate = true;
    panel.geometry.computeVertexNormals();
  }

  private syncStrandMesh(strand: InternalStrand): void {
    if (!strand.geometry) return;
    const attr = strand.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const { pos, count, links, radiusTop, radiusBottom, twist, crossSection } = strand;
    // Reference side vector derived from pinBone world X axis for stable non-twisting frame.
    const me = strand.spec.pinBone.matrixWorld.elements;
    _v3.set(me[0], me[1], me[2]).normalize();
    if (_v3.lengthSq() < 1e-6) _v3.set(1, 0, 0);

    for (let i = 0; i < count; i++) {
      const v = i / links;
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      const i0 = Math.max(0, i - 1) * 3;
      const i1 = Math.min(links, i + 1) * 3;
      _v.set(pos[i1] - pos[i0], pos[i1 + 1] - pos[i0 + 1], pos[i1 + 2] - pos[i0 + 2]);
      if (_v.lengthSq() < 1e-10) _v.set(0, -1, 0);
      else _v.normalize();
      // Right (`_v2`) = normalize(tangent × ref), Forward (`_v4`) = tangent × right.
      _v2.crossVectors(_v, _v3);
      if (_v2.lengthSq() < 1e-6) _v2.set(0, 0, 1);
      else _v2.normalize();
      _v4.crossVectors(_v2, _v).normalize();

      const r = radiusTop + (radiusBottom - radiusTop) * v;
      if (crossSection === 'ribbon') {
        const dst = i * 6;
        arr[dst] = px - _v4.x * r;
        arr[dst + 1] = py - _v4.y * r;
        arr[dst + 2] = pz - _v4.z * r;
        arr[dst + 3] = px + _v4.x * r;
        arr[dst + 4] = py + _v4.y * r;
        arr[dst + 5] = pz + _v4.z * r;
      } else {
        const pinch = twist > 0 ? Math.sin(i * 2.1) * twist : 0;
        const rx = r + pinch;
        const rz = r - pinch * 0.6;
        const base = i * 15;
        // 4 cardinal points + seam wrap.
        const ox = _v4.x * rx, oy = _v4.y * rx, oz = _v4.z * rx;
        const zx = _v2.x * rz, zy = _v2.y * rz, zz = _v2.z * rz;
        arr[base] = px + ox; arr[base + 1] = py + oy; arr[base + 2] = pz + oz;
        arr[base + 3] = px + zx; arr[base + 4] = py + zy; arr[base + 5] = pz + zz;
        arr[base + 6] = px - ox; arr[base + 7] = py - oy; arr[base + 8] = pz - oz;
        arr[base + 9] = px - zx; arr[base + 10] = py - zy; arr[base + 11] = pz - zz;
        arr[base + 12] = px + ox; arr[base + 13] = py + oy; arr[base + 14] = pz + oz;
      }
    }
    attr.needsUpdate = true;
    strand.geometry.computeVertexNormals();
  }

  private syncRibbonTail(strand: InternalStrand): void {
    if (!strand.ribbonGeo) return;
    const attr = strand.ribbonGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const { pos, links } = strand;
    const kTie = Math.max(0, links - 1) * 3;
    const kTip = links * 3;
    const tx = pos[kTie], ty = pos[kTie + 1], tz = pos[kTie + 2];
    _v.set(pos[kTip] - tx, pos[kTip + 1] - ty, pos[kTip + 2] - tz);
    if (_v.lengthSq() < 1e-10) _v.set(0, -1, 0);
    else _v.normalize();
    const me = strand.spec.pinBone.matrixWorld.elements;
    _v3.set(me[0], me[1], me[2]).normalize();
    _v2.crossVectors(_v, _v3);
    if (_v2.lengthSq() < 1e-6) _v2.set(0, 0, -1);
    else _v2.normalize();
    _v4.crossVectors(_v2, _v).normalize(); // side across bow

    const len = strand.spec.ribbonLength ?? 0.065;
    const w = strand.spec.ribbonWidth ?? 0.018;
    const writeQuad = (offset: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, nx: number, ny: number, nz: number, hw: number) => {
      arr[offset] = x0 - nx * hw; arr[offset + 1] = y0 - ny * hw; arr[offset + 2] = z0 - nz * hw;
      arr[offset + 3] = x0 + nx * hw; arr[offset + 4] = y0 + ny * hw; arr[offset + 5] = z0 + nz * hw;
      arr[offset + 6] = x1 - nx * hw; arr[offset + 7] = y1 - ny * hw; arr[offset + 8] = z1 - nz * hw;
      arr[offset + 9] = x1 + nx * hw; arr[offset + 10] = y1 + ny * hw; arr[offset + 11] = z1 + nz * hw;
    };
    const bx = tx - _v2.x * 0.014, by = ty - _v2.y * 0.014, bz = tz - _v2.z * 0.014;
    // Two trailing tails fanning gently down-left and down-right
    writeQuad(0, bx, by, bz, bx + _v.x * len - _v4.x * len * 0.42, by + _v.y * len - _v4.y * len * 0.42, bz + _v.z * len - _v4.z * len * 0.42, _v4.x, _v4.y, _v4.z, w * 0.42);
    writeQuad(12, bx, by, bz, bx + _v.x * len + _v4.x * len * 0.42, by + _v.y * len + _v4.y * len * 0.42, bz + _v.z * len + _v4.z * len * 0.42, _v4.x, _v4.y, _v4.z, w * 0.42);
    // Two compact bow loops at the tie knot
    writeQuad(24, bx, by, bz, bx - _v4.x * len * 0.62 + _v.x * len * 0.12, by - _v4.y * len * 0.62 + _v.y * len * 0.12, bz - _v4.z * len * 0.62 + _v.z * len * 0.12, _v.x, _v.y, _v.z, w * 0.72);
    writeQuad(36, bx, by, bz, bx + _v4.x * len * 0.62 + _v.x * len * 0.12, by + _v4.y * len * 0.62 + _v.y * len * 0.12, bz + _v4.z * len * 0.62 + _v.z * len * 0.12, _v.x, _v.y, _v.z, w * 0.72);
    attr.needsUpdate = true;
    strand.ribbonGeo.computeVertexNormals();
  }

  dispose(): void {
    for (const p of this.panels) p.geometry?.dispose();
    for (const s of this.strands) {
      s.geometry?.dispose();
      s.ribbonGeo?.dispose();
    }
  }
}
