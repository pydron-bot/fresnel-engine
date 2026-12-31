/**
 * Scale-free 2D combustion field (`BurnField`) tracking heat (T), fuel (F), solid (C),
 * scorch (S), stain (Y), char distance (D), crack growth, coarse rising gas plume, and
 * 8 flickering firelight power blocks.
 *
 * Works at any physical size (0.28 m letter, 0.91 m poster, 2.0 m flag) by simulating in
 * normalized sheet units (`cell = 1 / max(nx, ny)` relative to `refDim = min(w, h)`).
 * On close-up phone letter scale (`0.216 m`), `cell` corresponds to ~`1.5–2.2 mm` (phone)
 * or `~0.8–1.1 mm` (high) — fast enough for real-time 60 fps alongside rendering.
 */
import { makeBurnNoise } from './burnNoise';
import type { BurnPreset } from './presets';

export const HEAT_RANGE = 2.0;
export const DIST_RANGE = 0.22; // normalized share of min(w, h)
export const PLUME_BLOCK = 4;
const MAX_SUBSTEP = 0.009;

export interface BurnLightBlock {
  power: number;
  /** Normalized sheet X (-0.5..0.5). */
  u: number;
  /** Normalized sheet Y (-0.5..0.5). */
  v: number;
}

export interface BurnSmokeSpot {
  i: number;
  j: number;
  /** Sheet local coordinates (-halfW..+halfW, -halfH..+halfH) in metres. */
  x: number;
  y: number;
  /** Outward gradient from sound paper into char. */
  gx: number;
  gy: number;
}

export class BurnField {
  readonly nx: number;
  readonly ny: number;
  readonly w: number;
  readonly pw: number;
  readonly ph: number;
  /** Normalized simulation cell edge relative to `refDim`. */
  readonly cell: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly refDim: number;

  T: Float32Array;
  private nextT: Float32Array;
  readonly F: Float32Array;
  readonly C: Float32Array;
  readonly S: Float32Array;
  readonly Y: Float32Array;
  readonly D: Float32Array;
  private readonly nextD: Float32Array;
  readonly speed: Float32Array;
  readonly limit: Float32Array;

  readonly plume: Float32Array;
  private readonly gas: Float32Array;
  private readonly rising: Float32Array;
  private readonly licking: Float32Array;
  private readonly soot: Float32Array;

  /** Packed `RGBA8` texture: R=T/2, G=F, B=C, A=0.5*(max(S,1-F) + clamp(D/DIST_RANGE,0,1)). */
  readonly pixels: Uint8Array;
  /** `R8` stain texture: yellow → brown heat halo ahead of char. */
  readonly browned: Uint8Array;
  /** Coarse `R8` soot texture (`pw * ph`). */
  readonly stain: Uint8Array;

  readonly blocks: BurnLightBlock[] = Array.from({ length: 8 }, () => ({ power: 0, u: 0, v: 0 }));
  readonly spots: BurnSmokeSpot[] = [];
  private readonly tips: { i: number; j: number; dx: number; dy: number; left: number }[] = [];

  private x0: number;
  private x1: number;
  private y0: number;
  private y1: number;
  private bx0: number;
  private bx1: number;
  private by0: number;
  private by1: number;
  private clock = 0;
  private measureToggle = false;
  private unmeasured = 0;
  private looked = 0;
  private wantedRate = 1;
  private rate = 1;
  private readonly columns: number;

  lit = false;
  flaming = 0;
  glowing = 0;
  burntFraction = 0;
  /** Active flame centroid in metres (local sheet frame). */
  flameCenterX = 0;
  flameCenterY = 0;
  /** Active flame bounding extent in metres (local sheet frame). */
  flameMinX = 0;
  flameMaxX = 0;
  flameMinY = 0;
  flameMaxY = 0;

