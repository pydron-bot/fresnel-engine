/**
 * Interactive Physics Simulations (`src/physics/simulations.ts`) for Fresnel Engine (`v3.6.0`):
 *  - `FluidSmokeSim`: 3D Eulerian incompressible smoke solver (buoyancy, vorticity, semi-Lagrangian advection
 *    & Jacobi divergence-free pressure projection) for campfire smoke, chimneys & explosions.
 *  - `ClothSimulation`: Interactive Verlet cloth mesh (structural + shear constraints, wind gusts, pins &
 *    sphere collisions) for flags, banners & capes.
 *  - `DeformableMudField`: Persistent stamped world-space height & normal `DataTexture` for wheel ruts & footprints.
 */
import * as THREE from 'three';

/** 3D Eulerian Incompressible Fluid Smoke Solver (`nx × ny × nz`). */
export class FluidSmokeSim {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly density: Float32Array;
  private densityTmp: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  private readonly vxTmp: Float32Array;
  private readonly vyTmp: Float32Array;
  private readonly vzTmp: Float32Array;
  private readonly div: Float32Array;
  private readonly pressure: Float32Array;
  private readonly pressureTmp: Float32Array;

  buoyancy = 2.4;
  dissipation = 0.985;
  windX = 0.35;
  windZ = 0.1;

  constructor(opts: { nx?: number; ny?: number; nz?: number } = {}) {
    this.nx = Math.max(6, opts.nx ?? 12);
    this.ny = Math.max(8, opts.ny ?? 18);
    this.nz = Math.max(6, opts.nz ?? 12);
    const n = this.nx * this.ny * this.nz;
    this.density = new Float32Array(n);
    this.densityTmp = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.vxTmp = new Float32Array(n);
    this.vyTmp = new Float32Array(n);
    this.vzTmp = new Float32Array(n);
    this.div = new Float32Array(n);
    this.pressure = new Float32Array(n);
    this.pressureTmp = new Float32Array(n);
  }

  idx(x: number, y: number, z: number): number {
    const cx = THREE.MathUtils.clamp(x, 0, this.nx - 1);
    const cy = THREE.MathUtils.clamp(y, 0, this.ny - 1);
    const cz = THREE.MathUtils.clamp(z, 0, this.nz - 1);
    return (cz * this.ny + cy) * this.nx + cx;
  }

