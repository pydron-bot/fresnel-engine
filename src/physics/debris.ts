/**
 * Pooled GPU-Instanced 3D Rigid-Body Debris System (`DebrisSystem`) for Fresnel Engine (`v2.9.0`):
 *  - Simulates up to `maxChunks` (default 256) tumbling 3D debris chunks in **1 single instanced draw call**!
 *  - Includes gravity, heightfield ground bounce with restitution & sliding friction, `CollisionWorld` wall rebound,
 *    angular velocity integration, radial explosion bursts (`spawnExplosion`), and smooth shrink-out on expiry.
 */
import * as THREE from 'three/webgpu';
import type { CollisionWorld, ResolveResult } from '../physics/collision';

/** Minimal random source (`Math.random`-compatible); pass a `SeededRandom` for reproducible bursts. */
export interface DebrisRandomSource {
  next(): number;
}

const MATH_RANDOM: DebrisRandomSource = { next: () => Math.random() };
/** Normal restitution & tangential friction when a chunk rebounds off a `CollisionWorld` wall. */
const WALL_RESTITUTION = 0.45;
const WALL_FRICTION = 0.8;

export interface DebrisBurstOptions {
  x: number;
  y: number;
  z: number;
  count?: number;
  speedMin?: number;
  speedMax?: number;
  upBias?: number;
  sizeMin?: number;
  sizeMax?: number;
  color?: THREE.ColorRepresentation;
  lifeMin?: number;
  lifeMax?: number;
}

interface Chunk {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  sx: number;
  sy: number;
  sz: number;
  age: number;
  life: number;
}

