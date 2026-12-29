/**
 * Deterministic offline XPBD cloth settler (Macklin et al. 2016) with:
 *   - flat-pattern rest-length warp / weft / bias stretch constraints
 *   - seam-stitching & optional welding across pattern panels
 *   - dihedral bending stiffness matched to real fabric weights & stiffnesses
 *   - smooth analytical bare-body SDF contact + Coulomb friction + limb side-guards
 *   - layered inner-garment shell collision (so jackets, cardigans & coats drape cleanly OVER inner layers)
 *   - post-settle baked crease/squeeze signal + soft cavity ambient occlusion
 *
 * Pure TypeScript — runs ONLY offline during `bake.mjs`. Never ships to or runs on the phone.
 */
import { bodySdfAndGrad, clamp } from './bodyModel';
import type { GarmentMesh } from './patternMesh';

export interface FabricSimProps {
  /** Area density (kg/m²). */
  readonly density: number;
  /** Stretch compliance along warp, weft, bias (m/N scaled for XPBD). */
  readonly warpComp: number;
  readonly weftComp: number;
  readonly biasComp: number;
  /** Bending resistance factor `[0..1]` per substep. */
  readonly bendStiff: number;
  /** Friction coefficient against skin/inner garment. */
  readonly friction: number;
  /** Cloth offset/thickness above collision surface (m). */
  readonly thickness: number;
}

export const FABRIC_SIM: Record<GarmentMesh['fabricKey'], FabricSimProps> = {
  jersey: { density: 0.18, warpComp: 1e-6, weftComp: 2.5e-6, biasComp: 4e-5, bendStiff: 0.08, friction: 0.55, thickness: 0.0028 },
  twill: { density: 0.25, warpComp: 5e-7, weftComp: 8e-7, biasComp: 2.5e-5, bendStiff: 0.20, friction: 0.52, thickness: 0.0032 },
  denim: { density: 0.40, warpComp: 3e-7, weftComp: 5e-7, biasComp: 1.5e-5, bendStiff: 0.36, friction: 0.58, thickness: 0.0040 },
  knit: { density: 0.42, warpComp: 8e-6, weftComp: 1.4e-5, biasComp: 5e-5, bendStiff: 0.22, friction: 0.72, thickness: 0.0055 },
  coating: { density: 0.46, warpComp: 6e-7, weftComp: 7e-7, biasComp: 1.8e-5, bendStiff: 0.44, friction: 0.62, thickness: 0.0052 },
};

/** Fast spatial hash shell for outer-layer garments colliding against settled inner garments. */
export class GarmentCollisionShell {
  private readonly cellSize = 0.028;
  private readonly buckets = new Map<number, number[]>();
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly count: number;

  constructor(meshes: readonly GarmentMesh[]) {
    let total = 0;
    for (const m of meshes) total += m.vertCount;
    this.count = total;
    this.pos = new Float32Array(total * 3);
    this.nrm = new Float32Array(total * 3);
    let o = 0;
    for (const m of meshes) {
      const n = computeNormals(m.pos, m.indices, m.vertCount);
      this.pos.set(m.pos, o * 3);
      this.nrm.set(n, o * 3);
      for (let i = 0; i < m.vertCount; i++) {
        const vi = o + i;
        const hx = Math.floor(this.pos[vi * 3] / this.cellSize);
        const hy = Math.floor(this.pos[vi * 3 + 1] / this.cellSize);
        const hz = Math.floor(this.pos[vi * 3 + 2] / this.cellSize);
        const key = ((hx * 73856093) ^ (hy * 19349663) ^ (hz * 83492791)) | 0;
        let b = this.buckets.get(key);
        if (!b) {
          b = [];
          this.buckets.set(key, b);
        }
        b.push(vi);
      }
      o += m.vertCount;
    }
  }

