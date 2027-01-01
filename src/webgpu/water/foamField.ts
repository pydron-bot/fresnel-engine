/**
 * Foam a moving boat leaves behind (`FoamField`): a square of water round a focus point that remembers where it was
 * churned up. The field is stored by world position (it wraps round), so following the boat copies nothing, and it is
 * plain CPU work on a small grid, so it runs the same on WebGPU and WebGL 2.
 *
 * A wake is made of patches of foam that drift: the propeller wash stays behind the stern and widens slowly, the bow
 * throws two arms that travel outward, which draws the V. Each patch keeps topping up the grid under it while it
 * lives, and the grid fades on its own.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

export interface FoamFieldOptions {
  /** Side of the square, m (default 150). */
  span?: number;
  /** Cells per side (default 128). */
  resolution?: number;
  /** Seconds for foam to fade to about a third (default 4.5). */
  life?: number;
  /** Most patches drifting at once; the oldest goes first (default 160). */
  patches?: number;
}

/** A patch of foam of your own ({@link FoamField.patch}). */
export interface FoamPatchInput {
  x: number;
  z: number;
  /** Radius, m, and how fast it widens, m/s. */
  radius: number;
  grow?: number;
  /** Drift, m/s (the water slows it). */
  vx?: number;
  vz?: number;
  /** Seconds it keeps foaming. */
  life?: number;
  /** How white, 0 … 1, and how much air it stirs under it, 0 … 1. */
  strength?: number;
  churn?: number;
}

export interface WakeInput {
  x: number;
  z: number;
  /** Heading: the bow points along (sin yaw, cos yaw). */
  yaw: number;
  /** Speed through the water, m/s. */
  speed: number;
  /** Hull length and beam, m. */
  length: number;
  beam: number;
  /** Propeller wash, 0 … 1 (foam even when hardly moving). Default from the speed. */
  thrust?: number;
}

interface Patch {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  grow: number;
  age: number;
  life: number;
  strength: number;
  churn: number;
}

const MAX_PATCHES = 220;
const STEP = 1 / 30;

export class FoamField {
  readonly span: number;
  readonly resolution: number;
  readonly texture: THREE.DataTexture;
  /** Middle of the square, world xz. */
  readonly centre = uniform(new THREE.Vector2());
  private readonly life: number;
  private readonly most: number;
  private readonly foam: Float32Array;
  private readonly churn: Float32Array;
  private readonly data: Uint8Array;
  private readonly patches: Patch[] = [];
  private cx = 0;
  private cz = 0;
  private wait = 0;
  private trail = 0;
  private stampIdx = 0;
  private quiet = true;