  /** Inject smoke & upward velocity at grid coordinates `(gx, gy, gz)` with soft 1-cell splat. */
  inject(gx: number, gy: number, gz: number, amount = 1.0, upVel = 3.2): void {
    const cx = Math.round(gx);
    const cy = Math.round(gy);
    const cz = Math.round(gz);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 2) continue;
          const w = d2 === 0 ? 1.0 : d2 === 1 ? 0.5 : 0.25;
          const i = this.idx(cx + dx, cy + dy, cz + dz);
          this.density[i] = Math.min(2.5, this.density[i] + amount * w);
          this.vy[i] += upVel * w;
        }
      }
    }
  }

  private sampleTrilinear(field: Float32Array, x: number, y: number, z: number): number {
    const fx = THREE.MathUtils.clamp(x, 0, this.nx - 1.001);
    const fy = THREE.MathUtils.clamp(y, 0, this.ny - 1.001);
    const fz = THREE.MathUtils.clamp(z, 0, this.nz - 1.001);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;
    const c000 = field[this.idx(x0, y0, z0)];
    const c100 = field[this.idx(x0 + 1, y0, z0)];
    const c010 = field[this.idx(x0, y0 + 1, z0)];
    const c110 = field[this.idx(x0 + 1, y0 + 1, z0)];
    const c001 = field[this.idx(x0, y0, z0 + 1)];
    const c101 = field[this.idx(x0 + 1, y0, z0 + 1)];
    const c011 = field[this.idx(x0, y0 + 1, z0 + 1)];
    const c111 = field[this.idx(x0 + 1, y0 + 1, z0 + 1)];
    const c00 = c000 * (1 - tx) + c100 * tx;
    const c10 = c010 * (1 - tx) + c110 * tx;
    const c01 = c001 * (1 - tx) + c101 * tx;
    const c11 = c011 * (1 - tx) + c111 * tx;
    return (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
  }

  /** Advance fluid solver by `dt` seconds (buoyancy + velocity advection + Jacobi projection + density advection). */
  step(dt: number, jacobiIterations = 6): void {
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    const { nx, ny, nz } = this;

    // 1. Buoyancy & crosswind forces
    for (let i = 0; i < this.density.length; i++) {
      const d = this.density[i];
      this.vy[i] += d * this.buoyancy * stepDt;
      this.vx[i] += (this.windX - this.vx[i] * 0.25) * stepDt;
      this.vz[i] += (this.windZ - this.vz[i] * 0.25) * stepDt;
    }

    // 2. Semi-Lagrangian velocity self-advection
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = this.idx(x, y, z);
          const bx = x - this.vx[i] * stepDt;
          const by = y - this.vy[i] * stepDt;
          const bz = z - this.vz[i] * stepDt;
          this.vxTmp[i] = this.sampleTrilinear(this.vx, bx, by, bz);
          this.vyTmp[i] = this.sampleTrilinear(this.vy, bx, by, bz);
          this.vzTmp[i] = this.sampleTrilinear(this.vz, bx, by, bz);
        }
      }
    }
    this.vx.set(this.vxTmp);
    this.vy.set(this.vyTmp);
    this.vz.set(this.vzTmp);

    // 3. Compute velocity divergence & Jacobi pressure projection
    for (let z = 1; z < nz - 1; z++) {
      for (let y = 1; y < ny - 1; y++) {
        for (let x = 1; x < nx - 1; x++) {
          const i = this.idx(x, y, z);
          this.div[i] =
            -0.5 *
            (this.vx[this.idx(x + 1, y, z)] -
              this.vx[this.idx(x - 1, y, z)] +
              this.vy[this.idx(x, y + 1, z)] -
              this.vy[this.idx(x, y - 1, z)] +
              this.vz[this.idx(x, y, z + 1)] -
              this.vz[this.idx(x, y, z - 1)]);
          this.pressure[i] = 0;
        }
      }
    }

    for (let it = 0; it < jacobiIterations; it++) {
      for (let z = 1; z < nz - 1; z++) {
        for (let y = 1; y < ny - 1; y++) {
          for (let x = 1; x < nx - 1; x++) {
            const i = this.idx(x, y, z);
            this.pressureTmp[i] =
              (this.div[i] +
                this.pressure[this.idx(x - 1, y, z)] +
                this.pressure[this.idx(x + 1, y, z)] +
                this.pressure[this.idx(x, y - 1, z)] +
                this.pressure[this.idx(x, y + 1, z)] +
                this.pressure[this.idx(x, y, z - 1)] +
                this.pressure[this.idx(x, y, z + 1)]) /
              6;
          }
        }
      }
      this.pressure.set(this.pressureTmp);
    }

    for (let z = 1; z < nz - 1; z++) {
      for (let y = 1; y < ny - 1; y++) {
        for (let x = 1; x < nx - 1; x++) {
          const i = this.idx(x, y, z);
          this.vx[i] -= 0.5 * (this.pressure[this.idx(x + 1, y, z)] - this.pressure[this.idx(x - 1, y, z)]);
          this.vy[i] -= 0.5 * (this.pressure[this.idx(x, y + 1, z)] - this.pressure[this.idx(x, y - 1, z)]);
          this.vz[i] -= 0.5 * (this.pressure[this.idx(x, y, z + 1)] - this.pressure[this.idx(x, y, z - 1)]);
        }
      }
    }

    // 4. Semi-Lagrangian density advection (`dissipation` is the per-1/60 s factor → dt-correct power)
    const keep = Math.pow(this.dissipation, stepDt * 60);
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = this.idx(x, y, z);
          const bx = x - this.vx[i] * stepDt;
          const by = y - this.vy[i] * stepDt;
          const bz = z - this.vz[i] * stepDt;
          this.densityTmp[i] = this.sampleTrilinear(this.density, bx, by, bz) * keep;
        }
      }
    }
    this.density.set(this.densityTmp);
  }

  /** Total smoke mass currently inside the grid (useful for diagnostics & tests). */
  totalMass(): number {
    let sum = 0;
    for (let i = 0; i < this.density.length; i++) sum += this.density[i];
    return sum;
  }
}

interface ClothConstraint {
  a: number;
  b: number;
  rest: number;
}

/** Interactive Verlet Cloth Simulation (`ClothSimulation`) for banners, flags & capes. */
/** `ClothSimulation.step`'s wind when none is given (read only; shared so a step allocates nothing). */
const CLOTH_DEFAULT_WIND: Readonly<THREE.Vector3> = new THREE.Vector3(4.5, 0.2, 1.4);

export class ClothSimulation {
  readonly cols: number;
  readonly rows: number;
  readonly mesh: THREE.Mesh;
  readonly pos: Float32Array;
  private readonly prev: Float32Array;
  private readonly pinned: Uint8Array;
  private readonly constraints: ClothConstraint[] = [];
  gravity = -9.8;
  /** Velocity retention per 1/60 s (applied as `damping^(dt·60)` so it is frame-rate independent). */
  damping = 0.985;
  private lastH = 0;