export class DebrisSystem {
  readonly mesh: THREE.InstancedMesh;
  private readonly maxChunks: number;
  private readonly chunks: Chunk[];
  private readonly heightAt: (x: number, z: number) => number;
  private readonly rng: DebrisRandomSource;
  private cursor = 0;
  private readonly resolveScratch: ResolveResult = {
    x: 0, z: 0, hit: false, normalX: 0, normalZ: 0, penetration: 0, hitId: null, hitTag: null,
  };

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpCol = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    opts: { maxChunks?: number; heightAt?: (x: number, z: number) => number; rng?: DebrisRandomSource } = {},
  ) {
    this.maxChunks = Math.max(16, opts.maxChunks ?? 256);
    this.heightAt = opts.heightAt ?? (() => 0);
    this.rng = opts.rng ?? MATH_RANDOM;
    this.chunks = Array.from({ length: this.maxChunks }, () => ({
      alive: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      avx: 0, avy: 0, avz: 0,
      sx: 0.2, sy: 0.2, sz: 0.2,
      age: 0, life: 1,
    }));

    const geo = new THREE.DodecahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0.24 });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxChunks);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'fresnel-debris';

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxChunks; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this.tmpCol.setHex(0x888888));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  get activeCount(): number {
    let n = 0;
    for (const c of this.chunks) if (c.alive) n++;
    return n;
  }

  /** Launch a radial burst of tumbling 3D shrapnel / concrete / chitin / metal shards. */
  spawnExplosion(opts: DebrisBurstOptions): void {
    const count = opts.count ?? 14;
    const sMin = opts.speedMin ?? 3.5;
    const sMax = opts.speedMax ?? 10.5;
    const up = opts.upBias ?? 5.5;
    const szMin = opts.sizeMin ?? 0.14;
    const szMax = opts.sizeMax ?? 0.42;
    const lMin = opts.lifeMin ?? 3.5;
    const lMax = opts.lifeMax ?? 6.5;
    const rng = this.rng;
    const rnd = () => rng.next();

    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxChunks;
      const c = this.chunks[idx];
      const ang = rnd() * Math.PI * 2;
      const spd = sMin + rnd() * (sMax - sMin);
      c.alive = true;
      c.x = opts.x + (rnd() - 0.5) * 0.4;
      c.y = opts.y + rnd() * 0.35;
      c.z = opts.z + (rnd() - 0.5) * 0.4;
      c.vx = Math.cos(ang) * spd;
      c.vy = up * (0.45 + rnd() * 0.85);
      c.vz = Math.sin(ang) * spd;
      c.rx = rnd() * Math.PI * 2;
      c.ry = rnd() * Math.PI * 2;
      c.rz = rnd() * Math.PI * 2;
      c.avx = (rnd() - 0.5) * 14;
      c.avy = (rnd() - 0.5) * 14;
      c.avz = (rnd() - 0.5) * 14;
      const baseSz = szMin + rnd() * (szMax - szMin);
      c.sx = baseSz * (0.7 + rnd() * 0.7);
      c.sy = baseSz * (0.5 + rnd() * 0.6);
      c.sz = baseSz * (0.7 + rnd() * 0.7);
      c.age = 0;
      c.life = lMin + rnd() * (lMax - lMin);

      this.tmpCol.set(opts.color ?? 0x77808a);
      this.tmpCol.offsetHSL(0, 0, (rnd() - 0.5) * 0.14);
      this.mesh.setColorAt(idx, this.tmpCol);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /**
   * One chunk thrown from (x, y, z) at (vx, vy, vz), tumbling, of size (sx, sy, sz) m in linear colour `rgb`, for
   * `lifeMin`..`lifeMax` s (the original Curbside `DebrisPool.throw`: a wall breach's chips).
   */
  throwChunk(
    x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number,
    rgb: { r: number; g: number; b: number }, lifeMin: number, lifeMax: number,
  ): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxChunks;
    const c = this.chunks[idx];
    const rnd = () => this.rng.next();
    c.alive = true;
    c.x = x;
    c.y = y;
    c.z = z;
    c.vx = vx;
    c.vy = vy;
    c.vz = vz;
    c.rx = rnd() * Math.PI * 2;
    c.ry = rnd() * Math.PI * 2;
    c.rz = rnd() * Math.PI * 2;
    c.avx = (rnd() - 0.5) * 14;
    c.avy = (rnd() - 0.5) * 14;
    c.avz = (rnd() - 0.5) * 14;
    c.sx = sx;
    c.sy = sy;
    c.sz = sz;
    c.age = 0;
    c.life = lifeMin + rnd() * (lifeMax - lifeMin);
    this.mesh.setColorAt(idx, this.tmpCol.setRGB(rgb.r, rgb.g, rgb.b));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number, collision?: CollisionWorld): void {
    let dirty = false;
    const gravity = 20.0;
    for (let i = 0; i < this.maxChunks; i++) {
      const c = this.chunks[i];
      if (!c.alive) continue;
      dirty = true;
      c.age += dt;
      if (c.age >= c.life) {
        c.alive = false;
        this.tmpMat.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.tmpMat);
        continue;
      }

      c.vy -= gravity * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;

      if (collision) {
        const hit = collision.resolveCircle(c.x, c.z, c.sx * 0.5, undefined, this.resolveScratch);
        if (hit.hit) {
          c.x = hit.x;
          c.z = hit.z;
          // Reflect about the contact normal: bounce the normal component, keep (rubbed) tangential slide
          const vn = c.vx * hit.normalX + c.vz * hit.normalZ;
          if (vn < 0) {
            const tx = c.vx - vn * hit.normalX;
            const tz = c.vz - vn * hit.normalZ;
            c.vx = tx * WALL_FRICTION - vn * WALL_RESTITUTION * hit.normalX;
            c.vz = tz * WALL_FRICTION - vn * WALL_RESTITUTION * hit.normalZ;
          }
        }
      }

      const ground = this.heightAt(c.x, c.z) + c.sy * 0.35;
      if (c.y <= ground) {
        c.y = ground;
        if (Math.abs(c.vy) > 1.2) {
          c.vy = -c.vy * 0.38;
          c.vx *= 0.72;
          c.vz *= 0.72;
          c.avx *= 0.65;
          c.avy *= 0.65;
          c.avz *= 0.65;
        } else {
          c.vy = 0;
          c.vx *= Math.max(0, 1 - dt * 8);
          c.vz *= Math.max(0, 1 - dt * 8);
          c.avx *= Math.max(0, 1 - dt * 10);
          c.avy *= Math.max(0, 1 - dt * 10);
          c.avz *= Math.max(0, 1 - dt * 10);
        }
      }

      c.rx += c.avx * dt;
      c.ry += c.avy * dt;
      c.rz += c.avz * dt;

      const fade = c.life - c.age < 0.8 ? Math.max(0, (c.life - c.age) / 0.8) : 1;
      this.tmpPos.set(c.x, c.y, c.z);
      this.tmpEuler.set(c.rx, c.ry, c.rz);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(c.sx * fade, c.sy * fade, c.sz * fade);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMat);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
