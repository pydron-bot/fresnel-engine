/**
 * Position-based deforming burning sheet (`BurnSheet`) with drying buckle, limp scorch,
 * char curling along the burnt-edge gradient, tearing, ghost-edge smoothing, and detached
 * falling burning pieces.
 *
 * Scale-free in metres (`widthM`, `heightM`). Uses a compact mesh grid (`~30×40` on phone,
 * `~44×56` on desktop High) so every frame runs comfortably inside 1–2 ms on a worker core
 * (or main thread fallback).
 */
import type { BurnField } from './burnField';
import { makeBurnNoise } from './burnNoise';
import type { BurnPreset } from './presets';

export interface DetachedBurnPiece {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  age: number;
  life: number;
  glow: number;
}

export class BurnSheet {
  readonly gx: number;
  readonly gy: number;
  readonly n: number;
  readonly dx: number;
  readonly dy: number;
  readonly refDim: number;

  /** Interleaved `Float32Array` of vertex positions (`n * 3`), in local metres. */
  readonly pos: Float32Array;
  private readonly old: Float32Array;
  private readonly rest: Float32Array;
  readonly normal: Float32Array;
  private readonly soft: Float32Array;
  private readonly char: Float32Array;
  private readonly heat: Float32Array;
  private readonly curl: Float32Array;
  private readonly solid: Float32Array;
  private readonly awayX: Float32Array;
  private readonly awayY: Float32Array;
  private readonly temper: Float32Array;
  private readonly ripple: Float32Array;
  private readonly dry: Float32Array;
  private readonly warmth: Float32Array;
  private readonly uvX: Float32Array;
  private readonly uvY: Float32Array;

  /** Falling detached ember/char scraps torn loose from the main sheet. */
  readonly pieces: DetachedBurnPiece[] = [];
  private readonly spawnedPiece: Uint8Array;
  private time = 0;
  motion = 0;

  constructor(
    public readonly widthM: number,
    public readonly heightM: number,
    public preset: BurnPreset,
    meshMaxSide = 44,
    seed = 11,
  ) {
    this.refDim = Math.min(widthM, heightM);
    const maxDim = Math.max(widthM, heightM);
    this.gx = Math.max(12, Math.round((widthM / maxDim) * meshMaxSide));
    this.gy = Math.max(12, Math.round((heightM / maxDim) * meshMaxSide));
    this.n = this.gx * this.gy;
    this.dx = widthM / (this.gx - 1);
    this.dy = heightM / (this.gy - 1);

    this.pos = new Float32Array(this.n * 3);
    this.old = new Float32Array(this.n * 3);
    this.rest = new Float32Array(this.n * 3);
    this.normal = new Float32Array(this.n * 3);
    this.soft = new Float32Array(this.n);
    this.char = new Float32Array(this.n);
    this.heat = new Float32Array(this.n);
    this.curl = new Float32Array(this.n);
    this.solid = new Float32Array(this.n);
    this.awayX = new Float32Array(this.n);
    this.awayY = new Float32Array(this.n);
    this.temper = new Float32Array(this.n);
    this.ripple = new Float32Array(this.n);
    this.dry = new Float32Array(this.n);
    this.warmth = new Float32Array(this.n);
    this.uvX = new Float32Array(this.n);
    this.uvY = new Float32Array(this.n);
    this.spawnedPiece = new Uint8Array(this.n);

    this.reset(preset, seed);
  }