  /** Push `(x, y, z)` outward if it falls behind or inside the outer surface of an inner garment shell. */
  pushOut(x: number, y: number, z: number, pad: number): { hit: boolean; x: number; y: number; z: number; nx: number; ny: number; nz: number } {
    if (!this.count) return { hit: false, x, y, z, nx: 0, ny: 1, nz: 0 };
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let bestD2 = 0.036 * 0.036;
    let best = -1;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const key = (((cx + dx) * 73856093) ^ ((cy + dy) * 19349663) ^ ((cz + dz) * 83492791)) | 0;
          const b = this.buckets.get(key);
          if (!b) continue;
          for (let k = 0; k < b.length; k++) {
            const j = b[k];
            const ox = x - this.pos[j * 3];
            const oy = y - this.pos[j * 3 + 1];
            const oz = z - this.pos[j * 3 + 2];
            const d2 = ox * ox + oy * oy + oz * oz;
            if (d2 < bestD2) {
              bestD2 = d2;
              best = j;
            }
          }
        }
      }
    }
    if (best < 0) return { hit: false, x, y, z, nx: 0, ny: 1, nz: 0 };
    const px = this.pos[best * 3];
    const py = this.pos[best * 3 + 1];
    const pz = this.pos[best * 3 + 2];
    const nx = this.nrm[best * 3];
    const ny = this.nrm[best * 3 + 1];
    const nz = this.nrm[best * 3 + 2];
    const signed = (x - px) * nx + (y - py) * ny + (z - pz) * nz;
    if (signed < pad && signed > -0.045) {
      const push = pad - signed;
      return { hit: true, x: x + nx * push, y: y + ny * push, z: z + nz * push, nx, ny, nz };
    }
    return { hit: false, x, y, z, nx, ny, nz };
  }
}

