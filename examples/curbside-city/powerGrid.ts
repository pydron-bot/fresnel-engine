/**
 * Pure, testable block-by-block power grid controller for Curbside (`feat/blackout`).
 * Mirrors a `16×16` grid of `46 m` cells (`736 × 736 m`, covering the City) onto `worldLight.powerGrid`
 * so street lamps, windows, neon, signs, shopfronts, traffic signals, searchlights, and distant city glow
 * fail and come back block by block with organic flickering.
 *
 * Hospital and police station blocks run on generators and stay lit (`1.0`) even during a total city blackout.
 */
import { clearPowerGrid, setCityGlow, setPowerGrid } from '../../src/kits/urban/index';

export const GRID_CELL = 46;
export const GRID_COLS = 16;
export const GRID_ROWS = 16;
export const GRID_MIN_X = -(GRID_COLS * GRID_CELL) / 2;
export const GRID_MIN_Z = -(GRID_ROWS * GRID_CELL) / 2;

export interface DistrictAreaDef {
  id: string;
  name: string;
  poly?: readonly (readonly [number, number])[];
}

export interface GeneratorSite {
  id: string;
  x: number;
  z: number;
  radius?: number;
}

export interface PowerBangEvent {
  x: number;
  z: number;
  districtId: string;
}

export interface PowerGridOptions {
  minX?: number;
  minZ?: number;
  cell?: number;
  cols?: number;
  rows?: number;
  areas?: readonly DistrictAreaDef[];
  generators?: readonly GeneratorSite[];
  /** Sync to `worldLight` uniforms/texture (disable in pure headless unit tests if desired). */
  syncWorld?: boolean;
  onBang?: (ev: PowerBangEvent) => void;
}

interface CellState {
  x: number;
  z: number;
  districtId: string;
  generator: boolean;
  target: 0 | 1;
  /** Current visual power `0..1` (`0.01..0.99` flickers in `powerAt`). */
  value: number;
  /** Delay remaining before this block begins transitioning, s. */
  delay: number;
  /** Transition flicker duration remaining, s. */
  flicker: number;
  bangPending: boolean;
}