  constructor(opts: FoamFieldOptions = {}) {
    this.span = opts.span ?? 150;
    this.resolution = opts.resolution ?? 128;
    this.life = opts.life ?? 4.5;
    this.most = opts.patches ?? MAX_PATCHES;
    const n = this.resolution * this.resolution;
    this.foam = new Float32Array(n);
    this.churn = new Float32Array(n);
    this.data = new Uint8Array(n * 2);
    this.texture = new THREE.DataTexture(this.data, this.resolution, this.resolution, THREE.RGFormat);
    this.texture.name = 'sea: wakes';
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  /** Patches of foam still drifting. */
  get active(): number {
    return this.patches.length;
  }

  /** Foam at a point, 0 … 1. Zero outside the square. */
  at(x: number, z: number): number {
    if (Math.max(Math.abs(x - this.cx), Math.abs(z - this.cz)) > this.span / 2) return 0;
    return Math.min(1, this.foam[this.index(x, z)]);
  }

  private index(x: number, z: number): number {
    const n = this.resolution, cell = this.span / n;
    const i = ((Math.floor(x / cell) % n) + n) % n;
    const j = ((Math.floor(z / cell) % n) + n) % n;
    return j * n + i;
  }

  private add(p: Patch): void {
    if (this.patches.length >= this.most) this.patches.shift();
    this.patches.push(p);
  }

  /** Nothing drifts and the grid is clear: the water can skip the field. */
  get calm(): boolean {
    return this.quiet && this.patches.length === 0;
  }

  /** One patch of foam, as you say. */
  patch(p: FoamPatchInput): void {
    this.add({
      x: p.x, z: p.z, vx: p.vx ?? 0, vz: p.vz ?? 0, radius: p.radius, grow: p.grow ?? 0, age: 0,
      life: p.life ?? 1.5, strength: p.strength ?? 1, churn: p.churn ?? 0,
    });
  }

  /** A burst of foam: something hit the water. */
  splash(x: number, z: number, radius: number, strength = 1): void {
    this.add({ x, z, vx: 0, vz: 0, radius: radius * 0.6, grow: radius * 0.35, age: 0, life: 1.8 + radius * 0.25, strength, churn: strength });
  }

  /** The wake of a hull this step. Call it every frame; it spaces the foam by distance travelled. */
  wake(w: WakeInput, dt: number): void {
    const speed = Math.abs(w.speed);
    const thrust = THREE.MathUtils.clamp(w.thrust ?? speed / 8, 0, 1);
    this.trail += Math.max(speed, thrust * 2.5) * Math.min(dt, 0.1);
    if (this.trail < 0.78) return;
    this.trail = 0;
    this.stampIdx++;
    const j1 = Math.sin(this.stampIdx * 12.9898) * 0.5;
    const j2 = Math.cos(this.stampIdx * 78.233) * 0.5;
    const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
    const sx = fz, sz = -fx;
    const run = THREE.MathUtils.clamp(speed / 13, 0, 1);
    const stern = w.length * 0.48;
    if (thrust > 0.05 || speed > 1) {
      this.add({
        x: w.x - fx * stern + sx * j1 * 0.55, z: w.z - fz * stern + sz * j1 * 0.55,
        vx: -fx * thrust * 0.8 + sx * j2 * 0.45, vz: -fz * thrust * 0.8 + sz * j2 * 0.45,
        radius: w.beam * (0.38 + Math.abs(j2) * 0.18), grow: 0.48, age: 0,
        life: 2.2 + run * 4.4 + Math.abs(j1) * 1.1,
        strength: 0.38 + 0.58 * Math.max(run, thrust * 0.7), churn: 0.52 + run * 0.45,
      });
    }
    if (speed > 2.2) {
      for (const side of [-1, 1]) {
        const out = 0.85 + run * 2.4 + side * j1 * 0.25;
        this.add({
          x: w.x + fx * w.length * 0.18 + sx * side * w.beam * 0.55, z: w.z + fz * w.length * 0.18 + sz * side * w.beam * 0.55,
          vx: sx * side * out, vz: sz * side * out,
          radius: 0.52 + run * 0.48 + Math.abs(j1) * 0.2, grow: 0.22, age: 0,
          life: 1.5 + run * 3.8 + Math.abs(j2) * 0.8,
          strength: 0.28 + run * 0.62, churn: 0.12,
        });
      }
    }
  }

  /** Move the square to the focus, drift the patches and fade. Uploads at most 30 times a second, and not while calm. */
  update(dt: number, focusX: number, focusZ: number): void {
    this.wait += Math.min(0.2, Math.max(0, dt));
    if (this.wait < STEP) return;
    const step = this.wait;
    this.wait = 0;
    this.recentre(focusX, focusZ);
    if (this.quiet && !this.patches.length) return;

    const fade = Math.exp(-step / this.life), fadeChurn = Math.exp(-step / (this.life * 0.42));
    let most = 0;
    for (let i = 0; i < this.foam.length; i++) {
      const f = this.foam[i] * fade;
      this.foam[i] = f;
      this.churn[i] *= fadeChurn;
      if (f > most) most = f;
    }
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i];
      p.age += step;
      if (p.age >= p.life) {
        this.patches.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-step * 0.55);
      p.vx *= drag;
      p.vz *= drag;
      p.x += p.vx * step;
      p.z += p.vz * step;
      p.radius += p.grow * step;
      this.stamp(p, step);
    }
    this.quiet = most < 0.004;
    for (let i = 0; i < this.foam.length; i++) {
      const o = i * 2;
      this.data[o] = this.quiet ? 0 : Math.min(255, this.foam[i] * 255);
      this.data[o + 1] = this.quiet ? 0 : Math.min(255, this.churn[i] * 255);
    }
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  private stamp(p: Patch, dt: number): void {
    const cell = this.span / this.resolution;
    const half = this.span / 2 - cell;
    const r = Math.max(cell * 0.75, p.radius);
    const left = 1 - p.age / p.life;
    const rate = p.strength * left * dt * 5.5;
    const reach = Math.ceil(r / cell);
    const ci = Math.floor(p.x / cell), cj = Math.floor(p.z / cell);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const x = (ci + i + 0.5) * cell, z = (cj + j + 0.5) * cell;
        if (Math.abs(x - this.cx) > half || Math.abs(z - this.cz) > half) continue;
        const d = Math.hypot(x - p.x, z - p.z) / r;
        if (d >= 1) continue;
        const k = (1 - d * d) ** 2;
        const o = this.index(x, z);
        // Toward the patch's own level, never past it: standing still doesn't pile foam up without end.
        const level = p.strength * left * 1.15;
        if (this.foam[o] < level) this.foam[o] = Math.min(level, this.foam[o] + rate * k);
        const c = p.churn * left * k;
        if (this.churn[o] < c) this.churn[o] += (c - this.churn[o]) * Math.min(1, dt * 9);
      }
    }
  }

  /** Follow the focus by whole cells and wipe the rows and columns that wrapped round to new water. */
  private recentre(x: number, z: number): void {
    const n = this.resolution, cell = this.span / n;
    const nx = Math.round(x / cell) * cell, nz = Math.round(z / cell) * cell;
    if (nx === this.cx && nz === this.cz) return;
    const sx = Math.round((nx - this.cx) / cell), sz = Math.round((nz - this.cz) / cell);
    if (Math.abs(sx) >= n || Math.abs(sz) >= n) {
      this.foam.fill(0);
      this.churn.fill(0);
    } else {
      const wipe = (column: boolean, steps: number, centre: number): void => {
        // Cells between the old edge and the new one, in world cell numbers.
        const edge = Math.round(centre / cell) + (steps > 0 ? n / 2 : -n / 2);
        for (let s = 0; s < Math.abs(steps); s++) {
          const w = steps > 0 ? edge + s : edge - 1 - s;
          const k = ((w % n) + n) % n;
          for (let m = 0; m < n; m++) {
            const o = column ? m * n + k : k * n + m;
            this.foam[o] = 0;
            this.churn[o] = 0;
          }
        }
      };
      wipe(true, sx, this.cx);
      wipe(false, sz, this.cz);
    }
    this.cx = nx;
    this.cz = nz;
    this.centre.value.set(nx, nz);
    if (!this.quiet) this.texture.needsUpdate = true;
  }

  clear(): void {
    this.patches.length = 0;
    this.foam.fill(0);
    this.churn.fill(0);
    this.data.fill(0);
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
    this.quiet = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