  reset(preset: BurnPreset = this.preset, seed = 11): void {
    this.preset = preset;
    this.time = 0;
    this.motion = 0;
    this.pieces.length = 0;
    this.spawnedPiece.fill(0);
    this.soft.fill(preset.baseSoft);
    this.char.fill(0);
    this.heat.fill(0);
    this.curl.fill(0);
    this.solid.fill(1);
    this.awayX.fill(0);
    this.awayY.fill(0);
    this.dry.fill(0);
    this.warmth.fill(0);

    const noise = makeBurnNoise(seed);
    const { gx, gy, widthM, heightM, refDim } = this;
    for (let j = 0; j < gy; j++) {
      const v = j / (gy - 1);
      const y = (v - 0.5) * heightM;
      for (let i = 0; i < gx; i++) {
        const u = i / (gx - 1);
        const x = (u - 0.5) * widthM;
        const k = j * gx + i;
        this.uvX[k] = u;
        this.uvY[k] = v;
        // Subtle natural bow scaled to physical sheet size (`refDim`).
        const bow =
          refDim *
          (0.012 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) +
            0.008 * (u - 0.5) * (u - 0.5) * 4 +
            0.005 * Math.sin(u * 6.5 + v * 3.1) * (preset.baseSoft > 0.2 ? 2.4 : 0.7));
        const p = k * 3;
        this.pos[p] = this.old[p] = this.rest[p] = x;
        this.pos[p + 1] = this.old[p + 1] = this.rest[p + 1] = y;
        this.pos[p + 2] = this.old[p + 2] = this.rest[p + 2] = bow;
        this.normal[p] = 0;
        this.normal[p + 1] = 0;
        this.normal[p + 2] = 1;
        this.ripple[k] =
          (noise(u * 3.2 + 12, v * 3.2 + 28) - 0.5) * 1.4 +
          (noise(u * 7.5 + 41, v * 7.5) - 0.5) * 0.45;
        this.temper[k] = 0.65 + 0.7 * noise(u * 4.5 + 9, v * 4.5);
      }
    }
  }

  /** Step deformation, curling, wind sway, and detached falling burning scraps. */
  step(dt: number, field: BurnField, wind = 0.25): void {
    this.time += dt;
    const { gx, gy, n, pos, old, rest, normal, soft, char, heat, solid, curl, awayX, awayY, dry, warmth, ripple, temper, refDim, preset } = this;
    const h2 = dt * dt;
    const keep = Math.pow(0.04, dt);
    const t = this.time;

    // 1. Sample burn state onto sheet vertices.
    for (let k = 0; k < n; k++) {
      const c = field.indexUv(this.uvX[k], this.uvY[k]);
      const f = field.F[c];
      const cc = field.C[c];
      const s = Math.max(0, Math.min(1, (field.S[c] - 0.35) / 0.55));
      const limp = s * s * (3 - 2 * s);
      char[k] = 1 - f;
      heat[k] = field.T[c];
      const prevSolid = solid[k];
      solid[k] = cc;
      soft[k] = Math.max(preset.baseSoft * (1 - 0.25 * (this.uvY[k])), limp, soft[k]);

      // Spawn a small spinning burning scrap when a vertex gives way completely.
      if (prevSolid >= 0.15 && cc < 0.08 && !this.spawnedPiece[k] && this.pieces.length < 28) {
        this.spawnedPiece[k] = 1;
        const p = k * 3;
        this.pieces.push({
          x: pos[p],
          y: pos[p + 1],
          z: pos[p + 2],
          vx: (Math.random() - 0.5) * refDim * 0.65 + wind * refDim * 0.3,
          vy: -refDim * (0.25 + Math.random() * 0.4),
          vz: (Math.random() - 0.5) * refDim * 0.45,
          rx: Math.random() * Math.PI,
          ry: Math.random() * Math.PI,
          rz: Math.random() * Math.PI,
          vrx: (Math.random() - 0.5) * 8,
          vry: (Math.random() - 0.5) * 8,
          vrz: (Math.random() - 0.5) * 8,
          scale: refDim * (0.045 + Math.random() * 0.055),
          age: 0,
          life: 1.4 + Math.random() * 1.4,
          glow: 0.75 + Math.random() * 0.5,
        });
      }

      if (char[k] > 0.25 && cc > 0.04) {
        const ci = c % field.w;
        const cj = Math.floor(c / field.w);
        const [gxD, gyD] = field.slope(ci, cj, 3);
        const mag = Math.hypot(gxD, gyD);
        if (mag > 0.01) {
          awayX[k] += (gxD / mag - awayX[k]) * 0.16;
          awayY[k] += (gyD / mag - awayY[k]) * 0.16;
        }
        const dNorm = Math.max(0, Math.min(1, field.D[c] / 0.08));
        const want = preset.curl * temper[k] * dNorm * dNorm * (3 - 2 * dNorm);
        curl[k] += (want - curl[k]) * 0.16;
      } else {
        curl[k] *= 0.85;
      }
      warmth[k] = cc < 0.1 ? 1 : Math.max(char[k], soft[k] > 0.55 ? soft[k] : 0);
    }

    // 2. Drying buckle propagates slightly ahead of the scorched edge.
    const follow = 1 - Math.exp(-dt * 1.1);
    for (let j = 1; j < gy - 1; j++) {
      for (let i = 1; i < gx - 1; i++) {
        const k = j * gx + i;
        const nbr = Math.max(warmth[k], warmth[k - 1] * 0.72, warmth[k + 1] * 0.72, warmth[k - gx] * 0.72, warmth[k + gx] * 0.72);
        warmth[k] = nbr;
        if (nbr > dry[k]) {
          const prev = dry[k];
          dry[k] = prev + (nbr - prev) * follow;
          const move = (dry[k] - prev) * preset.buckleShare * refDim * ripple[k];
          rest[k * 3 + 2] += move;
          old[k * 3 + 2] += move;
        }
      }
    }

    // 3. Recompute approximate surface normals & integrate cloth/limp/curled vertices.
    for (let j = 0; j < gy; j++) {
      for (let i = 0; i < gx; i++) {
        const k = j * gx + i;
        const l = (i > 0 ? k - 1 : k) * 3;
        const r = (i < gx - 1 ? k + 1 : k) * 3;
        const d = (j > 0 ? k - gx : k) * 3;
        const u = (j < gy - 1 ? k + gx : k) * 3;
        const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
        const bx = pos[u] - pos[d], by = pos[u + 1] - pos[d + 1], bz = pos[u + 2] - pos[d + 2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
        normal[k * 3] = nx * inv;
        normal[k * 3 + 1] = ny * inv;
        normal[k * 3 + 2] = nz * inv;
      }
    }

    const gravY = -0.85 * refDim; // subtle limp droop proportional to sheet size
    let maxMove = 0;
    for (let j = 0; j < gy; j++) {
      const pinnedTop = j === gy - 1;
      for (let i = 0; i < gx; i++) {
        const k = j * gx + i;
        const p = k * 3;
        if (pinnedTop) {
          pos[p] = rest[p];
          pos[p + 1] = rest[p + 1];
          pos[p + 2] = rest[p + 2];
          continue;
        }
        const s = soft[k];
        if (s < 0.02 && curl[k] < 0.01) {
          pos[p] = rest[p];
          pos[p + 1] = rest[p + 1];
          pos[p + 2] = rest[p + 2];
          continue;
        }
        const vx = (pos[p] - old[p]) * keep;
        const vy = (pos[p + 1] - old[p + 1]) * keep;
        const vz = (pos[p + 2] - old[p + 2]) * keep;
        old[p] = pos[p];
        old[p + 1] = pos[p + 1];
        old[p + 2] = pos[p + 2];

        // Gentle draught flutter + outward curl along burning rim.
        const flutter = (wind * 0.45 + heat[k] * 0.35) * refDim * (Math.sin(t * 5.2 + this.uvX[k] * 7 + this.uvY[k] * 5) * 0.55 + Math.cos(t * 8.1 + this.uvY[k] * 11) * 0.45);
        const curlPush = curl[k] * refDim * 0.014;
        const targetZ = rest[p + 2] + curlPush;
        const hold = (1 - s * 0.65) * 0.42;

        pos[p] += vx + (rest[p] - pos[p]) * hold * 0.45;
        pos[p + 1] += vy + gravY * s * 0.45 * h2 + (rest[p + 1] - pos[p + 1]) * hold;
        pos[p + 2] += vz + (targetZ - pos[p + 2]) * (0.28 + hold * 0.3) + flutter * 0.25 * h2;

        // Clamp max excursion to avoid blowing out on huge `dt`.
        const dxR = pos[p + 2] - rest[p + 2];
        const maxCurl = refDim * 0.16;
        if (dxR > maxCurl) pos[p + 2] = rest[p + 2] + maxCurl;
        else if (dxR < -maxCurl) pos[p + 2] = rest[p + 2] - maxCurl;

        maxMove = Math.max(maxMove, Math.abs(pos[p] - old[p]), Math.abs(pos[p + 1] - old[p + 1]), Math.abs(pos[p + 2] - old[p + 2]));
      }
    }

    // 4. Lightweight 2-iteration structural distance constraint pass (keeps sheet connected cleanly).
    const stiffness = 0.38;
    for (let it = 0; it < 2; it++) {
      for (let j = 0; j < gy - 1; j++) {
        for (let i = 0; i < gx - 1; i++) {
          const k = j * gx + i;
          if (solid[k] < 0.08) continue;
          const shrink = 1 - 0.08 * char[k];
          // Horizontal link
          if (solid[k + 1] >= 0.08) {
            const p = k * 3, q = (k + 1) * 3;
            const ddx = pos[q] - pos[p], ddy = pos[q + 1] - pos[p + 1], ddz = pos[q + 2] - pos[p + 2];
            const dist = Math.hypot(ddx, ddy, ddz) || 1e-6;
            const diff = ((dist - this.dx * shrink) / dist) * stiffness;
            if (j < gy - 1) {
              pos[p] += ddx * diff * 0.5; pos[p + 1] += ddy * diff * 0.5; pos[p + 2] += ddz * diff * 0.5;
              pos[q] -= ddx * diff * 0.5; pos[q + 1] -= ddy * diff * 0.5; pos[q + 2] -= ddz * diff * 0.5;
            }
          }
          // Vertical link
          if (solid[k + gx] >= 0.08) {
            const p = k * 3, q = (k + gx) * 3;
            const ddx = pos[q] - pos[p], ddy = pos[q + 1] - pos[p + 1], ddz = pos[q + 2] - pos[p + 2];
            const dist = Math.hypot(ddx, ddy, ddz) || 1e-6;
            const diff = ((dist - this.dy * shrink) / dist) * stiffness;
            pos[p] += ddx * diff * 0.5; pos[p + 1] += ddy * diff * 0.5; pos[p + 2] += ddz * diff * 0.5;
            if (j + 1 < gy - 1) {
              pos[q] -= ddx * diff * 0.5; pos[q + 1] -= ddy * diff * 0.5; pos[q + 2] -= ddz * diff * 0.5;
            }
          }
        }
      }
    }

    // 5. Advance detached falling burning pieces.
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const pc = this.pieces[i];
      pc.age += dt;
      if (pc.age >= pc.life) {
        this.pieces.splice(i, 1);
        continue;
      }
      pc.vx += (Math.sin(t * 4.5 + i * 2.1) * 0.4 + wind * 0.6) * refDim * dt;
      pc.vz += Math.cos(t * 3.7 + i * 1.7) * 0.4 * refDim * dt;
      pc.vy -= 0.45 * refDim * dt;
      pc.vx *= Math.pow(0.25, dt);
      pc.vy *= Math.pow(0.35, dt);
      pc.vz *= Math.pow(0.25, dt);
      pc.x += pc.vx * dt;
      pc.y += pc.vy * dt;
      pc.z += pc.vz * dt;
      pc.rx += pc.vrx * dt;
      pc.ry += pc.vry * dt;
      pc.rz += pc.vrz * dt;
      pc.glow = Math.max(0, 1 - pc.age / (pc.life * 0.85));
    }

    this.motion = maxMove;
  }
}
