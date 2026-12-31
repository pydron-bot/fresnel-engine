import * as THREE from 'three/webgpu';
import { SeededRandom } from '../../src/core/random';
import type { GroundRect } from '../../src/world/knockables';
import type { BreachResult } from '../../src/world/breaches';

// One instanced draw per visible material. Each piece is modelled lying flat around its centre.
const parts = {
  Spall: { capacity: 18, roughness: 0.94, metalness: 0.02, floor: 0.19, bounce: 0.27, drag: 0.13 },
  SafetyGlass: { capacity: 28, roughness: 0.14, metalness: 0.25, floor: 0.019, bounce: 0.38, drag: 0.56 },
  TornSkin: { capacity: 8, roughness: 0.33, metalness: 0.54, floor: 0.145, bounce: 0.32, drag: 0.35 },
} as const;
type Kind = keyof typeof parts;
const kinds = Object.keys(parts) as Kind[];
const tick = 1 / 60;

class Piece {
  readonly p = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly angle = new THREE.Euler(0, 0, 0, 'YXZ');
  readonly scale = new THREE.Vector3();
  readonly color = new THREE.Color();
  life = 0;
  spin = 0;
  asleep = false;
}

class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly pieces: Piece[];
  cursor = 0;
  constructor(
    readonly kind: Kind,
    geometry: THREE.BufferGeometry,
    phone: boolean,
  ) {
    const spec = parts[kind],
      capacity = spec.capacity * (phone ? 1 : 3);
    const material = new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      roughness: spec.roughness,
      metalness: spec.metalness,
      // Opaque cut facets keep the shards depth-sorted in a single draw at night.
      emissive: kind === 'SafetyGlass' ? 0x356574 : 0x080808,
      emissiveIntensity: kind === 'SafetyGlass' ? 0.55 : 0.2,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = 'curbside-fracture-' + kind;
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.pieces = Array.from({ length: capacity }, () => new Piece());
  }
  take() {
    const piece = this.pieces[this.cursor];
    this.cursor = (this.cursor + 1) % this.pieces.length;
    return piece;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Presentation-only fragments. Existing breach scars, solid rubble, vehicle
 * damage and collisions retain ownership of the world simulation. */
export class CurbsideFracture {
  private readonly pools = new Map<Kind, Pool>();
  private readonly rand = new SeededRandom();
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly wallColor = new THREE.Color();
  private debt = 0;
  private disposed = false;
  private live = 0;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly phone: boolean,
    private readonly ground: (x: number, z: number) => number = () => 0,
  ) {}
  get ready() {
    return this.pools.size === kinds.length;
  }
  /** The pieces' meshes, to compile behind the loading screen. */
  get meshes(): THREE.Object3D[] {
    return [...this.pools.values()].map((p) => p.mesh);
  }
  get count() {
    return this.live;
  }
  /** A malformed or missing optional asset leaves the existing debris path untouched. */
  setParts(root: THREE.Object3D): boolean {
    if (this.disposed || this.ready) return false;
    const meshes = kinds.map((k) => root.getObjectByName(k) as THREE.Mesh | undefined);
    if (
      !meshes.every((m) => m?.isMesh && ['position', 'normal', 'color'].every((a) => m.geometry.hasAttribute(a)))
    )
      return false;
    for (const [i, k] of kinds.entries()) {
      const geo = meshes[i]!.geometry.clone();
      // Normalize GLB vertex color to Float32x3 so it shares one WebGPU pipeline with other vertex-colored instanced meshes.
      const colAttr = geo.getAttribute('color');
      if (colAttr && !(colAttr.array instanceof Float32Array && colAttr.itemSize === 3)) {
        const out = new Float32Array(colAttr.count * 3);
        for (let v = 0; v < colAttr.count; v++) {
          out[v * 3] = colAttr.getX(v);
          out[v * 3 + 1] = colAttr.getY(v);
          out[v * 3 + 2] = colAttr.getZ(v);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
      }
      const pool = new Pool(k, geo, this.phone);
      this.scene.add(pool.mesh);
      this.pools.set(k, pool);
    }
    return true;
  }

  private burst(
    kind: Kind,
    count: number,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    spread: number,
    energy: number,
    paint: number,
    seed: number,
  ) {
    const pool = this.pools.get(kind);
    if (!pool) return;
    const r = this.rand;
    r.setState(seed ^ Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663));
    const glass = kind === 'SafetyGlass',
      metal = kind === 'TornSkin';
    const heading = Math.atan2(dx, dz);
    const range = dx === 0 && dz === 0 ? Math.PI : 1.25;
    const n = this.phone ? count : Math.ceil(count * 1.8);
    for (let i = 0; i < n; i++) {
      const a = heading + r.range(-range, range);
      const speed = r.range(2, glass ? 10.8 : 7.4) * energy;
      const p = pool.take();
      if (p.life <= 0) this.live++;
      const lateral = r.range(-spread, spread);
      p.p.set(x + dx * 0.23 + dz * lateral, y + r.range(-0.35, 0.4), z + dz * 0.23 - dx * lateral);
      p.v.set(Math.sin(a) * speed, r.range(2, glass ? 6.4 : 5.8) * energy, Math.cos(a) * speed);
      p.angle.set(r.range(-1.5, 1.5), a, r.range(-1.4, 1.4));
      p.spin = r.range(5, glass ? 23 : 12) * (i % 2 ? 1 : -1);
      const size =
        (glass ? r.range(0.085, 0.29) : metal ? r.range(0.23, 0.58) : r.range(0.15, 0.42)) * Math.min(1, energy);
      p.scale.set(size, size * r.range(0.7, 1.1), size * r.range(0.64, 1.32));
      p.color.setHex(paint).multiplyScalar(r.range(0.7, 1.32));
      p.life = r.range(3.8, 6.2);
      p.asleep = false;
    }
  }
  wall(e: BreachResult, paint: number) {
    const { x, y, z, nx, nz } = e;
    const speed = 0.65 + e.strength * 0.5;
    const seed = Math.floor(e.seed * 0xffffffff);
    // Leave pale fracture surfaces exposed beneath the wall paint.
    const tint = this.wallColor.setHex(paint).lerp(concrete, 0.4).getHex();
    this.burst('Spall', 11, x, y, z, nx, nz, e.radius * 0.65, speed, tint, seed);
    this.burst('SafetyGlass', 13, x, y + 0.42, z, nx, nz, e.radius * 0.7, speed, 0xcafaff, seed ^ 381);
  }
  vehicle(x: number, y: number, z: number, paint: number) {
    this.burst('TornSkin', 5, x, y + 0.82, z, 0, 0, 0, 1.15, paint, 221);
    this.burst('SafetyGlass', 13, x, y + 1.26, z, 0, 0, 0, 1.2, 0xcaffff, 272);
  }
  knock(x: number, z: number, vx: number, vz: number, pole: boolean) {
    const speed = Math.hypot(vx, vz);
    if (speed < 1) return;
    const power = Math.min(0.94, 0.3 + speed / 36);
    const y = this.ground(x, z);
    this.burst('Spall', pole ? 5 : 3, x, y + 0.37, z, vx / speed, vz / speed, 0.18, power, 0xc2bdb0, 71);
    if (pole) this.burst('SafetyGlass', 8, x, y + 1.7, z, vx / speed, vz / speed, 0.16, power, 0xdeffff, 454);
  }
  /** Fallback for a preview in the open. No collision, score or damage changes. */
  preview(x: number, z: number, dirX: number, dirZ: number) {
    const y = this.ground(x, z);
    this.burst('Spall', 12, x, y + 1, z, dirX, dirZ, 1, 1, 0xe5b48b, 632);
    this.burst('SafetyGlass', 18, x, y + 1.4, z, dirX, dirZ, 1.2, 1, 0xceffff, 74);
    this.burst('TornSkin', 5, x, y + 0.8, z, dirX, dirZ, 0.8, 0.83, 0xff6928, 73);
  }
  frame(dt: number, view: GroundRect) {
    if (!this.live) return;
    this.debt += Math.min(0.15, Math.max(0, dt));
    const steps = Math.floor(this.debt / tick);
    this.debt -= steps * tick;
    for (const pool of this.pools.values()) {
      const spec = parts[pool.kind],
        mesh = pool.mesh;
      let drawn = 0;
      for (const p of pool.pieces) {
        if (p.life <= 0) continue;
        p.life -= steps * tick;
        if (p.life <= 0) {
          this.live--;
          continue;
        }
        const { p: pos, v, angle } = p;
        for (let k = 0; k < steps && !p.asleep; k++) {
          v.y -= 17 * tick;
          v.multiplyScalar(1 - spec.drag * tick);
          pos.addScaledVector(v, tick);
          angle.x += p.spin * tick;
          angle.z += p.spin * 0.61 * tick;
          angle.y += tick * 2;
          const floor = this.ground(pos.x, pos.z) + p.scale.y * spec.floor + 0.006;
          if (pos.y <= floor && v.y < 0) {
            pos.y = floor;
            v.y *= -spec.bounce;
            v.x *= 0.56;
            v.z *= 0.56;
            p.spin *= -0.6;
            if (v.y < 0.52) {
              angle.x = angle.z = 0;
              p.asleep = true;
            }
          }
        }
        if (pos.x < view.minX - 3 || pos.x > view.maxX + 3 || pos.z < view.minZ - 3 || pos.z > view.maxZ + 3)
          continue;
        this.rotation.setFromEuler(angle);
        this.size.copy(p.scale).multiplyScalar(Math.min(1, p.life * 2));
        this.matrix.compose(pos, this.rotation, this.size);
        mesh.setMatrixAt(drawn, this.matrix);
        mesh.setColorAt(drawn++, p.color);
      }
      mesh.visible = drawn > 0;
      mesh.count = drawn;
      if (drawn) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    }
  }
  clear() {
    this.debt = this.live = 0;
    for (const pool of this.pools.values()) {
      for (const p of pool.pieces) p.life = 0;
      pool.cursor = 0;
      pool.mesh.count = 0;
      pool.mesh.visible = false;
    }
  }
  dispose() {
    this.clear();
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
    this.disposed = true;
  }
}
const concrete = new THREE.Color(0xb9b6b2);