function pointInPoly(x: number, z: number, poly: readonly (readonly [number, number])[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

function cellHash(col: number, row: number): number {
  const h = col * 0.754877 + row * 0.56984;
  return h - Math.floor(h);
}

export class PowerGridController {
  readonly minX: number;
  readonly minZ: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly data: Uint8Array;
  private readonly cells: CellState[];
  private readonly syncWorld: boolean;
  private readonly onBang?: (ev: PowerBangEvent) => void;
  private active = false;
  private dirty = false;
  private lastGlow = 1;

  constructor(opts: PowerGridOptions = {}) {
    this.minX = opts.minX ?? GRID_MIN_X;
    this.minZ = opts.minZ ?? GRID_MIN_Z;
    this.cell = opts.cell ?? GRID_CELL;
    this.cols = opts.cols ?? GRID_COLS;
    this.rows = opts.rows ?? GRID_ROWS;
    this.syncWorld = opts.syncWorld ?? true;
    this.onBang = opts.onBang;
    this.data = new Uint8Array(this.cols * this.rows).fill(255);
    const areas = opts.areas ?? [];
    const gens = opts.generators ?? [];

    // Precompute polygon centroids for fallback assignment outside explicit polygons.
    const centroids = areas.map((a) => {
      const p = a.poly ?? [];
      if (p.length === 0) return { id: a.id, x: 0, z: 0 };
      let sx = 0, sz = 0;
      for (const [px, pz] of p) { sx += px; sz += pz; }
      return { id: a.id, x: sx / p.length, z: sz / p.length };
    });

    this.cells = new Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = this.minX + (c + 0.5) * this.cell;
        const z = this.minZ + (r + 0.5) * this.cell;
        let districtId = 'city';
        let matched = false;
        for (const a of areas) {
          if (a.poly && a.poly.length >= 3 && pointInPoly(x, z, a.poly)) {
            districtId = a.id;
            matched = true;
            break;
          }
        }
        if (!matched && centroids.length > 0) {
          let best = Infinity;
          for (const ct of centroids) {
            const d2 = (x - ct.x) ** 2 + (z - ct.z) ** 2;
            if (d2 < best) { best = d2; districtId = ct.id; }
          }
        }
        let generator = false;
        for (const g of gens) {
          const rad = g.radius ?? this.cell * 0.72;
          if ((x - g.x) ** 2 + (z - g.z) ** 2 <= rad * rad) {
            generator = true;
            break;
          }
        }
        this.cells[r * this.cols + c] = {
          x, z, districtId, generator,
          target: 1, value: 1, delay: 0, flicker: 0, bangPending: false,
        };
      }
    }
  }

  /** Whether any block is dark, transitioning, or holding a blackout state. */
  get isBlackout(): boolean {
    return this.active;
  }

  /** Start a block-by-block outage wave across one district (`speed` in m/s). */
  failDistrict(districtId: string, originX = 0, originZ = 0, speed = 58): number {
    this.active = true;
    let count = 0;
    let bangPicked = false;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.districtId !== districtId || c.generator) continue;
      if (c.target === 0 && c.value === 0) continue;
      const col = i % this.cols, row = (i / this.cols) | 0;
      const dist = Math.hypot(c.x - originX, c.z - originZ);
      c.target = 0;
      c.delay = dist / Math.max(10, speed) + cellHash(col, row) * 1.1;
      c.flicker = 1.1 + cellHash(row, col) * 0.9;
      if (!bangPicked && count === 0) {
        c.bangPending = true;
        bangPicked = true;
      }
      count++;
    }
    this.push(true);
    return count;
  }

  /** Cascade a citywide blackout across every non-generator block from `(originX, originZ)`. */
  failAll(originX = 0, originZ = 0, speed = 64): number {
    this.active = true;
    let count = 0;
    const bangedDistricts = new Set<string>();
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.generator) continue;
      const col = i % this.cols, row = (i / this.cols) | 0;
      const dist = Math.hypot(c.x - originX, c.z - originZ);
      c.target = 0;
      c.delay = dist / Math.max(12, speed) + cellHash(col, row) * 1.6;
      c.flicker = 1.2 + cellHash(row, col) * 1.0;
      if (!bangedDistricts.has(c.districtId)) {
        c.bangPending = true;
        bangedDistricts.add(c.districtId);
      }
      count++;
    }
    this.push(true);
    return count;
  }

  /** Restore a district block by block with flick-on surge (`speed` in m/s). */
  restoreDistrict(districtId: string, originX = 0, originZ = 0, speed = 78): number {
    let count = 0;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.districtId !== districtId) continue;
      const col = i % this.cols, row = (i / this.cols) | 0;
      const dist = Math.hypot(c.x - originX, c.z - originZ);
      c.target = 1;
      c.delay = dist / Math.max(12, speed) + cellHash(col, row) * 0.7;
      c.flicker = 0.7 + cellHash(row, col) * 0.6;
      c.bangPending = false;
      count++;
    }
    this.active = this.cells.some((c) => !c.generator && (c.target === 0 || c.value < 0.99));
    this.push(true);
    return count;
  }

  /** Advance failing / restoring waves and flickering blocks (`dt` seconds). */
  step(dt: number): void {
    if (!this.active && !this.dirty) return;
    const safeDt = Math.max(0, Math.min(0.25, dt));
    let anyUnlit = false;
    let changed = false;

    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.generator) {
        if (this.data[i] !== 255) { this.data[i] = 255; changed = true; }
        continue;
      }
      if (c.delay > 0) {
        c.delay = Math.max(0, c.delay - safeDt);
        if (c.delay === 0 && c.bangPending) {
          c.bangPending = false;
          this.onBang?.({ x: c.x, z: c.z, districtId: c.districtId });
        }
        anyUnlit = true;
        continue;
      }
      if (Math.abs(c.value - c.target) > 0.001) {
        const rate = safeDt / Math.max(0.15, c.flicker);
        c.value = c.target === 0 ? Math.max(0, c.value - rate) : Math.min(1, c.value + rate);
        const byte = Math.round(c.value * 255);
        if (byte !== this.data[i]) {
          this.data[i] = byte;
          changed = true;
        }
      }
      if (c.target === 0 || c.value < 0.999) anyUnlit = true;
    }

    if (changed || this.dirty) this.push(false);
    if (!anyUnlit && this.active) {
      this.active = false;
      this.lastGlow = 1;
      if (this.syncWorld) {
        clearPowerGrid();
        setCityGlow(1);
      }
    }
  }

  /** Instant restoration of every block, sky glow, and GPU mask (used on mission exit / map switch / dispose). */
  restoreAll(): void {
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      c.target = 1;
      c.value = 1;
      c.delay = 0;
      c.flicker = 0;
      c.bangPending = false;
      this.data[i] = 255;
    }
    this.active = false;
    this.dirty = false;
    this.lastGlow = 1;
    if (this.syncWorld) {
      clearPowerGrid();
      setCityGlow(1);
    }
  }

  /** Fraction of non-generator blocks currently lit (`0..1`). */
  powerFraction(): number {
    let sum = 0, total = 0;
    for (const c of this.cells) {
      if (c.generator) continue;
      sum += c.value;
      total++;
    }
    return total > 0 ? sum / total : 1;
  }

  /** Target sky/horizon city glow for current grid power (`0.08` full blackout .. `1.0` full grid). */
  get cityGlow(): number {
    return this.lastGlow;
  }

  /** Power state at world `(x, z)` (`0..1`; generators always return `1`). */
  powerValueAt(x: number, z: number): number {
    const col = Math.floor((x - this.minX) / this.cell);
    const row = Math.floor((z - this.minZ) / this.cell);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return 1;
    return this.cells[row * this.cols + col].value;
  }

  /** Boolean power state matching `worldLight.hasPower` (`>= 0.5`). */
  hasPowerAt(x: number, z: number): boolean {
    return this.powerValueAt(x, z) >= 0.5;
  }

  /** Whether a generator island covers `(x, z)`. */
  isGeneratorAt(x: number, z: number): boolean {
    const col = Math.floor((x - this.minX) / this.cell);
    const row = Math.floor((z - this.minZ) / this.cell);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    return this.cells[row * this.cols + col].generator;
  }

  /** Whether a district's target state is powered. */
  isDistrictTargetOn(districtId: string): boolean {
    return this.cells.some((c) => !c.generator && c.districtId === districtId && c.target === 1);
  }

  private push(forceTex: boolean): void {
    const frac = this.powerFraction();
    this.lastGlow = 0.08 + 0.92 * frac;
    this.dirty = false;
    if (!this.syncWorld) return;
    if (this.active || forceTex) {
      setPowerGrid(this.minX, this.minZ, this.cell, this.cols, this.rows, this.data);
    }
    setCityGlow(this.lastGlow);
  }
}