  constructor(
    public readonly widthM: number,
    public readonly heightM: number,
    public preset: BurnPreset,
    gridMaxSide = 128,
    seed = 7,
  ) {
    this.halfW = widthM * 0.5;
    this.halfH = heightM * 0.5;
    this.refDim = Math.min(widthM, heightM);
    const maxDim = Math.max(widthM, heightM);
    this.nx = Math.max(24, Math.round((widthM / maxDim) * gridMaxSide));
    this.ny = Math.max(24, Math.round((heightM / maxDim) * gridMaxSide));
    this.w = this.nx + 2;
    this.pw = Math.ceil(this.nx / PLUME_BLOCK) + 2;
    this.ph = Math.ceil(this.ny / PLUME_BLOCK);
    this.cell = maxDim / (gridMaxSide * this.refDim);
    this.columns = this.nx >= this.ny ? 4 : 2;

    const n = this.w * (this.ny + 2);
    this.T = new Float32Array(n);
    this.nextT = new Float32Array(n);
    this.F = new Float32Array(n);
    this.C = new Float32Array(n);
    this.S = new Float32Array(n);
    this.Y = new Float32Array(n);
    this.D = new Float32Array(n);
    this.nextD = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.limit = new Float32Array(n);

    const pn = this.pw * this.ph;
    this.plume = new Float32Array(pn);
    this.gas = new Float32Array(pn);
    this.rising = new Float32Array(pn);
    this.licking = new Float32Array(pn);
    this.soot = new Float32Array(pn);
    this.stain = new Uint8Array(pn);
    this.pixels = new Uint8Array(this.nx * this.ny * 4);
    this.browned = new Uint8Array(this.nx * this.ny);

    this.x0 = this.nx;
    this.x1 = 1;
    this.y0 = this.ny;
    this.y1 = 1;
    this.bx0 = this.nx;
    this.bx1 = 1;
    this.by0 = this.ny;
    this.by1 = 1;

    this.reset(preset, seed);
  }

  get hot(): boolean {
    return this.x0 <= this.x1;
  }

  reset(preset: BurnPreset = this.preset, seed = 7): void {
    this.preset = preset;
    this.T.fill(0);
    this.nextT.fill(0);
    this.S.fill(0);
    this.Y.fill(0);
    this.D.fill(0);
    this.nextD.fill(0);
    this.plume.fill(0);
    this.gas.fill(0);
    this.rising.fill(0);
    this.licking.fill(0);
    this.soot.fill(0);
    this.stain.fill(0);
    this.browned.fill(0);
    this.tips.length = 0;
    this.spots.length = 0;
    this.clock = 0;
    this.unmeasured = 0;
    this.measureToggle = false;
    this.looked = 0;
    this.wantedRate = this.rate = 1;
    this.lit = false;
    this.flaming = 0;
    this.glowing = 0;
    this.burntFraction = 0;
    for (const b of this.blocks) b.power = b.u = b.v = 0;

    const noise = makeBurnNoise(seed);
    const { nx, ny, w } = this;
    for (let j = 1; j <= ny; j++) {
      for (let i = 1; i <= nx; i++) {
        const k = j * w + i;
        const u = i / nx;
        const v = j / ny;
        this.F[k] = this.C[k] = 1;
        const broad = noise(u * 3.4, v * 3.4);
        const mid = noise(u * 9.5 + 17, v * 9.5);
        const fine = noise(u * 24 + 51, v * 24);
        this.speed[k] = 0.45 + 1.15 * (0.45 * broad + 0.35 * mid + 0.2 * fine);
        this.limit[k] = preset.charLimitShare * (0.72 + 0.85 * Math.pow(noise(u * 6.0 + 3, v * 6.0 + 19), 1.3));
      }
    }
    this.x0 = nx;
    this.x1 = 1;
    this.y0 = ny;
    this.y1 = 1;
    this.bx0 = nx;
    this.bx1 = 1;
    this.by0 = ny;
    this.by1 = 1;
    this.writePixels(1, nx, 1, ny);
  }

  indexUv(u: number, v: number): number {
    const i = Math.min(this.nx, Math.max(1, Math.floor(u * this.nx) + 1));
    const j = Math.min(this.ny, Math.max(1, Math.floor(v * this.ny) + 1));
    return j * this.w + i;
  }

