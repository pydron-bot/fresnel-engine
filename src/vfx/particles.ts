/**
 * Pooled GPU-Instanced Particle & VFX System (`ParticleSystem`) for Fresnel Engine:
 *  - Renders hundreds of live particles in at most 2 draw calls (1 soft-alpha + 1 additive-glow)
 *  - Zero per-frame object allocations; supports gravity, drag, size & color interpolation
 *  - Built-in convenience presets for tire smoke, nitro flames, sparks, water spray & checkpoint bursts
 */
import * as THREE from 'three';

export interface ParticleEmitOptions {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  gravity?: number;
  drag?: number;
  life?: number;
  sizeStart?: number;
  sizeEnd?: number;
  colorStart?: number;
  colorEnd?: number;
  additive?: boolean;
}

export interface ParticleBurstOptions {
  x: number;
  y: number;
  z: number;
  count: number;
  speedMin?: number;
  speedMax?: number;
  upBias?: number;
  gravity?: number;
  drag?: number;
  lifeMin?: number;
  lifeMax?: number;
  sizeStart?: number;
  sizeEnd?: number;
  colorStart?: number;
  colorEnd?: number;
  additive?: boolean;
}

interface Slot {
  alive: boolean;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  gravity: number;
  drag: number;
  sizeStart: number;
  sizeEnd: number;
  r0: number; g0: number; b0: number;
  r1: number; g1: number; b1: number;
}

class ParticleBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: Slot[];
  private cursor = 0;
  private active = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();

  constructor(maxCount: number, additive: boolean) {
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: additive ? 0.92 : 0.62,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    this.slots = Array.from({ length: maxCount }, () => ({
      alive: false, age: 0, life: 1,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      gravity: 0, drag: 1, sizeStart: 0.2, sizeEnd: 0.5,
      r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1,
    }));
  }

  emit(o: ParticleEmitOptions): void {
    const n = this.slots.length;
    let idx = this.cursor;
    for (let i = 0; i < n; i++) {
      const k = (this.cursor + i) % n;
      if (!this.slots[k].alive) { idx = k; break; }
    }
    this.cursor = (idx + 1) % n;
    const s = this.slots[idx];
    s.alive = true;
    s.age = 0;
    s.life = Math.max(0.04, o.life ?? 0.6);
    s.x = o.x; s.y = o.y; s.z = o.z;
    s.vx = o.vx ?? 0; s.vy = o.vy ?? 0; s.vz = o.vz ?? 0;
    s.gravity = o.gravity ?? -9.8;
    s.drag = o.drag ?? 1.5;
    s.sizeStart = o.sizeStart ?? 0.22;
    s.sizeEnd = o.sizeEnd ?? 0.02;
    this.col.setHex(o.colorStart ?? 0xffffff);
    s.r0 = this.col.r; s.g0 = this.col.g; s.b0 = this.col.b;
    this.col.setHex(o.colorEnd ?? o.colorStart ?? 0xffffff);
    s.r1 = this.col.r; s.g1 = this.col.g; s.b1 = this.col.b;
  }

  update(dt: number, windX = 0, windZ = 0): number {
    let drawn = 0;
    const dampBase = Math.max(0.001, dt);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        continue;
      }
      const damp = Math.exp(-s.drag * dampBase);
      s.vx = (s.vx + windX * dt * 0.45) * damp;
      s.vy = (s.vy + s.gravity * dt) * damp;
      s.vz = (s.vz + windZ * dt * 0.45) * damp;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const t = s.age / s.life;
      const sz = Math.max(0.005, s.sizeStart + (s.sizeEnd - s.sizeStart) * t);
      const fade = 1 - t * t;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.scale.setScalar(sz);
      this.dummy.rotation.set(s.age * 2.1 + i, s.age * 1.4, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(drawn, this.dummy.matrix);
      this.col.setRGB(
        (s.r0 + (s.r1 - s.r0) * t) * fade,
        (s.g0 + (s.g1 - s.g0) * t) * fade,
        (s.b0 + (s.b1 - s.b0) * t) * fade,
      );
      this.mesh.setColorAt(drawn, this.col);
      drawn++;
    }
    this.active = drawn;
    this.mesh.count = drawn;
    if (drawn > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    return drawn;
  }

  get activeCount(): number {
    return this.active;
  }

  clear(): void {
    for (const s of this.slots) s.alive = false;
    this.active = 0;
    this.mesh.count = 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class ParticleSystem {
  private readonly softBatch: ParticleBatch;
  private readonly glowBatch: ParticleBatch;

  constructor(scene: THREE.Scene, maxSoft = 512, maxGlow = 512) {
    this.softBatch = new ParticleBatch(maxSoft, false);
    this.glowBatch = new ParticleBatch(maxGlow, true);
    scene.add(this.softBatch.mesh, this.glowBatch.mesh);
  }

  emit(opts: ParticleEmitOptions): void {
    if (opts.additive) this.glowBatch.emit(opts);
    else this.softBatch.emit(opts);
  }

  burst(opts: ParticleBurstOptions): void {
    const sMin = opts.speedMin ?? 2.0;
    const sMax = opts.speedMax ?? 7.5;
    const lMin = opts.lifeMin ?? 0.35;
    const lMax = opts.lifeMax ?? 0.85;
    const up = opts.upBias ?? 2.5;
    for (let i = 0; i < opts.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.25) * 1.1;
      const spd = sMin + Math.random() * (sMax - sMin);
      this.emit({
        x: opts.x,
        y: opts.y,
        z: opts.z,
        vx: Math.cos(a) * Math.cos(elev) * spd,
        vy: Math.sin(elev) * spd + up,
        vz: Math.sin(a) * Math.cos(elev) * spd,
        gravity: opts.gravity ?? -11.5,
        drag: opts.drag ?? 1.8,
        life: lMin + Math.random() * (lMax - lMin),
        sizeStart: opts.sizeStart ?? 0.24,
        sizeEnd: opts.sizeEnd ?? 0.02,
        colorStart: opts.colorStart ?? 0xffc857,
        colorEnd: opts.colorEnd ?? 0xff4518,
        additive: opts.additive ?? true,
      });
    }
  }

  emitTireSmoke(x: number, y: number, z: number, vx = 0, vz = 0, dark = false): void {
    this.emit({
      x: x + (Math.random() - 0.5) * 0.25,
      y: y + 0.14,
      z: z + (Math.random() - 0.5) * 0.25,
      vx: vx * 0.15 + (Math.random() - 0.5) * 1.1,
      vy: 0.7 + Math.random() * 0.9,
      vz: vz * 0.15 + (Math.random() - 0.5) * 1.1,
      gravity: 0.35,
      drag: 2.2,
      life: 0.55 + Math.random() * 0.35,
      sizeStart: 0.26,
      sizeEnd: 0.85,
      colorStart: dark ? 0x6b675f : 0xc8c0b4,
      colorEnd: dark ? 0x3b3a38 : 0x8f8a82,
      additive: false,
    });
  }

  emitNitroFlame(x: number, y: number, z: number, backDirX: number, backDirZ: number): void {
    this.emit({
      x: x + (Math.random() - 0.5) * 0.12,
      y: y + (Math.random() - 0.5) * 0.08,
      z: z + (Math.random() - 0.5) * 0.12,
      vx: backDirX * (6 + Math.random() * 4) + (Math.random() - 0.5) * 0.6,
      vy: (Math.random() - 0.3) * 0.6,
      vz: backDirZ * (6 + Math.random() * 4) + (Math.random() - 0.5) * 0.6,
      gravity: 0.8,
      drag: 3.5,
      life: 0.14 + Math.random() * 0.10,
      sizeStart: 0.28,
      sizeEnd: 0.04,
      colorStart: 0x5ce1ff,
      colorEnd: 0xff6a1a,
      additive: true,
    });
  }

  emitWaterSpray(x: number, y: number, z: number, vx = 0, vz = 0): void {
    this.emit({
      x: x + (Math.random() - 0.5) * 0.5,
      y: y + 0.12,
      z: z + (Math.random() - 0.5) * 0.5,
      vx: vx * 0.25 + (Math.random() - 0.5) * 2.2,
      vy: 1.2 + Math.random() * 1.6,
      vz: vz * 0.25 + (Math.random() - 0.5) * 2.2,
      gravity: -6.5,
      drag: 1.4,
      life: 0.45 + Math.random() * 0.28,
      sizeStart: 0.22,
      sizeEnd: 0.55,
      colorStart: 0xdff5ff,
      colorEnd: 0x8bc9e0,
      additive: false,
    });
  }

  update(dt: number, windX = 0, windZ = 0): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.softBatch.update(safeDt, windX, windZ);
    this.glowBatch.update(safeDt, windX, windZ);
  }

  get activeCount(): number {
    return this.softBatch.activeCount + this.glowBatch.activeCount;
  }

  clear(): void {
    this.softBatch.clear();
    this.glowBatch.clear();
  }

  dispose(): void {
    this.softBatch.dispose();
    this.glowBatch.dispose();
  }
}
