/**
 * Skeleton-worn hanging cloth panels (`src/experimental/cloth/worn.ts`).
 *
 * Works with ANY `THREE.Object3D` skeleton / `HumanoidRig` — ZERO dependency on
 * `MeasuredBody` or `human.body`. Complements `ClothSim` (`./sim.ts`) by allowing:
 *   - arbitrary `(cols, rows)` resolution per panel
 *   - bone-attached capsule colliders (pelvis, torso, thighs, shins, arms, hands)
 *   - exact determinism (no `Math.random()`, no wall clock inside solver)
 *   - dash / teleport carry (zero explosion, strict edge stretch clamping)
 *   - hitstop (`timeScale = 0`) and *noticing* slow-motion (`timeScale = 0.5`)
 *   - adaptive grid sizing (`recommendPanelGrid`) so budgets never freeze the board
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
  pos: Float64Array;
  prev: Float64Array;
  pinLocal: Float64Array;
  pinned: Uint8Array;
  constraints: InternalConstraint[];
  geometry?: THREE.BufferGeometry;
  mesh?: THREE.Mesh;
}

interface WorldCapsule {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  r: number;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _m = new THREE.Matrix4();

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

    const idx = (c: number, r: number) => r * cols + c;
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const w = spec.widthTop + (spec.widthBottom - spec.widthTop) * v;
      for (let c = 0; c < cols; c++) {
        const u = cols > 1 ? c / (cols - 1) - 0.5 : 0;
        const arcAngle = u * 1.45;
        const lx = spec.offset[0] + Math.sin(arcAngle) * w * 0.52;
        const ly = spec.offset[1] - v * spec.length;
        const lz = spec.offset[2] + (outBias !== 0 ? Math.sign(outBias) * (Math.cos(arcAngle) - 0.72) * Math.abs(outBias) + outBias * v * 0.55 : 0);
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
        // Across-2-column brace keeps higher-res panels from pinching between legs while staying lean on 6x5 phone grids.
        if (cols >= 8 && c + 2 < cols) link(i, idx(c + 2, r), Math.min(0.92, stiff * 1.15));
        if (c + 1 < cols && r + 1 < rows) {
          link(i, idx(c + 1, r + 1), stiff * 0.65);
          link(idx(c + 1, r), idx(c, r + 1), stiff * 0.65);
        }
        // Mild bend constraints across 2 rows for natural drape folds without flat board rigidity
        if (r + 2 < rows) link(i, idx(c, r + 2), stiff * 0.3);
      }
    }

    const panel: InternalPanel = { spec, cols, rows, count, pos, prev, pinLocal, pinned, constraints };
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

  private createPanelGeometry(panel: InternalPanel): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const { cols, rows, count } = panel;
    const positions = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const indices: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        uvs[i * 2] = c / (cols - 1);
        uvs[i * 2 + 1] = 1 - r / (rows - 1);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  /** Snap all cloth panels cleanly to their rest poses in current skeleton world space. */
  reset(): void {
    this.root.updateMatrixWorld(true);
    this.prevRootPos.setFromMatrixPosition(this.root.matrixWorld);
    for (const panel of this.panels) this.resetPanel(panel);
    this.updateWorldCapsules();
    for (const panel of this.panels) {
      for (let p = 0; p < 12 && this.projectColliders(panel, false, 0, 0, 1, p >= 2) > 0; p++) { /* settle overlaps */ }
      this.syncMesh(panel);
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

  /** Step all panels deterministically. `timeScale = 0` freezes (hitstop); `0.5` slows (*noticing*). */
  step(dt: number, windX = 0, windY = 0, windZ = 0, timeScale = 1.0): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const effDt = Math.max(0, Math.min(0.05, dt)) * Math.max(0, timeScale);
    if (effDt <= 0) {
      this.lastStepMs = 0;
      return;
    }

    this.root.updateMatrixWorld(true);
    if (!this.initialized) this.reset();

    // Detect sudden teleport jumps (`> teleportThreshold`) and carry cloth along rigidly!
    _v.setFromMatrixPosition(this.root.matrixWorld);
    const jx = _v.x - this.prevRootPos.x;
    const jy = _v.y - this.prevRootPos.y;
    const jz = _v.z - this.prevRootPos.z;
    const jumpDist = Math.hypot(jx, jy, jz);
    if (jumpDist > this.teleportThreshold) {
      for (const panel of this.panels) {
        for (let i = 0; i < panel.count; i++) {
          panel.pos[i * 3] += jx; panel.pos[i * 3 + 1] += jy; panel.pos[i * 3 + 2] += jz;
          panel.prev[i * 3] += jx; panel.prev[i * 3 + 1] += jy; panel.prev[i * 3 + 2] += jz;
        }
      }
    }
    this.prevRootPos.copy(_v);

    this.updateWorldCapsules();
    const dt2 = effDt * effDt;

    for (const panel of this.panels) {
      const damping = 1 - (panel.spec.damping ?? 0.08);
      const { pos, prev, pinned, pinLocal, count, cols } = panel;
      _m.copy(panel.spec.pinBone.matrixWorld);

      // Update pin row (`row = 0`) and integrate free vertices with Verlet + wind + gravity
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
          // Clamp extreme velocity from violent dash/spin so cloth stays composed and smooth
          const spd = Math.hypot(vx, vy, vz);
          const maxStep = 0.22;
          const sScale = spd > maxStep ? maxStep / spd : 1;
          pos[k] += vx * sScale + windX * dt2;
          pos[k + 1] += vy * sScale + (windY - this.gravity) * dt2;
          pos[k + 2] += vz * sScale + windZ * dt2;
        }
      }

      // Distance constraints + capsule projection iterations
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
        // Apply outward thigh/knee bias on early iterations in bone-local forward direction so panels ride outside knees.
        this.projectColliders(panel, iter < 2, fwdX, fwdY, fwdZ);
      }

      // Keep vertical span safe even under extreme dash accelerations (`<= 1.15 * length`)
      const maxReach = panel.spec.length * 1.15;
      const maxReach2 = maxReach * maxReach;
      for (let i = cols; i < count; i++) {
        const col = i % cols;
        const pIdx = col * 3;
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
      // Settle overlapping capsules so zero penetration holds even in tight dash crouches.
      for (let p = 0; p < 12 && this.projectColliders(panel, false, 0, 0, 1, p >= 2) > 0; p++) { /* settle overlaps */ }
      this.syncMesh(panel);
    }

    this.lastStepMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
  }

  private projectColliders(
    panel: InternalPanel,
    applyBias: boolean,
    fwdX = 0,
    fwdY = 0,
    fwdZ = 1,
    overRelax = false,
  ): number {
    const { pos, pinned, count } = panel;
    const caps = this.worldCaps;
    const capsLen = caps.length;
    const bias = applyBias ? (panel.spec.outBias ?? 0) : 0;
    const useBias = Math.abs(bias) > 1e-4;
    const sideSign = useBias ? Math.sign(bias) : 0;
    // Fast Y-range broadphase skips upper-body / arm capsules completely for skirt/tunic panels.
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
          } else if (useBias) {
            px += fwdX * sideSign * cap.r;
            py += fwdY * sideSign * cap.r;
            pz += fwdZ * sideSign * cap.r;
          } else {
            pz += cap.r;
          }
          if (useBias) {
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
    // Keep above floor plane `y >= 0.015`
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const ky = i * 3 + 1;
      if (pos[ky] < 0.015) pos[ky] = 0.015;
    }
    return hits;
  }

  /** Minimum signed clearance between free cloth vertices and all active body capsules (`>= 0` means zero penetration!). */
  minClearance(): number {
    let minD = Infinity;
    const caps = this.worldCaps;
    for (const panel of this.panels) {
      const { pos, pinned, count } = panel;
      for (let i = 0; i < count; i++) {
        if (pinned[i]) continue;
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
    }
    return minD;
  }

  private syncMesh(panel: InternalPanel): void {
    if (!panel.geometry) return;
    const attr = panel.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < panel.count * 3; i++) arr[i] = panel.pos[i];
    attr.needsUpdate = true;
    panel.geometry.computeVertexNormals();
  }

  dispose(): void {
    for (const p of this.panels) p.geometry?.dispose();
  }
}
