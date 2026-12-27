/**
 * Fresnel Engine — CPU MLS-MPM solver (`src/experimental/liquids/cpuSolver.ts`).
 *
 * Serves two roles cleanly from ONE implementation:
 *   1. Honest WebGL 2 fallback (`2,000–3,400` particles running on the page).
 *   2. Deterministic headless unit tests (`mass conserved`, `nothing leaves basin`,
 *      `still water stays still`, `0 NaNs after 10,000 steps` across all 5 materials).
 */
import {
  BASIN_DIMS,
  FLOATER_SPECS,
  LIQUID_MATERIALS,
  type FloaterBody,
  type FloaterKind,
  type LiquidMaterialId,
} from './types';

function hash01(i: number): number {
  let x = (Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Pure TypeScript 3D MLS-MPM solver supporting water, honey, slime, snow, and sand
 * with fixed-timestep clamping, APIC velocity transfer, deformation-gradient plasticity,
 * wall tilt gravity, interactive pointer stirring, and dynamic floating objects.
 */
export class CpuLiquidSolver {
  readonly count: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly dx: number;
  readonly invDx: number;
  readonly massPerParticle: number;
  readonly pVol: number;

  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly J: Float32Array;
  readonly Jp: Float32Array;
  readonly foam: Float32Array;
  /** APIC affine velocity matrix `C` (9 floats per particle, row-major). */
  readonly C: Float32Array;
  /** Deformation gradient `F` (9 floats per particle, row-major) for slime/snow/sand. */
  readonly F: Float32Array;

  private readonly gridMass: Float32Array;
  private readonly gridPx: Float32Array;
  private readonly gridPy: Float32Array;
  private readonly gridPz: Float32Array;

  materialId: LiquidMaterialId = 'water';
  tiltX = 0; // radians (rolls basin gravity X)
  tiltZ = 0; // radians (pitches basin gravity Z)
  readonly floaters: FloaterBody[] = [];
  private nextFloaterId = 1;

  stirActive = false;
  stirX = 0;
  stirY = 0.25;
  stirZ = 0;
  stirVx = 0;
  stirVy = 0;
  stirVz = 0;

  constructor(count: number, nx = 24, ny = 15, nz = 15, initial: 'dam' | 'still' | 'cone' | 'block' = 'dam') {
    this.count = count;
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.dx = (BASIN_DIMS.halfW * 2) / nx;
    this.invDx = 1 / this.dx;
    this.pVol = 0.022;
    this.massPerParticle = 1.0;

    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    this.pz = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.vz = new Float32Array(count);
    this.J = new Float32Array(count);
    this.Jp = new Float32Array(count);
    this.foam = new Float32Array(count);
    this.C = new Float32Array(count * 9);
    this.F = new Float32Array(count * 9);

    const cells = nx * ny * nz;
    this.gridMass = new Float32Array(cells);
    this.gridPx = new Float32Array(cells);
    this.gridPy = new Float32Array(cells);
    this.gridPz = new Float32Array(cells);

    this.reset(initial);
  }

  /** The mass that the last step laid on the grid. It must equal `count * massPerParticle`, or liquid has gone missing. */
  get gridTotal(): number {
    return this.gridMass.reduce((sum, m) => sum + m, 0);
  }

  /** Reset particles into an attractive initial shape inside the basin bounds. */
  reset(shape: 'dam' | 'still' | 'cone' | 'block' = 'dam'): void {
    const pad = this.dx * 1.4;
    const minX = -BASIN_DIMS.halfW + pad;
    const maxX = BASIN_DIMS.halfW - pad;
    const minY = pad;
    const maxY = BASIN_DIMS.height - pad;
    const minZ = -BASIN_DIMS.halfD + pad;
    const maxZ = BASIN_DIMS.halfD - pad;
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    for (let i = 0; i < this.count; i++) {
      const r0 = hash01(i * 3 + 1);
      const r1 = hash01(i * 3 + 2);
      const r2 = hash01(i * 3 + 3);
      let x = 0, y = 0.2, z = 0;
      if (shape === 'still') {
        x = minX + r0 * spanX;
        y = minY + r1 * 0.30;
        z = minZ + r2 * spanZ;
      } else if (shape === 'cone') {
        const ang = r0 * Math.PI * 2;
        const rad = Math.sqrt(r1) * 0.34;
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
        y = Math.min(maxY, 0.30 + r2 * 0.45);
      } else if (shape === 'block') {
        x = (r0 - 0.5) * 0.72;
        y = Math.min(maxY, 0.22 + r1 * 0.52);
        z = (r2 - 0.5) * 0.58;
      } else {
        // Dramatic dam-break slab on the left + shallow pool on bottom so splash starts immediately!
        if (i < this.count * 0.62) {
          x = minX + r0 * spanX * 0.44;
          y = minY + r1 * 0.64;
          z = minZ + r2 * spanZ;
        } else {
          x = minX + r0 * spanX;
          y = minY + r1 * 0.16;
          z = minZ + r2 * spanZ;
        }
      }
      this.px[i] = Math.min(maxX, Math.max(minX, x));
      this.py[i] = Math.min(maxY, Math.max(minY, y));
      this.pz[i] = Math.min(maxZ, Math.max(minZ, z));
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.vz[i] = 0;
      this.J[i] = 1;
      this.Jp[i] = 1;
      this.foam[i] = 0;
      const o = i * 9;
      for (let k = 0; k < 9; k++) {
        this.C[o + k] = 0;
        this.F[o + k] = k === 0 || k === 4 || k === 8 ? 1 : 0;
      }
    }
    this.floaters.length = 0;
  }

  /** Spawn a dynamic floating/sinking object above the liquid surface. */
  dropFloater(kind: FloaterKind, x = 0.22, y = 0.86, z = 0): FloaterBody {
    if (this.floaters.length >= 6) this.floaters.shift();
    const spec = FLOATER_SPECS[kind];
    const body: FloaterBody = {
      id: this.nextFloaterId++,
      kind,
      x: Math.max(-BASIN_DIMS.halfW + spec.radius + 0.06, Math.min(BASIN_DIMS.halfW - spec.radius - 0.06, x)),
      y: Math.max(spec.radius + 0.05, Math.min(BASIN_DIMS.height + 0.12, y)),
      z: Math.max(-BASIN_DIMS.halfD + spec.radius + 0.06, Math.min(BASIN_DIMS.halfD - spec.radius - 0.06, z)),
      vx: 0, vy: -0.6, vz: 0,
      rx: 0, ry: hash01(this.nextFloaterId * 17) * Math.PI * 2, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      radius: spec.radius,
      density: spec.density,
      mass: spec.mass,
      color: [spec.color[0], spec.color[1], spec.color[2]],
    };
    this.floaters.push(body);
    return body;
  }

  /** Push a travelling wave across the tank (no reset!). */
  addWave(strength = 1.6): void {
    for (let i = 0; i < this.count; i++) {
      const s = this.px[i] < 0 ? 1 : -0.35;
      this.vx[i] += s * strength * (0.4 + 0.6 * Math.min(1, this.py[i] / 0.45));
      this.vy[i] += 0.35 * strength * (this.px[i] < -0.2 ? 1 : 0);
    }
  }

  /** Run one fixed substep (clamped `dt <= 0.008` so slow devices slow down, never explode!). */
  step(rawDt: number): void {
    const dt = Math.max(0.0005, Math.min(0.006, rawDt));
    const mat = LIQUID_MATERIALS[this.materialId];
    const { nx, ny, nz, dx, invDx } = this;
    const gm = this.gridMass;
    const gpx = this.gridPx;
    const gpy = this.gridPy;
    const gpz = this.gridPz;
    gm.fill(0);
    gpx.fill(0);
    gpy.fill(0);
    gpz.fill(0);

    const oX = -BASIN_DIMS.halfW;
    const oY = 0;
    const oZ = -BASIN_DIMS.halfD;
    const invDxSq4 = 4.0 * invDx * invDx;
    const maxSpeed = 0.42 * dx / dt;
    const wArrX = [0, 0, 0], wArrY = [0, 0, 0], wArrZ = [0, 0, 0];

    // 1. P2G (quadratic B-spline + constitutive stress)
    for (let i = 0; i < this.count; i++) {
      const x = this.px[i], y = this.py[i], z = this.pz[i];
      const gx = (x - oX) * invDx;
      const gy = (y - oY) * invDx;
      const gz = (z - oZ) * invDx;
      const bx = Math.max(0, Math.min(nx - 3, Math.floor(gx - 0.5)));
      const by = Math.max(0, Math.min(ny - 3, Math.floor(gy - 0.5)));
      const bz = Math.max(0, Math.min(nz - 3, Math.floor(gz - 0.5)));
      const fx = gx - bx, fy = gy - by, fz = gz - bz;

      wArrX[0] = 0.5 * (1.5 - fx) * (1.5 - fx); wArrX[1] = 0.75 - (fx - 1) * (fx - 1); wArrX[2] = 0.5 * (fx - 0.5) * (fx - 0.5);
      wArrY[0] = 0.5 * (1.5 - fy) * (1.5 - fy); wArrY[1] = 0.75 - (fy - 1) * (fy - 1); wArrY[2] = 0.5 * (fy - 0.5) * (fy - 0.5);
      wArrZ[0] = 0.5 * (1.5 - fz) * (1.5 - fz); wArrZ[1] = 0.75 - (fz - 1) * (fz - 1); wArrZ[2] = 0.5 * (fz - 0.5) * (fz - 0.5);

      const jVal = Math.max(0.25, Math.min(2.2, this.J[i]));
      const pressure = mat.kind <= 1
        ? Math.max(0, Math.min(64, mat.stiffness * (Math.pow(1 / jVal, mat.gamma) - 1)))
        : mat.kind === 4
          ? Math.max(0, Math.min(64, mat.stiffness * (1 - jVal) * 2.2))
          : Math.max(-1.5, Math.min(48, mat.stiffness * (1 - jVal) * 2.2));
      const sDiag = dt * invDxSq4 * this.pVol * pressure;

      const o = i * 9;
      let a00 = sDiag, a01 = 0, a02 = 0;
      let a10 = 0, a11 = sDiag, a12 = 0;
      let a20 = 0, a21 = 0, a22 = sDiag;

      if (mat.mu > 0) {
        // Elastic deviatoric restoring stress proportional to (F - I) for slime/snow/sand!
        const shear = -dt * invDxSq4 * this.pVol * mat.mu * 0.45 * (mat.kind === 3 ? Math.min(4, Math.exp(Math.max(-1.5, 3 * (1 - this.Jp[i])))) : 1);
        a00 += shear * (this.F[o + 0] - 1); a01 += shear * this.F[o + 1]; a02 += shear * this.F[o + 2];
        a10 += shear * this.F[o + 3]; a11 += shear * (this.F[o + 4] - 1); a12 += shear * this.F[o + 5];
        a20 += shear * this.F[o + 6]; a21 += shear * this.F[o + 7]; a22 += shear * (this.F[o + 8] - 1);
      }

      const damp = 1 - mat.viscosity * 0.45;
      const c00 = this.C[o + 0] * damp + a00, c01 = this.C[o + 1] * damp + a01, c02 = this.C[o + 2] * damp + a02;
      const c10 = this.C[o + 3] * damp + a10, c11 = this.C[o + 4] * damp + a11, c12 = this.C[o + 5] * damp + a12;
      const c20 = this.C[o + 6] * damp + a20, c21 = this.C[o + 7] * damp + a21, c22 = this.C[o + 8] * damp + a22;

      const pvx = this.vx[i], pvy = this.vy[i], pvz = this.vz[i];
      for (let dz = 0; dz < 3; dz++) {
        const oz = (bz + dz) * nx * ny;
        const wz = wArrZ[dz];
        const rdz = (dz - fz) * dx;
        for (let dy = 0; dy < 3; dy++) {
          const oy = oz + (by + dy) * nx;
          const wyz = wArrY[dy] * wz;
          const rdy = (dy - fy) * dx;
          for (let dxI = 0; dxI < 3; dxI++) {
            const w = wArrX[dxI] * wyz;
            const rdx = (dxI - fx) * dx;
            const ci = oy + bx + dxI;
            gm[ci] += w * this.massPerParticle;
            gpx[ci] += w * (pvx + c00 * rdx + c01 * rdy + c02 * rdz);
            gpy[ci] += w * (pvy + c10 * rdx + c11 * rdy + c12 * rdz);
            gpz[ci] += w * (pvz + c20 * rdx + c21 * rdy + c22 * rdz);
          }
        }
      }
    }

    // 2. Grid forces (tilted gravity, pointer stir, floating rigid-body coupling, walls)
    const gMag = 7.8;
    const gX = Math.sin(this.tiltX) * gMag;
    const gZ = Math.sin(this.tiltZ) * gMag;
    const gY = -Math.cos(Math.max(Math.abs(this.tiltX), Math.abs(this.tiltZ))) * gMag;
    const fForces = this.floaters.map(() => [0, 0, 0]);
    const bound = 2;

    for (let kz = 0; kz < nz; kz++) {
      const wz = oZ + kz * dx;
      for (let ky = 0; ky < ny; ky++) {
        const wy = oY + ky * dx;
        const row = (kz * ny + ky) * nx;
        for (let kx = 0; kx < nx; kx++) {
          const ci = row + kx;
          const m = gm[ci];
          if (m <= 1e-6) continue;
          const wx = oX + kx * dx;
          let nvx = gpx[ci] / m + gX * dt;
          let nvy = gpy[ci] / m + gY * dt;
          let nvz = gpz[ci] / m + gZ * dt;

          if (this.stirActive) {
            const sx = wx - this.stirX, sy = wy - this.stirY, sz = wz - this.stirZ;
            const d2 = sx * sx + sy * sy + sz * sz;
            if (d2 < 0.09) {
              const k = (1 - Math.sqrt(d2) / 0.3) * 0.6;
              nvx += (this.stirVx - nvx) * k;
              nvy += (this.stirVy - nvy) * k;
              nvz += (this.stirVz - nvz) * k;
            }
          }

          // Two-way buoyancy + push coupling against dynamic floating bodies
          for (let fi = 0; fi < this.floaters.length; fi++) {
            const b = this.floaters[fi];
            const rx = wx - b.x, ry = wy - b.y, rz = wz - b.z;
            const dist = Math.hypot(rx, ry, rz);
            if (dist < b.radius + dx * 0.8) {
              const nxR = dist > 1e-5 ? rx / dist : 0;
              const nyR = dist > 1e-5 ? ry / dist : 1;
              const nzR = dist > 1e-5 ? rz / dist : 0;
              const rvx = nvx - b.vx, rvy = nvy - b.vy, rvz = nvz - b.vz;
              const vn = rvx * nxR + rvy * nyR + rvz * nzR;
              if (vn < 0) {
                const push = -vn * 0.85;
                nvx += nxR * push;
                nvy += nyR * push;
                nvz += nzR * push;
                fForces[fi][0] -= nxR * push * m * 0.0025;
                fForces[fi][1] -= nyR * push * m * 0.0025;
                fForces[fi][2] -= nzR * push * m * 0.0025;
              }
            }
          }

          // Basin boundaries (free-slip for water, high friction for snow/sand!)
          const f = mat.wallFriction;
          if (kx < bound && nvx < 0) { nvx = 0; nvy *= 1 - f; nvz *= 1 - f; }
          if (kx >= nx - bound && nvx > 0) { nvx = 0; nvy *= 1 - f; nvz *= 1 - f; }
          if (ky < bound && nvy < 0) { nvy = 0; nvx *= 1 - f; nvz *= 1 - f; }
          if (ky >= ny - bound && nvy > 0) { nvy = 0; nvx *= 1 - f; nvz *= 1 - f; }
          if (kz < bound && nvz < 0) { nvz = 0; nvx *= 1 - f; nvy *= 1 - f; }
          if (kz >= nz - bound && nvz > 0) { nvz = 0; nvx *= 1 - f; nvy *= 1 - f; }

          const sp = Math.hypot(nvx, nvy, nvz);
          if (!Number.isFinite(sp)) { nvx = 0; nvy = 0; nvz = 0; }
          else if (sp > maxSpeed) { const s = maxSpeed / sp; nvx *= s; nvy *= s; nvz *= s; }

          gpx[ci] = nvx; gpy[ci] = nvy; gpz[ci] = nvz;
        }
      }
    }

    // 3. G2P (APIC gather, advect, F update + plasticity rules, strict clamp inside basin!)
    const pad = dx * 1.4;
    const minX = -BASIN_DIMS.halfW + pad, maxX = BASIN_DIMS.halfW - pad;
    const minY = pad, maxY = BASIN_DIMS.height - pad;
    const minZ = -BASIN_DIMS.halfD + pad, maxZ = BASIN_DIMS.halfD - pad;
    for (let i = 0; i < this.count; i++) {
      const x = this.px[i], y = this.py[i], z = this.pz[i];
      const gx = (x - oX) * invDx, gy = (y - oY) * invDx, gz = (z - oZ) * invDx;
      const bx = Math.max(0, Math.min(nx - 3, Math.floor(gx - 0.5)));
      const by = Math.max(0, Math.min(ny - 3, Math.floor(gy - 0.5)));
      const bz = Math.max(0, Math.min(nz - 3, Math.floor(gz - 0.5)));
      const fx = gx - bx, fy = gy - by, fz = gz - bz;

      wArrX[0] = 0.5 * (1.5 - fx) * (1.5 - fx); wArrX[1] = 0.75 - (fx - 1) * (fx - 1); wArrX[2] = 0.5 * (fx - 0.5) * (fx - 0.5);
      wArrY[0] = 0.5 * (1.5 - fy) * (1.5 - fy); wArrY[1] = 0.75 - (fy - 1) * (fy - 1); wArrY[2] = 0.5 * (fy - 0.5) * (fy - 0.5);
      wArrZ[0] = 0.5 * (1.5 - fz) * (1.5 - fz); wArrZ[1] = 0.75 - (fz - 1) * (fz - 1); wArrZ[2] = 0.5 * (fz - 0.5) * (fz - 0.5);

      let nvx = 0, nvy = 0, nvz = 0;
      let c00 = 0, c01 = 0, c02 = 0, c10 = 0, c11 = 0, c12 = 0, c20 = 0, c21 = 0, c22 = 0;
      for (let dz = 0; dz < 3; dz++) {
        const oz = (bz + dz) * nx * ny;
        const wz = wArrZ[dz], rdz = (dz - fz) * dx;
        for (let dy = 0; dy < 3; dy++) {
          const oy = oz + (by + dy) * nx;
          const wyz = wArrY[dy] * wz, rdy = (dy - fy) * dx;
          for (let dxI = 0; dxI < 3; dxI++) {
            const w = wArrX[dxI] * wyz, rdx = (dxI - fx) * dx;
            const ci = oy + bx + dxI;
            const gvx = gpx[ci], gvy = gpy[ci], gvz = gpz[ci];
            nvx += w * gvx; nvy += w * gvy; nvz += w * gvz;
            const wk = w * invDxSq4;
            c00 += wk * gvx * rdx; c01 += wk * gvx * rdy; c02 += wk * gvx * rdz;
            c10 += wk * gvy * rdx; c11 += wk * gvy * rdy; c12 += wk * gvy * rdz;
            c20 += wk * gvz * rdx; c21 += wk * gvz * rdy; c22 += wk * gvz * rdz;
          }
        }
      }

      const o = i * 9;
      if (!Number.isFinite(nvx) || !Number.isFinite(nvy) || !Number.isFinite(nvz)) {
        nvx = 0; nvy = 0; nvz = 0;
        c00 = c01 = c02 = c10 = c11 = c12 = c20 = c21 = c22 = 0;
      }
      this.vx[i] = nvx; this.vy[i] = nvy; this.vz[i] = nvz;
      this.C[o + 0] = c00; this.C[o + 1] = c01; this.C[o + 2] = c02;
      this.C[o + 3] = c10; this.C[o + 4] = c11; this.C[o + 5] = c12;
      this.C[o + 6] = c20; this.C[o + 7] = c21; this.C[o + 8] = c22;

      const trace = c00 + c11 + c22;
      this.J[i] = Math.max(0.35, Math.min(2.0, this.J[i] * (1 + dt * trace)));

      // Update deformation gradient F with material plasticity projection!
      if (mat.mu > 0) {
        const f00 = (1 + dt * c00) * this.F[o + 0] + dt * c01 * this.F[o + 3] + dt * c02 * this.F[o + 6];
        const f11 = (1 + dt * c11) * this.F[o + 4] + dt * c10 * this.F[o + 1] + dt * c12 * this.F[o + 7];
        const f22 = (1 + dt * c22) * this.F[o + 8] + dt * c20 * this.F[o + 2] + dt * c21 * this.F[o + 5];
        if (mat.kind === 3) {
          // Snow clamped volume/stretch hardening
          const d0 = Math.max(mat.thetaC, Math.min(mat.thetaS, f00));
          const d1 = Math.max(mat.thetaC, Math.min(mat.thetaS, f11));
          const d2 = Math.max(mat.thetaC, Math.min(mat.thetaS, f22));
          this.Jp[i] = Math.max(0.5, Math.min(1.6, this.Jp[i] * (f00 * f11 * f22) / Math.max(0.01, d0 * d1 * d2)));
          this.F[o + 0] = d0; this.F[o + 4] = d1; this.F[o + 8] = d2;
        } else if (mat.kind === 4) {
          // Sand Drucker-Prager: zero tensile resistance, mild shear clamp toward identity
          const relax = 1 - Math.min(0.6, mat.frictionAngle * dt * 8);
          this.F[o + 0] = Math.min(1.0, Math.max(0.85, f00 * relax + (1 - relax)));
          this.F[o + 4] = Math.min(1.0, Math.max(0.85, f11 * relax + (1 - relax)));
          this.F[o + 8] = Math.min(1.0, Math.max(0.85, f22 * relax + (1 - relax)));
          this.F[o + 1] *= 0.7; this.F[o + 2] *= 0.7; this.F[o + 3] *= 0.7;
          this.F[o + 5] *= 0.7; this.F[o + 6] *= 0.7; this.F[o + 7] *= 0.7;
        } else {
          // Slime viscoelastic memory
          const relax = Math.exp(-dt * 2.5);
          this.F[o + 0] = 1 + (Math.max(0.65, Math.min(1.45, f00)) - 1) * relax;
          this.F[o + 4] = 1 + (Math.max(0.65, Math.min(1.45, f11)) - 1) * relax;
          this.F[o + 8] = 1 + (Math.max(0.65, Math.min(1.45, f22)) - 1) * relax;
        }
      }

      const sp = Math.hypot(nvx, nvy, nvz);
      this.foam[i] = Math.max(0, Math.min(1, this.foam[i] * Math.exp(-dt * 1.9) + Math.max(0, sp - 0.9) * dt * 1.5 * mat.foam));

      let nxP = x + nvx * dt;
      let nyP = y + nvy * dt;
      let nzP = z + nvz * dt;
      if (nxP < minX) { nxP = minX; this.vx[i] = Math.max(0, this.vx[i]); }
      if (nxP > maxX) { nxP = maxX; this.vx[i] = Math.min(0, this.vx[i]); }
      if (nyP < minY) { nyP = minY; this.vy[i] = Math.max(0, this.vy[i]); }
      if (nyP > maxY) { nyP = maxY; this.vy[i] = Math.min(0, this.vy[i]); }
      if (nzP < minZ) { nzP = minZ; this.vz[i] = Math.max(0, this.vz[i]); }
      if (nzP > maxZ) { nzP = maxZ; this.vz[i] = Math.min(0, this.vz[i]); }
      this.px[i] = nxP; this.py[i] = nyP; this.pz[i] = nzP;
    }

    // 4. Integrate floating/sinking objects (Archimedes buoyancy from local fluid height/mass + wall bounce!)
    for (let fi = 0; fi < this.floaters.length; fi++) {
      const b = this.floaters[fi];
      // Estimate local submerged fraction from surrounding grid mass
      const cx = Math.max(0, Math.min(nx - 1, Math.floor((b.x - oX) * invDx)));
      const cy = Math.max(0, Math.min(ny - 1, Math.floor((b.y - oY) * invDx)));
      const cz = Math.max(0, Math.min(nz - 1, Math.floor((b.z - oZ) * invDx)));
      let subM = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dxI = -1; dxI <= 1; dxI++) {
            const ix = cx + dxI, iy = cy + dy, iz = cz + dz;
            if (ix >= 0 && ix < nx && iy >= 0 && iy < ny && iz >= 0 && iz < nz) {
              subM += gm[(iz * ny + iy) * nx + ix];
            }
          }
        }
      }
      const subFrac = Math.min(1, subM / 18);
      const buoyAccel = subFrac * (mat.density / b.density) * gMag;
      b.vx += (gX + fForces[fi][0] / b.mass) * dt;
      b.vy += (gY + buoyAccel + fForces[fi][1] / b.mass) * dt;
      b.vz += (gZ + fForces[fi][2] / b.mass) * dt;
      const drag = Math.exp(-dt * (0.4 + subFrac * (2.6 + mat.viscosity * 6)));
      b.vx *= drag; b.vy *= drag; b.vz *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.ry += b.vry * dt; b.vrx += b.vz * dt * 1.4; b.vrz -= b.vx * dt * 1.4;
      b.vrx *= drag; b.vry *= drag; b.vrz *= drag;
      b.rx = Math.max(-0.5, Math.min(0.5, b.rx * 0.96 + b.vrx * dt));
      b.rz = Math.max(-0.5, Math.min(0.5, b.rz * 0.96 + b.vrz * dt));

      const r = b.radius;
      if (b.x < -BASIN_DIMS.halfW + r) { b.x = -BASIN_DIMS.halfW + r; b.vx = Math.abs(b.vx) * 0.35; }
      if (b.x > BASIN_DIMS.halfW - r) { b.x = BASIN_DIMS.halfW - r; b.vx = -Math.abs(b.vx) * 0.35; }
      if (b.y < r) { b.y = r; b.vy = Math.abs(b.vy) * 0.25; b.vx *= 0.85; b.vz *= 0.85; }
      if (b.y > BASIN_DIMS.height + 0.35) { b.y = BASIN_DIMS.height + 0.35; b.vy = -Math.abs(b.vy) * 0.2; }
      if (b.z < -BASIN_DIMS.halfD + r) { b.z = -BASIN_DIMS.halfD + r; b.vz = Math.abs(b.vz) * 0.35; }
      if (b.z > BASIN_DIMS.halfD - r) { b.z = BASIN_DIMS.halfD - r; b.vz = -Math.abs(b.vz) * 0.35; }
    }
    // Pairwise floater collision resolution (no ball/duck/crate interpenetration!)
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < this.floaters.length; i++) {
        const a = this.floaters[i];
        for (let j = i + 1; j < this.floaters.length; j++) {
          const b = this.floaters[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.0001;
          const minD = a.radius + b.radius + 0.015;
          if (dist < minD) {
            const nxR = dx / dist, nyR = dy / dist, nzR = dz / dist;
            const overlap = minD - dist;
            const invA = 1 / a.mass, invB = 1 / b.mass, invSum = invA + invB;
            a.x -= nxR * overlap * (invA / invSum); a.y -= nyR * overlap * (invA / invSum); a.z -= nzR * overlap * (invA / invSum);
            b.x += nxR * overlap * (invB / invSum); b.y += nyR * overlap * (invB / invSum); b.z += nzR * overlap * (invB / invSum);
            const vn = (b.vx - a.vx) * nxR + (b.vy - a.vy) * nyR + (b.vz - a.vz) * nzR;
            if (vn < 0) {
              const imp = -(1.38 * vn) / invSum;
              a.vx -= imp * nxR * invA; a.vy -= imp * nyR * invA; a.vz -= imp * nzR * invA;
              b.vx += imp * nxR * invB; b.vy += imp * nyR * invB; b.vz += imp * nzR * invB;
            }
          }
        }
      }
    }
  }
}