export function computeNormals(pos: Float32Array, indices: Uint32Array, vertCount: number): Float32Array {
  const nrm = new Float32Array(vertCount * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const abx = pos[b] - pos[a];
    const aby = pos[b + 1] - pos[a + 1];
    const abz = pos[b + 2] - pos[a + 2];
    const acx = pos[c] - pos[a];
    const acy = pos[c + 1] - pos[a + 1];
    const acz = pos[c + 2] - pos[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    nrm[a] += nx;
    nrm[a + 1] += ny;
    nrm[a + 2] += nz;
    nrm[b] += nx;
    nrm[b + 1] += ny;
    nrm[b + 2] += nz;
    nrm[c] += nx;
    nrm[c + 1] += ny;
    nrm[c + 2] += nz;
  }
  for (let i = 0; i < vertCount; i++) {
    const o = i * 3;
    const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1;
    nrm[o] /= l;
    nrm[o + 1] /= l;
    nrm[o + 2] /= l;
  }
  return nrm;
}

export interface SettleOptions {
  readonly steps?: number;
  readonly substeps?: number;
  readonly dt?: number;
  readonly innerShell?: GarmentCollisionShell;
  /** Optional extra vertical offset clearance over inner shell (m). */
  readonly shellPad?: number;
  /** Gravity (m/s², default 9.81). */
  readonly gravity?: number;
  /** Gentle tether toward initial wrap pose (`0..1`, prevents drift on open hems / jackets). */
  readonly tether?: number;
}

/**
 * Settle a garment mesh deterministically using offline XPBD iterations.
 * Updates `mesh.pos`, `mesh.ao`, and `mesh.squeeze` in place.
 */
export function settleGarment(
  mesh: GarmentMesh,
  seamPairs: Uint32Array,
  opts: SettleOptions = {},
): void {
  const sim = FABRIC_SIM[mesh.fabricKey];
  const steps = opts.steps ?? 90;
  const substeps = opts.substeps ?? 4;
  const dt = (opts.dt ?? 1 / 60) / substeps;
  const g = opts.gravity ?? 9.81;
  const shell = opts.innerShell;
  const shellPad = opts.shellPad ?? (sim.thickness + 0.0045);
  const tether = opts.tether ?? 0.0;

  const n = mesh.vertCount;
  const p = mesh.pos;
  const prev = new Float32Array(p);
  const goal = mesh.initPos;
  const invMass = new Float32Array(n);
  const sideGuardNx = new Float32Array(n);
  const sideGuardNy = new Float32Array(n);
  const sideGuardNz = new Float32Array(n);
  const panelCol = new Uint8Array(n);

  for (const mp of mesh.panels) {
    const end = mp.vertOffset + (mp.cols + 1) * (mp.rows + 1);
    for (let i = mp.vertOffset; i < end; i++) {
      panelCol[i] = mp.panel.colMask;
    }
  }
  for (let i = 0; i < n; i++) {
    const pw = clamp(mesh.pin[i], 0, 1);
    invMass[i] = pw >= 0.999 ? 0 : (1 - pw * 0.95) / Math.max(0.01, sim.density * 0.015);
    if (mesh.hasLimbAxis[i]) {
      const o = i * 3;
      const dx = goal[o] - mesh.limbAxis[o];
      const dy = goal[o + 1] - mesh.limbAxis[o + 1];
      const dz = goal[o + 2] - mesh.limbAxis[o + 2];
      const len = Math.hypot(dx, dy, dz) || 1;
      sideGuardNx[i] = dx / len;
      sideGuardNy[i] = dy / len;
      sideGuardNz[i] = dz / len;
    }
  }

  // Push initial garment slightly outside body / inner shell before settling so nothing starts trapped inside!
  for (let i = 0; i < n; i++) {
    if (invMass[i] === 0) continue;
    const o = i * 3;
    const hit = bodySdfAndGrad(p[o], p[o + 1], p[o + 2], panelCol[i]);
    if (hit.d < sim.thickness + 0.001) {
      const push = sim.thickness + 0.001 - hit.d;
      p[o] += hit.nx * push;
      p[o + 1] += hit.ny * push;
      p[o + 2] += hit.nz * push;
    }
    if (shell) {
      const sh = shell.pushOut(p[o], p[o + 1], p[o + 2], shellPad);
      if (sh.hit) {
        p[o] = sh.x;
        p[o + 1] = sh.y;
        p[o + 2] = sh.z;
      }
    }
    prev[o] = p[o];
    prev[o + 1] = p[o + 1];
    prev[o + 2] = p[o + 2];
  }

  const edges = mesh.edges;
  const edgeRest = mesh.edgeRest;
  const edgeKind = mesh.edgeKind;
  const edgeCount = edgeRest.length;
  const bends = mesh.bends;
  const bendCount = bends.length / 4;
  const seamCount = seamPairs.length / 2;

  const damp = Math.max(0.75, 1 - 6.0 * dt);
  const invDt2 = 1 / (dt * dt);
  const comps = [sim.warpComp * invDt2, sim.weftComp * invDt2, sim.biasComp * invDt2];
  const vmax = 0.015; // clamp max velocity per substep (m) so settle stays unconditionally stable

  for (let step = 0; step < steps; step++) {
    const rev = (step & 1) === 1;
    // Ramp gravity smoothly across first 25 steps while seams snap closed cleanly.
    const gravScale = Math.min(1, (step + 1) / 25);
    const dyG = -0.5 * g * gravScale * dt * dt * 2.0;

    for (let sub = 0; sub < substeps; sub++) {
      // 1. Integrate velocities + gravity + gentle tether.
      for (let i = 0; i < n; i++) {
        const w = invMass[i];
        if (w === 0) continue;
        const o = i * 3;
        let vx = (p[o] - prev[o]) * damp;
        let vy = (p[o + 1] - prev[o + 1]) * damp;
        let vz = (p[o + 2] - prev[o + 2]) * damp;
        const v2 = vx * vx + vy * vy + vz * vz;
        if (v2 > vmax * vmax) {
          const s = vmax / Math.sqrt(v2);
          vx *= s;
          vy *= s;
          vz *= s;
        }
        prev[o] = p[o];
        prev[o + 1] = p[o + 1];
        prev[o + 2] = p[o + 2];
        p[o] += vx;
        p[o + 1] += vy + dyG;
        p[o + 2] += vz;
        if (tether > 0) {
          const tk = tether * 0.08;
          p[o] += (goal[o] - p[o]) * tk;
          p[o + 1] += (goal[o + 1] - p[o + 1]) * tk;
          p[o + 2] += (goal[o + 2] - p[o + 2]) * tk;
        }
      }

      // 2. Seam stitch constraints (strong pull uniting paired panel boundaries).
      for (let k = 0; k < seamCount; k++) {
        const j = rev ? seamCount - 1 - k : k;
        const a = seamPairs[j * 2];
        const b = seamPairs[j * 2 + 1];
        const wa = invMass[a];
        const wb = invMass[b];
        const wSum = wa + wb;
        if (wSum === 0) continue;
        const oa = a * 3;
        const ob = b * 3;
        const dx = p[oa] - p[ob];
        const dy = p[oa + 1] - p[ob + 1];
        const dz = p[oa + 2] - p[ob + 2];
        const corr = 0.85 / wSum;
        p[oa] -= dx * wa * corr;
        p[oa + 1] -= dy * wa * corr;
        p[oa + 2] -= dz * wa * corr;
        p[ob] += dx * wb * corr;
        p[ob + 1] += dy * wb * corr;
        p[ob + 2] += dz * wb * corr;
      }

      // 3. Anisotropic warp / weft / bias stretch constraints.
      for (let k = 0; k < edgeCount; k++) {
        const j = rev ? edgeCount - 1 - k : k;
        const a = edges[j * 2];
        const b = edges[j * 2 + 1];
        const wa = invMass[a];
        const wb = invMass[b];
        if (wa + wb === 0) continue;
        const oa = a * 3;
        const ob = b * 3;
        const dx = p[oa] - p[ob];
        const dy = p[oa + 1] - p[ob + 1];
        const dz = p[oa + 2] - p[ob + 2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-7) continue;
        const diff = len - edgeRest[j];
        // Compression is softer so cloth buckles into realistic natural folds instead of exploding!
        const soft = diff < 0 ? 0.35 : 1.0;
        const alpha = comps[edgeKind[j]];
        const s = (0.78 * soft * diff) / (len * (wa + wb + alpha));
        p[oa] -= dx * wa * s;
        p[oa + 1] -= dy * wa * s;
        p[oa + 2] -= dz * wa * s;
        p[ob] += dx * wb * s;
        p[ob + 1] += dy * wb * s;
        p[ob + 2] += dz * wb * s;
      }

      // 4. Lightweight dihedral Laplacian bending across shared edges (keeps wool crisp, jersey soft).
      const bk = sim.bendStiff * 0.22;
      if (bk > 0) {
        for (let j = 0; j < bendCount; j++) {
          const i0 = bends[j * 4];
          const i1 = bends[j * 4 + 1];
          const i2 = bends[j * 4 + 2];
          const i3 = bends[j * 4 + 3];
          const w2 = invMass[i2];
          const w3 = invMass[i3];
          const wSum = w2 + w3;
          if (wSum === 0) continue;
          const o0 = i0 * 3;
          const o1 = i1 * 3;
          const o2 = i2 * 3;
          const o3 = i3 * 3;
          const mx = 0.5 * (p[o0] + p[o1]);
          const my = 0.5 * (p[o0 + 1] + p[o1 + 1]);
          const mz = 0.5 * (p[o0 + 2] + p[o1 + 2]);
          const gx = 0.5 * (goal[o2] + goal[o3]) - 0.5 * (goal[o0] + goal[o1]);
          const gy = 0.5 * (goal[o2 + 1] + goal[o3 + 1]) - 0.5 * (goal[o0 + 1] + goal[o1 + 1]);
          const gz = 0.5 * (goal[o2 + 2] + goal[o3 + 2]) - 0.5 * (goal[o0 + 2] + goal[o1 + 2]);
          const tx = mx + gx;
          const ty = my + gy;
          const tz = mz + gz;
          const dx = 0.5 * (p[o2] + p[o3]) - tx;
          const dy = 0.5 * (p[o2 + 1] + p[o3 + 1]) - ty;
          const dz = 0.5 * (p[o2 + 2] + p[o3 + 2]) - tz;
          const k2 = bk * (w2 / wSum);
          const k3 = bk * (w3 / wSum);
          p[o2] -= dx * k2;
          p[o2 + 1] -= dy * k2;
          p[o2 + 2] -= dz * k2;
          p[o3] -= dx * k3;
          p[o3 + 1] -= dy * k3;
          p[o3 + 2] -= dz * k3;
        }
      }

      // 5. Bare-body SDF collision + limb side-guard + layered inner-garment collision + friction.
      const mu = sim.friction;
      for (let i = 0; i < n; i++) {
        if (invMass[i] === 0) continue;
        const o = i * 3;
        let x = p[o];
        let y = p[o + 1];
        let z = p[o + 2];

        // Prevent sleeve/leg wrap-through past limb centerline.
        if (mesh.hasLimbAxis[i]) {
          const dotSide =
            (x - mesh.limbAxis[o]) * sideGuardNx[i] +
            (y - mesh.limbAxis[o + 1]) * sideGuardNy[i] +
            (z - mesh.limbAxis[o + 2]) * sideGuardNz[i];
          if (dotSide < 0.008) {
            const lift = 0.008 - dotSide;
            x += sideGuardNx[i] * lift;
            y += sideGuardNy[i] * lift;
            z += sideGuardNz[i] * lift;
          }
        }

        const hit = bodySdfAndGrad(x, y, z, panelCol[i]);
        if (hit.d < sim.thickness) {
          const push = sim.thickness - hit.d;
          x += hit.nx * push;
          y += hit.ny * push;
          z += hit.nz * push;
          // Tangential Coulomb friction damping against skin.
          const vx = x - prev[o];
          const vy = y - prev[o + 1];
          const vz = z - prev[o + 2];
          const vn = vx * hit.nx + vy * hit.ny + vz * hit.nz;
          const tx = vx - vn * hit.nx;
          const ty = vy - vn * hit.ny;
          const tz = vz - vn * hit.nz;
          const f = Math.min(1, mu * push * 40);
          prev[o] += tx * f;
          prev[o + 1] += ty * f;
          prev[o + 2] += tz * f;
        }

        if (shell) {
          const sh = shell.pushOut(x, y, z, shellPad);
          if (sh.hit) {
            x = sh.x;
            y = sh.y;
            z = sh.z;
          }
        }

        // Floor contact (never let long coat or hem drop below floor).
        if (y < 0.01) y = 0.01;
        p[o] = x;
        p[o + 1] = y;
        p[o + 2] = z;
      }
    }

    // Final exact seam stitch pass (3 Gauss-Seidel sweeps so 3-way cuff/sleeve corners converge to <0.5 mm).
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < seamCount; k++) {
        const a = seamPairs[k * 2];
        const b = seamPairs[k * 2 + 1];
        const wa = invMass[a];
        const wb = invMass[b];
        if (wa + wb === 0) continue;
        const oa = a * 3;
        const ob = b * 3;
        const mx = (p[oa] * wb + p[ob] * wa) / (wa + wb);
        const my = (p[oa + 1] * wb + p[ob + 1] * wa) / (wa + wb);
        const mz = (p[oa + 2] * wb + p[ob + 2] * wa) / (wa + wb);
        p[oa] = p[ob] = mx;
        p[oa + 1] = p[ob + 1] = my;
        p[oa + 2] = p[ob + 2] = mz;
      }
    }
  }

  // Bake per-vertex squeeze (compression -> micro-wrinkle intensity) & soft cavity AO.
  const sumSq = new Float32Array(n);
  const cntSq = new Uint16Array(n);
  for (let j = 0; j < edgeCount; j++) {
    const a = edges[j * 2];
    const b = edges[j * 2 + 1];
    const len = Math.hypot(
      p[a * 3] - p[b * 3],
      p[a * 3 + 1] - p[b * 3 + 1],
      p[a * 3 + 2] - p[b * 3 + 2],
    );
    const comp = clamp((edgeRest[j] - len) / (edgeRest[j] || 1e-6), 0, 0.35);
    sumSq[a] += comp;
    sumSq[b] += comp;
    cntSq[a]++;
    cntSq[b]++;
  }
  const nrm = computeNormals(p, mesh.indices, n);
  for (let i = 0; i < n; i++) {
    mesh.squeeze[i] = cntSq[i] ? sumSq[i] / cntSq[i] : 0;
    const o = i * 3;
    const hit = bodySdfAndGrad(p[o], p[o + 1], p[o + 2], panelCol[i]);
    const nearBody = clamp(1 - hit.d / 0.032, 0, 1);
    const sqDark = clamp(mesh.squeeze[i] * 3.8, 0, 0.35);
    const underArm = Math.abs(p[o]) < 0.175 && p[o + 1] > 1.18 && p[o + 1] < 1.32 && nrm[o + 1] < 0 ? 0.18 : 0;
    const seamDark = mesh.distCm[o] < 0.7 ? 0.14 : 0;
    mesh.ao[i] = clamp(1 - 0.14 * nearBody - sqDark * 0.5 - underArm - seamDark, 0.52, 1.0);
  }
}