  /** Ignite or heat a normalized sheet coordinate `u, v` (`0..1`), with normalized radius `r`. */
  heatUv(u: number, v: number, radiusShare = 0.065, amount = 1.15): void {
    const { nx, ny, w } = this;
    const ci = u * nx + 0.5;
    const cj = v * ny + 0.5;
    const radCells = Math.max(2, Math.ceil((2.2 * radiusShare * Math.max(nx, ny))));
    const i0 = Math.max(1, Math.floor(ci - radCells));
    const i1 = Math.min(nx, Math.ceil(ci + radCells));
    const j0 = Math.max(1, Math.floor(cj - radCells));
    const j1 = Math.min(ny, Math.ceil(cj + radCells));
    if (i0 > i1 || j0 > j1) return;
    const r2 = Math.max(1e-4, Math.pow(radiusShare * Math.max(nx, ny), 2));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * w + i;
        if (this.C[k] <= 0) continue;
        const d2 = ((i - ci) * (i - ci) + (j - cj) * (j - cj)) / r2;
        this.T[k] += amount * Math.exp(-1.55 * d2) * Math.max(0, 1.35 - this.T[k]);
      }
    }
    this.x0 = Math.min(this.x0, i0);
    this.x1 = Math.max(this.x1, i1);
    this.y0 = Math.min(this.y0, j0);
    this.y1 = Math.max(this.y1, j1);
  }

  /** Cut solid cells along a normalized UV segment (used by tearing links). */
  cutUv(ua: number, va: number, ub: number, vb: number): void {
    const steps = Math.max(1, Math.ceil(Math.hypot((ub - ua) * this.nx, (vb - va) * this.ny) * 1.4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const k = this.indexUv(ua + (ub - ua) * t, va + (vb - va) * t);
      this.C[k] = 0;
    }
  }

  slope(i: number, j: number, reach = 3): [number, number] {
    const { D, w, nx, ny } = this;
    const at = (a: number, b: number) =>
      D[Math.min(ny, Math.max(1, Math.floor(b))) * w + Math.min(nx, Math.max(1, Math.floor(a)))];
    return [at(i + reach, j) - at(i - reach, j), at(i, j + reach) - at(i, j - reach)];
  }

  step(dt: number, upX = 0, upY = 1): void {
    if (!this.hot) return;
    this.clock += dt;
    this.climb(dt, upX, upY);
    const scaled = dt * this.preset.pace * this.hurry(dt);
    const steps = Math.max(1, Math.min(4, Math.ceil(scaled / MAX_SUBSTEP)));
    const h = scaled / steps;
    for (let s = 0; s < steps; s++) {
      this.substep(h, s === steps - 1);
    }
  }

  private hurry(dt: number): number {
    if (this.looked++ % 12 === 0) {
      let left = 0;
      const { F, C } = this;
      for (let k = 0; k < F.length; k++) if (C[k] > 0) left += F[k];
      const fracLeft = left / Math.max(1, this.nx * this.ny);
      this.burntFraction = Math.max(0, Math.min(1, 1 - fracLeft));
      const s = Math.max(0, 1 - fracLeft / 0.52);
      this.wantedRate = 1 + 1.8 * s * s * (3 - 2 * s);
    }
    this.rate += (this.wantedRate - this.rate) * (1 - Math.exp(-dt * 1.8));
    return this.rate;
  }

  private climb(dt: number, ux: number, uy: number): void {
    const { gas, rising, plume, licking, soot, stain, C, pw, ph, w, nx, ny, clock, cell, preset } = this;
    const steep = Math.hypot(ux, uy);
    const up = uy < 0 ? -1 : 1;
    const lean = Math.max(-1, Math.min(1, ux / Math.max(0.25, Math.abs(uy))));
    const blockSize = PLUME_BLOCK * cell;
    const onPaper = Math.exp(-blockSize / Math.max(0.02, preset.plumeReachShare));
    const overHole = Math.exp(-blockSize / Math.max(0.015, preset.plumeReachShare * 0.45));
    const high = Math.exp(-blockSize / Math.max(0.04, preset.plumeReachShare * 2.5));
    const follow = 1 - Math.exp(-dt * 9);

    for (let n = 0; n < ph; n++) {
      const j = up > 0 ? n : ph - 1 - n;
      const row = j * pw;
      const y = j * blockSize;
      const from = n ? row - up * pw : -1;
      const shift = lean + 0.22 * Math.sin(y * 8.0 - clock * 5.2) + 0.14 * Math.sin(y * 17.5 - clock * 8.6 + 1.7);
      const cellRow = Math.min(ny, j * PLUME_BLOCK + 2) * w;
      const lap = 2.1 * Math.sin(y * 5.5 - clock * 2.4) + clock * 1.1;
      for (let i = 1; i < pw - 1; i++) {
        let g = gas[row + i];
        let tip = g;
        if (from >= 0) {
          const a = from + i;
          const side = shift > 0 ? rising[a - 1] : rising[a + 1];
          const s = Math.min(1, Math.abs(shift));
          const straight = 0.06 * rising[a - 1] + 0.88 * rising[a] + 0.06 * rising[a + 1];
          const beside = shift > 0 ? licking[a - 1] : licking[a + 1];
          tip += (licking[a] + (beside - licking[a]) * Math.min(1, s * 1.3)) * high;
          const hasMat = C[cellRow + Math.min(nx, i * PLUME_BLOCK - 2)] > 0;
          g += (straight + (side - straight) * s) * (hasMat ? onPaper : overHole);
        }
        rising[row + i] = g;
        licking[row + i] = tip;
        if (tip > 0.001) {
          const touch = 0.5 + 0.5 * Math.sin(i * 0.87 + lap);
          soot[row + i] += (1 - soot[row + i]) * dt * preset.sootRate * steep * touch * touch * (2 * tip / (tip + 1.1));
          stain[row + i] = Math.min(255, Math.round(255 * soot[row + i]));
        }
        const flame = steep * g / (g + 0.42);
        plume[row + i] += (flame - plume[row + i]) * follow;
      }
    }
  }

  private substep(dt: number, last: boolean): void {
    const { T, nextT, F, C, S, Y, D, speed, limit, plume, pw, w, nx, ny, columns, cell, preset } = this;
    const x0 = Math.max(1, this.x0 - 2);
    const x1 = Math.min(nx, this.x1 + 2);
    const y0 = Math.max(1, this.y0 - 2);
    const y1 = Math.min(ny, this.y1 + 2);
    // Cap explicit conduction factor strictly below stability limit (0.20).
    const conduct = Math.min(0.18, (preset.conduct / (cell * cell)) * dt);
    const cool = preset.cooling * dt;

    let nx0 = nx;
    let nx1 = 1;
    let ny0 = ny;
    let ny1 = 1;
    let gasSum = 0;
    let glowCount = 0;
    let cxSum = 0;
    let cySum = 0;
    let cWeight = 0;
    let fMinI = nx;
    let fMaxI = 1;
    let fMinJ = ny;
    let fMaxJ = 1;

    if (last) {
      for (const b of this.blocks) b.power = b.u = b.v = 0;
      this.gas.fill(0);
    }

    for (let j = y0; j <= y1; j++) {
      const blockRow = ((j - 1) >> 2) * pw + 1;
      for (let i = x0, k = j * w + x0; i <= x1; i++, k++) {
        const c = C[k];
        if (c <= 0) {
          nextT[k] = 0;
          continue;
        }
        let t = T[k];
        const l = T[k - 1];
        const r = T[k + 1];
        const d = T[k - w];
        const u = T[k + w];
        const block = blockRow + ((i - 1) >> 2);
        const flame = plume[block];
        if (t < 0.002 && flame < 0.01 && l + r + d + u < 0.008) {
          nextT[k] = t;
          continue;
        }
        let flow = 0;
        if (C[k - 1] > 0) flow += l - t;
        if (C[k + 1] > 0) flow += r - t;
        if (C[k - w] > 0) flow += d - t;
        if (C[k + w] > 0) flow += u - t;
        let change = conduct * flow - cool * t;
        if (t < 0.96) change += preset.plumeHeat * dt * flame * speed[k] * (0.96 - t);

        const f = F[k];
        if (f > 0 && t > preset.igniteTemp) {
          const burnt = Math.min(f, preset.pyrolysis * speed[k] * dt * Math.min(1, (t - preset.igniteTemp) * 3.1) * (0.14 + f));
          F[k] = f - burnt;
          change += preset.flameHeat * burnt;
          gasSum += burnt;
          if (last && burnt > 0) {
            const col = Math.min(columns - 1, Math.floor(((i - 1) / nx) * columns));
            const row = Math.min(8 / columns - 1, Math.floor(((j - 1) / ny) * (8 / columns)));
            const b = this.blocks[col + columns * row];
            b.power += burnt;
            b.u += burnt * (i / nx - 0.5);
            b.v += burnt * (j / ny - 0.5);
            this.gas[block] += burnt / dt / (PLUME_BLOCK * PLUME_BLOCK) * 0.45;
            cxSum += i * burnt;
            cySum += j * burnt;
            cWeight += burnt;
            if (i < fMinI) fMinI = i;
            if (i > fMaxI) fMaxI = i;
            if (j < fMinJ) fMinJ = j;
            if (j > fMaxJ) fMaxJ = j;
          }
        }
        if (f < 0.45 && (t > 0.05 || D[k] > limit[k])) {
          glowCount++;
          const over = D[k] - limit[k];
          if (over > 0) {
            const eaten = Math.min(c, preset.crumble * dt * Math.min(1, over * 38));
            C[k] = c - eaten < 0.05 ? 0 : c - eaten;
            change += 0.65 * eaten;
          }
        }
        if (t > 0.11 && S[k] < 1) {
          const s = Math.min(1, (t - 0.11) * (t - 0.11) * 18);
          S[k] += (1 - S[k]) * dt * 16 * s;
        }
        // 5-15 mm roasted brown heat-scorch halo ahead of char without staining clean top paper.
        if (t > 0.07) {
          const bx = Math.min(1, (t - 0.07) / 0.32);
          const brown = bx * (1.5 - 0.5 * bx);
          if (brown > Y[k]) Y[k] += (brown - Y[k]) * Math.min(1, dt * 16);
        }
        t = Math.max(0, Math.min(HEAT_RANGE, t + change));
        nextT[k] = t;
        if (t > 0.004) {
          if (i < nx0) nx0 = i;
          if (i > nx1) nx1 = i;
          if (j < ny0) ny0 = j;
          if (j > ny1) ny1 = j;
        }
      }
    }

    this.T = nextT;
    this.nextT = T;
    for (let j = y0; j <= y1; j++) T.fill(0, j * w + x0, j * w + x1 + 1);
    this.x0 = nx0;
    this.x1 = nx1;
    this.y0 = ny0;
    this.y1 = ny1;

    if (gasSum > 0) this.lit = true;
    if (last) {
      const areaScale = (this.widthM * this.heightM) / Math.max(1, nx * ny);
      this.flaming = (gasSum * areaScale) / Math.max(1e-5, dt);
      this.glowing = glowCount * areaScale;
      for (const b of this.blocks) {
        if (b.power <= 0) continue;
        b.u /= b.power;
        b.v /= b.power;
        b.power = (b.power * areaScale) / Math.max(1e-5, dt);
      }
      if (cWeight > 0) {
        this.flameCenterX = ((cxSum / cWeight) / nx - 0.5) * this.widthM;
        this.flameCenterY = ((cySum / cWeight) / ny - 0.5) * this.heightM;
        this.flameMinX = (fMinI / nx - 0.5) * this.widthM;
        this.flameMaxX = (fMaxI / nx - 0.5) * this.widthM;
        this.flameMinY = (fMinJ / ny - 0.5) * this.heightM;
        this.flameMaxY = (fMaxJ / ny - 0.5) * this.heightM;
      }
      this.bx0 = Math.max(1, Math.min(this.bx0, this.x0 - 2));
      this.bx1 = Math.min(nx, Math.max(this.bx1, this.x1 + 2));
      this.by0 = Math.max(1, Math.min(this.by0, this.y0 - 2));
      this.by1 = Math.min(ny, Math.max(this.by1, this.y1 + 2));
      this.unmeasured += dt;
      this.measureToggle = !this.measureToggle;
      if (this.measureToggle) {
        this.measureDistance(this.unmeasured);
        this.unmeasured = 0;
      }
      this.growCracks();
      this.pickSmokeSpots();
      this.writePixels(this.bx0, this.bx1, this.by0, this.by1);
    }
  }

  private measureDistance(dt: number): void {
    const { F, D, nextD: d, w, nx, ny, bx0: x0, bx1: x1, by0: y0, by1: y1, cell } = this;
    const side = cell * 0.96;
    const corner = cell * 1.36;
    const far = 1.0;
    for (let i = x0 - 1; i <= x1 + 1; i++) {
      d[(y0 - 1) * w + i] = y0 > 1 ? 0 : far;
      d[(y1 + 1) * w + i] = y1 < ny ? 0 : far;
    }
    for (let j = y0 - 1; j <= y1 + 1; j++) {
      d[j * w + x0 - 1] = x0 > 1 ? 0 : far;
      d[j * w + x1 + 1] = x1 < nx ? 0 : far;
    }
    for (let j = y0; j <= y1; j++) {
      for (let i = x0, k = j * w + x0; i <= x1; i++, k++) {
        if (F[k] > 0.5) { d[k] = 0; continue; }
        d[k] = Math.min(far, d[k - 1] + side, d[k - w] + side, d[k - w - 1] + corner, d[k - w + 1] + corner);
      }
    }
    const maxStep = dt * 0.14;
    for (let j = y1; j >= y0; j--) {
      for (let i = x1, k = j * w + x1; i >= x0; i--, k--) {
        if (d[k] === 0) { D[k] = 0; continue; }
        const v = Math.min(d[k], d[k + 1] + side, d[k + w] + side, d[k + w + 1] + corner, d[k + w - 1] + corner);
        d[k] = v;
        D[k] = Math.min(v, D[k] + maxStep);
      }
    }
  }

  private growCracks(): void {
    const { D, C, F, w, nx, ny, tips, cell } = this;
    const crackLag = cell * 2.5;
    for (let n = tips.length - 1; n >= 0; n--) {
      const tip = tips[n];
      for (let s = 0; s < 2; s++) {
        const k = Math.floor(tip.j) * w + Math.floor(tip.i);
        if (D[k] < crackLag) break;
        const [gx, gy] = this.slope(tip.i, tip.j, 3);
        const mag = Math.hypot(gx, gy);
        if (mag > 0.005) {
          tip.dx += (-gx / mag - tip.dx) * 0.15 + (Math.random() - 0.5) * 0.12;
          tip.dy += (-gy / mag - tip.dy) * 0.15 + (Math.random() - 0.5) * 0.12;
        }
        const len = Math.hypot(tip.dx, tip.dy) || 1;
        tip.i += (tip.dx / len) * 0.8;
        tip.j += (tip.dy / len) * 0.8;
        tip.left -= 0.8 * cell;
        if (tip.left < 0 || tip.i < 1 || tip.j < 1 || tip.i > nx || tip.j > ny) {
          tips.splice(n, 1);
          break;
        }
        C[Math.floor(tip.j) * w + Math.floor(tip.i)] = 0;
      }
    }
    if (!this.hot || tips.length > 24) return;
    for (let n = 0; n < 28; n++) {
      const i = this.x0 + Math.random() * (this.x1 - this.x0);
      const j = this.y0 + Math.random() * (this.y1 - this.y0);
      const k = Math.floor(j) * w + Math.floor(i);
      if (C[k] <= 0 || F[k] > 0.35 || D[k] < crackLag || D[k] > crackLag + cell * 4) continue;
      const [gx, gy] = this.slope(i, j, 3);
      const mag = Math.hypot(gx, gy) || 1;
      C[k] = 0;
      tips.push({ i, j, dx: -gx / mag, dy: -gy / mag, left: 0.06 + 0.12 * Math.random() });
    }
  }

  private pickSmokeSpots(): void {
    this.spots.length = 0;
    if (!this.hot) return;
    const { C, F, T, D, w, bx0, bx1, by0, by1, nx, ny, halfW, halfH, cell } = this;
    for (let t = 0; t < 24 && this.spots.length < 8; t++) {
      const i = Math.floor(bx0 + Math.random() * Math.max(1, bx1 - bx0));
      const j = Math.floor(by0 + Math.random() * Math.max(1, by1 - by0));
      const k = j * w + i;
      if (C[k] < 0.25 || F[k] > 0.45 || T[k] < 0.16 || D[k] < cell * 2) continue;
      const [gx, gy] = this.slope(i, j, 3);
      this.spots.push({
        i,
        j,
        x: (i / nx - 0.5) * 2 * halfW,
        y: (j / ny - 0.5) * 2 * halfH,
        gx,
        gy,
      });
    }
  }

  writePixels(x0: number, x1: number, y0: number, y1: number): void {
    const { T, F, C, S, Y, D, w, nx, pixels, browned } = this;
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const k = j * w + i;
        const idx = (j - 1) * nx + (i - 1);
        const p = idx * 4;
        pixels[p] = Math.min(255, Math.round((T[k] * 255) / HEAT_RANGE));
        pixels[p + 1] = Math.max(0, Math.min(255, Math.round(F[k] * 255)));
        pixels[p + 2] = Math.max(0, Math.min(255, Math.round(C[k] * 255)));
        const scorch = Math.max(S[k], 1 - F[k]);
        const dist = Math.min(1, D[k] / DIST_RANGE);
        pixels[p + 3] = Math.max(0, Math.min(255, Math.round(127.5 * (scorch + dist))));
        browned[idx] = Math.max(0, Math.min(255, Math.round(255 * Math.max(Y[k], 1 - F[k]))));
      }
    }
  }
}