  constructor(opts: {
    width?: number;
    height?: number;
    cols?: number;
    rows?: number;
    material?: THREE.Material;
    pinTopEdge?: boolean;
    pinLeftEdge?: boolean;
  } = {}) {
    this.cols = Math.max(3, opts.cols ?? 12);
    this.rows = Math.max(3, opts.rows ?? 8);
    const width = opts.width ?? 2.4;
    const height = opts.height ?? 1.5;

    const geo = new THREE.PlaneGeometry(width, height, this.cols - 1, this.rows - 1);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    this.pos = new Float32Array(posAttr.array as Float32Array);
    this.prev = new Float32Array(this.pos);
    this.pinned = new Uint8Array(count);

    const pinTop = opts.pinTopEdge ?? false;
    const pinLeft = opts.pinLeftEdge ?? !pinTop;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        if ((pinTop && r === 0) || (pinLeft && c === 0)) this.pinned[i] = 1;
      }
    }

    const addConstraint = (a: number, b: number) => {
      const dx = this.pos[b * 3] - this.pos[a * 3];
      const dy = this.pos[b * 3 + 1] - this.pos[a * 3 + 1];
      const dz = this.pos[b * 3 + 2] - this.pos[a * 3 + 2];
      this.constraints.push({ a, b, rest: Math.hypot(dx, dy, dz) });
    };

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        if (c + 1 < this.cols) addConstraint(i, i + 1);
        if (r + 1 < this.rows) addConstraint(i, i + this.cols);
        if (c + 1 < this.cols && r + 1 < this.rows) {
          addConstraint(i, i + this.cols + 1);
          addConstraint(i + 1, i + this.cols);
        }
      }
    }

    const mat =
      opts.material ??
      new THREE.MeshStandardMaterial({
        color: 0xd94b38,
        roughness: 0.82,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  pinVertex(col: number, row: number, pinned = true): void {
    const i = THREE.MathUtils.clamp(row, 0, this.rows - 1) * this.cols + THREE.MathUtils.clamp(col, 0, this.cols - 1);
    this.pinned[i] = pinned ? 1 : 0;
  }

  /** Step Verlet physics with optional wind vector and optional sphere collider in cloth-local space. */
  step(
    dt: number,
    wind: THREE.Vector3 = CLOTH_DEFAULT_WIND,
    time = 0,
    sphereCollider?: { center: THREE.Vector3; radius: number },
    iterations = 4,
  ): void {
    const h = Math.min(0.033, Math.max(0.001, dt));
    const h2 = h * h;
    const count = this.pinned.length;
    // Time-corrected Verlet: (x - prev) is a displacement over the PREVIOUS step, rescale it to this step,
    // and apply damping per elapsed time instead of per call.
    const ratio = this.lastH > 0 ? h / this.lastH : 1;
    this.lastH = h;
    const damp = Math.pow(this.damping, h * 60) * ratio;

    for (let i = 0; i < count; i++) {
      if (this.pinned[i]) continue;
      const o = i * 3;
      const x = this.pos[o], y = this.pos[o + 1], z = this.pos[o + 2];
      const vx = (x - this.prev[o]) * damp;
      const vy = (y - this.prev[o + 1]) * damp;
      const vz = (z - this.prev[o + 2]) * damp;
      this.prev[o] = x;
      this.prev[o + 1] = y;
      this.prev[o + 2] = z;

      const gust = 0.72 + 0.45 * Math.sin(time * 3.1 + x * 1.9 + y * 1.3);
      this.pos[o] = x + vx + wind.x * gust * h2;
      this.pos[o + 1] = y + vy + (this.gravity + wind.y * gust) * h2;
      this.pos[o + 2] = z + vz + (wind.z * gust + Math.cos(time * 4.2 + x * 2.4) * 1.8) * h2;
    }

    for (let it = 0; it < iterations; it++) {
      for (let k = 0; k < this.constraints.length; k++) {
        const { a, b, rest } = this.constraints[k];
        const oa = a * 3, ob = b * 3;
        const dx = this.pos[ob] - this.pos[oa];
        const dy = this.pos[ob + 1] - this.pos[oa + 1];
        const dz = this.pos[ob + 2] - this.pos[oa + 2];
        const dist = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = (dist - rest) / dist;
        const pinA = this.pinned[a];
        const pinB = this.pinned[b];
        if (pinA && pinB) continue;
        const wa = pinA ? 0 : pinB ? 1 : 0.5;
        const wb = pinB ? 0 : pinA ? 1 : 0.5;
        this.pos[oa] += dx * diff * wa;
        this.pos[oa + 1] += dy * diff * wa;
        this.pos[oa + 2] += dz * diff * wa;
        this.pos[ob] -= dx * diff * wb;
        this.pos[ob + 1] -= dy * diff * wb;
        this.pos[ob + 2] -= dz * diff * wb;
      }

      if (sphereCollider) {
        const { center, radius } = sphereCollider;
        for (let i = 0; i < count; i++) {
          if (this.pinned[i]) continue;
          const o = i * 3;
          const dx = this.pos[o] - center.x;
          const dy = this.pos[o + 1] - center.y;
          const dz = this.pos[o + 2] - center.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < radius && d > 1e-5) {
            const s = radius / d;
            this.pos[o] = center.x + dx * s;
            this.pos[o + 1] = center.y + dy * s;
            this.pos[o + 2] = center.z + dz * s;
          }
        }
      }
    }

    const attr = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    (attr.array as Float32Array).set(this.pos);
    attr.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Persistent World-Space Deformable Mud / Snow Track Field (`DeformableMudField`). */
export class DeformableMudField {
  readonly resolution: number;
  readonly worldSize: number;
  readonly originX: number;
  readonly originZ: number;
  readonly depthField: Float32Array;
  private readonly texData: Uint8Array;
  readonly texture: THREE.DataTexture;

  constructor(opts: { resolution?: number; worldSize?: number; originX?: number; originZ?: number } = {}) {
    this.resolution = Math.max(32, opts.resolution ?? 128);
    this.worldSize = opts.worldSize ?? 64;
    this.originX = opts.originX ?? 0;
    this.originZ = opts.originZ ?? 0;
    this.depthField = new Float32Array(this.resolution * this.resolution);
    this.texData = new Uint8Array(this.resolution * this.resolution * 4);
    for (let i = 0; i < this.resolution * this.resolution; i++) {
      this.texData[i * 4] = 128; // nx
      this.texData[i * 4 + 1] = 128; // nz
      this.texData[i * 4 + 2] = 0; // rut depth
      this.texData[i * 4 + 3] = 255;
    }
    this.texture = new THREE.DataTexture(this.texData, this.resolution, this.resolution, THREE.RGBAFormat);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Stamp a footprint or tire rut with subtle pushed-up rim at world `(wx, wz)`. */
  stamp(wx: number, wz: number, radius = 0.45, depth = 0.65): void {
    const u = (wx - this.originX) / this.worldSize + 0.5;
    const v = (wz - this.originZ) / this.worldSize + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;
    const cx = u * (this.resolution - 1);
    const cz = v * (this.resolution - 1);
    const r = Math.max(1.2, (radius / this.worldSize) * this.resolution);
    const x0 = Math.max(1, Math.floor(cx - r * 1.35));
    const x1 = Math.min(this.resolution - 2, Math.ceil(cx + r * 1.35));
    const z0 = Math.max(1, Math.floor(cz - r * 1.35));
    const z1 = Math.min(this.resolution - 2, Math.ceil(cz + r * 1.35));

    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, z - cz) / r;
        const i = z * this.resolution + x;
        if (d < 1.0) {
          const indent = (1 - d * d) * depth;
          this.depthField[i] = Math.min(1.0, Math.max(this.depthField[i], indent));
        } else if (d < 1.35) {
          // Slight displaced mud rim around rut
          const rim = -0.18 * depth * (1 - (d - 1.0) / 0.35);
          this.depthField[i] = Math.min(1.0, Math.max(-0.25, this.depthField[i] + rim * 0.25));
        }
      }
    }

    // Recompute local gradients & pack into RGBA texture
    for (let z = Math.max(1, z0 - 1); z <= Math.min(this.resolution - 2, z1 + 1); z++) {
      for (let x = Math.max(1, x0 - 1); x <= Math.min(this.resolution - 2, x1 + 1); x++) {
        const i = z * this.resolution + x;
        const gx = this.depthField[i + 1] - this.depthField[i - 1];
        const gz = this.depthField[i + this.resolution] - this.depthField[i - this.resolution];
        this.texData[i * 4] = THREE.MathUtils.clamp(Math.round(128 + gx * 120), 0, 255);
        this.texData[i * 4 + 1] = THREE.MathUtils.clamp(Math.round(128 + gz * 120), 0, 255);
        this.texData[i * 4 + 2] = THREE.MathUtils.clamp(Math.round(Math.max(0, this.depthField[i]) * 255), 0, 255);
        this.texData[i * 4 + 3] = 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  sampleDepth(wx: number, wz: number): number {
    const u = (wx - this.originX) / this.worldSize + 0.5;
    const v = (wz - this.originZ) / this.worldSize + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const ix = THREE.MathUtils.clamp(Math.round(u * (this.resolution - 1)), 0, this.resolution - 1);
    const iz = THREE.MathUtils.clamp(Math.round(v * (this.resolution - 1)), 0, this.resolution - 1);
    return this.depthField[iz * this.resolution + ix];
  }

  dispose(): void {
    this.texture.dispose();
  }
}
