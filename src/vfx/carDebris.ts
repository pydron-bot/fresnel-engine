/**
 * Fresnel Engine — `CarPartDebris` (`src/vfx/carDebris.ts`): the parts a blown-up car sheds, 1:1 with Original
 * Curbside's `render/fxDebris.ts` (`throwPart`, the shared debris physics) and `render/effects.ts` (what a blast
 * throws), drawn from `debris.glb` (`door`, `hood`, `bumper`, `wheel`, `panel_a/b/c`) in the exploding car's paint.
 *
 * Every part of the pack is merged into ONE geometry (each vertex tagged with its part and whether it takes the
 * paint) drawn by ONE instanced mesh: each instance shows only its own part (the others' vertices collapse to a
 * point in the vertex stage), so all the flying parts of any number of blasts cost one draw call (no shadow pass).
 * The pack is tiny (~260 triangles), so the collapsed parts cost next to nothing.
 *
 * Physics (struct-of-arrays, the original's): gravity 24 m/s², a bounce off the ground below −1.5 m/s at the part's
 * restitution with friction (0.6), sliding to a stop lying flat-ish, spin dying on the ground, and a shrink-out over
 * the last 15% of life.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, positionLocal, select, vec3, vec4, instanceColor, varying } from 'three/tsl';
import { CarPartMaterial } from '../assets/carShading';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The debris.glb models a blown-up car sheds (paint / trim / tyre, tinted with the car's paint). */
export const CAR_PARTS = ['door', 'hood', 'bumper', 'wheel', 'panel_a', 'panel_b', 'panel_c'] as const;
export type CarPartName = (typeof CAR_PARTS)[number];

/** Debris physics (original `fxDebris.ts`): gravity, m/s², and the floor a piece rests on, m. */
export const DEBRIS_GRAVITY = 24;
export const DEBRIS_FLOOR = 0.03;
/** Half the thickness a part lies at on the ground (its origin is its centre), m. */
export const PART_REST = 0.12;
/** A part's bounce (restitution). */
export const PART_BOUNCE = 0.32;

/**
 * One blast's parts (original `effects.ts`): `pieces` = max(4, round(12 / max(1, recentBooms × 0.6))); every
 * piece but each third is a car part (a run of different parts starting anywhere in the list), thrown from 0.8 m
 * out at 1.3 m up, outwards at 3..11 m/s and up at 6..15 m/s, living 6..10 s with spin up to 8 rad/s. The third
 * pieces are dark chunks (the caller's).
 */
export function blastPieces(recentBooms: number): number {
  return Math.max(4, Math.round(12 / Math.max(1, recentBooms * 0.6)));
}

export interface CarPartDebrisOptions {
  /** Pool size (the oldest is replaced when full). */
  capacity?: number;
  /** Ground height under a piece (default 0). */
  heightAt?: (x: number, z: number) => number;
  /** Random source (default Math.random). */
  rand?: () => number;
}

export class CarPartDebris {
  readonly mesh: THREE.InstancedMesh;
  readonly capacity: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly rx: Float32Array;
  private readonly ry: Float32Array;
  private readonly rz: Float32Array;
  private readonly wx: Float32Array;
  private readonly wy: Float32Array;
  private readonly wz: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly floor: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly part: Uint8Array;
  private readonly alive: Uint8Array;
  private readonly partAttr: THREE.InstancedBufferAttribute;
  private next = 0;
  private hasParts = false;
  private readonly heightAt: (x: number, z: number) => number;
  private readonly rand: () => number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(opts: CarPartDebrisOptions = {}) {
    const capacity = (this.capacity = Math.max(1, opts.capacity ?? 96));
    this.heightAt = opts.heightAt ?? (() => 0);
    this.rand = opts.rand ?? Math.random;
    const f = () => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.rx = f();
    this.ry = f();
    this.rz = f();
    this.wx = f();
    this.wy = f();
    this.wz = f();
    this.age = f();
    this.life = f();
    this.floor = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.part = new Uint8Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.partAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    const geo = placeholderGeometry();
    geo.setAttribute('aShowPart', this.partAttr);
    this.mesh = new THREE.InstancedMesh(geo, createCarPartMaterial(), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'fe-car-debris';
  }

  /** debris.glb is in: can it throw parts? */
  get ready(): boolean {
    return this.hasParts;
  }

  /**
   * Use a loaded `debris.glb` scene (one root per part, named as `CAR_PARTS`; its `paint` material takes the car's
   * paint, `trim` / `tyre` keep their own colour). Returns false if a part is missing.
   */
  setParts(gltfScene: THREE.Object3D): boolean {
    const geo = mergeCarParts(gltfScene);
    if (!geo) return false;
    geo.setAttribute('aShowPart', this.partAttr);
    const old = this.mesh.geometry;
    this.mesh.geometry = geo;
    old.dispose();
    this.hasParts = true;
    return true;
  }

  /** Live pieces. */
  get count(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) n += this.alive[i];
    return n;
  }

  /**
   * Throw one car part (`CAR_PARTS[part]`) in paint (r, g, b, linear) from (x, y, z) at (vx, vy, vz), living `life`
   * s with random spin up to `spin` rad/s (original `throwPart`). No-op until `setParts`.
   */
  throwPart(part: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, life: number, spin: number): void {
    if (!this.hasParts) return;
    const i = this.slot();
    const rand = this.rand;
    this.alive[i] = 1;
    this.part[i] = part % CAR_PARTS.length;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.rx[i] = rand() * 6.3;
    this.ry[i] = rand() * 6.3;
    this.rz[i] = rand() * 6.3;
    this.wx[i] = (rand() * 2 - 1) * spin;
    this.wy[i] = (rand() * 2 - 1) * spin;
    this.wz[i] = (rand() * 2 - 1) * spin;
    this.age[i] = 0;
    this.life[i] = life;
    this.floor[i] = this.heightAt(x, z);
    this.cr[i] = r;
    this.cg[i] = g;
    this.cb[i] = b;
  }

  /**
   * A car blew up at (x, z) in paint (r, g, b): its share of `pieces` (every one but each third) as a run of
   * different parts starting anywhere in the list (original `effects.ts` `explosion`). Returns the parts thrown.
   */
  burst(x: number, z: number, r: number, g: number, b: number, pieces: number): number {
    if (!this.hasParts) return 0;
    const rand = this.rand;
    let part = Math.floor(rand() * CAR_PARTS.length);
    let thrown = 0;
    for (let k = 0; k < pieces; k++) {
      const a = rand() * Math.PI * 2;
      const sp = 3 + rand() * 8;
      if (k % 3 === 2) continue;
      this.throwPart(part++ % CAR_PARTS.length, x + Math.cos(a) * 0.8, 1.3, z + Math.sin(a) * 0.8, Math.cos(a) * sp, 6 + rand() * 9, Math.sin(a) * sp, r, g, b, 6 + rand() * 4, 8);
      thrown++;
    }
    return thrown;
  }

  /** A free slot (or the oldest-placed one when the pool is full). */
  private slot(): number {
    let i = -1;
    for (let k = 0; k < this.capacity; k++) {
      const j = (this.next + k) % this.capacity;
      if (!this.alive[j]) {
        i = j;
        break;
      }
    }
    if (i < 0) i = this.next;
    this.next = (i + 1) % this.capacity;
    return i;
  }

  /** Step the physics and write the live parts into the instance buffers (one draw). */
  update(dt: number): void {
    let n = 0;
    const mesh = this.mesh;
    const col = mesh.instanceColor!.array as Float32Array;
    const sel = this.partAttr.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      if (dt > 0) this.stepOne(i, dt);
      if (!this.alive[i]) continue;
      this.pose(i);
      mesh.setMatrixAt(n, this.m);
      col[n * 3] = this.cr[i];
      col[n * 3 + 1] = this.cg[i];
      col[n * 3 + 2] = this.cb[i];
      sel[n] = this.part[i];
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      const c = mesh.instanceColor!;
      c.clearUpdateRanges();
      c.addUpdateRange(0, n * 3);
      c.needsUpdate = true;
      this.partAttr.clearUpdateRanges();
      this.partAttr.addUpdateRange(0, n);
      this.partAttr.needsUpdate = true;
    }
  }

  /** Piece i's transform (unit scale: the models are car-sized), shrinking out over the last 15% of its life. */
  private pose(i: number): void {
    const t = this.age[i] / this.life[i];
    const shrink = t > 0.85 ? (1 - t) / 0.15 : 1;
    this.e.set(this.rx[i], this.ry[i], this.rz[i]);
    this.q.setFromEuler(this.e);
    this.p.set(this.px[i], this.py[i], this.pz[i]);
    this.s.set(shrink, shrink, shrink);
    this.m.compose(this.p, this.q, this.s);
  }

  private stepOne(i: number, dt: number): void {
    const age = this.age[i] + dt;
    if (age >= this.life[i]) {
      this.alive[i] = 0;
      return;
    }
    this.age[i] = age;
    this.vy[i] -= DEBRIS_GRAVITY * dt;
    this.px[i] += this.vx[i] * dt;
    this.py[i] += this.vy[i] * dt;
    this.pz[i] += this.vz[i] * dt;
    const rest = this.floor[i] + DEBRIS_FLOOR + PART_REST;
    if (this.py[i] < rest) {
      this.py[i] = rest;
      if (this.vy[i] < -1.5) {
        this.vy[i] = -this.vy[i] * PART_BOUNCE;
        this.vx[i] *= 0.6;
        this.vz[i] *= 0.6;
        this.wx[i] *= 0.6;
        this.wy[i] *= 0.6;
        this.wz[i] *= 0.6;
      } else {
        // Sliding to a stop, lying flat-ish.
        this.vy[i] = 0;
        const k = Math.exp(-6 * dt);
        this.vx[i] *= k;
        this.vz[i] *= k;
        this.wx[i] *= k;
        this.wy[i] *= k;
        this.wz[i] *= k;
        this.rx[i] *= k;
        this.rz[i] *= k;
      }
    }
    this.rx[i] += this.wx[i] * dt;
    this.ry[i] += this.wy[i] * dt;
    this.rz[i] += this.wz[i] * dt;
  }

  clear(): void {
    this.alive.fill(0);
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Until debris.glb is in: one small box tagged as part 0, paint (never shown: nothing is thrown before). */
function placeholderGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.6, 0.06, 0.4);
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  g.setAttribute('aPartTag', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  return g;
}

/**
 * Merge a debris.glb scene's parts (each root's meshes, in its own frame: the root's translation dropped, so its
 * origin is its centre) into one geometry with `aPartTag` = (r, g, b, part) per vertex: the material's colour, or
 * r = −1 where the car's paint goes (`paint` material). Null if a part is missing.
 */
export function mergeCarParts(scene: THREE.Object3D): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (let id = 0; id < CAR_PARTS.length; id++) {
    const root = scene.getObjectByName(CAR_PARTS[id]);
    if (!root) return null;
    const saved = root.position.clone();
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.geometry;
      const g = (src.index ? src.toNonIndexed() : src.clone()) as THREE.BufferGeometry;
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const paint = mat?.name === 'paint';
      const c = mat?.color ?? new THREE.Color(0.5, 0.5, 0.5);
      const n = g.getAttribute('position').count;
      const tag = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) tag.set([paint ? -1 : c.r, c.g, c.b, id], i * 4);
      g.setAttribute('aPartTag', new THREE.BufferAttribute(tag, 4));
      parts.push(g);
    });
    root.position.copy(saved);
    root.updateMatrixWorld(true);
  }
  if (parts.length === 0) return null;
  const merged = mergeAll(parts);
  for (const p of parts) p.dispose();
  return merged;
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const tag = new Float32Array(total * 4);
  let o = 0;
  for (const p of parts) {
    const n = p.getAttribute('position').count;
    pos.set((p.getAttribute('position') as THREE.BufferAttribute).array as Float32Array, o * 3);
    nrm.set((p.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array, o * 3);
    tag.set((p.getAttribute('aPartTag') as THREE.BufferAttribute).array as Float32Array, o * 4);
    o += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aPartTag', new THREE.BufferAttribute(tag, 4));
  g.computeBoundingSphere();
  return g;
}

/**
 * The parts' node material: each instance shows only its part (`aShowPart`; the rest collapse to the origin, a
 * point), paint surfaces in the instance's colour (the car's paint), trim and tyres in their own.
 */
export function createCarPartMaterial(): THREE.MeshStandardNodeMaterial {
  // CarPartMaterial: the instance colour is read explicitly (paint only), not multiplied over trim and tyres.
  const mat = new CarPartMaterial({ roughness: 0.55, metalness: 0.15 });
  mat.name = 'fe-car-debris';
  const tag: N = attribute('aPartTag', 'vec4');
  const show: N = attribute('aShowPart', 'float');
  const mine = tag.w.sub(show).abs().lessThan(0.5);
  mat.positionNode = select(mine, positionLocal, vec3(0));
  const t: N = varying(tag, 'vDebrisTag');
  mat.colorNode = vec4(select(t.x.lessThan(0), instanceColor, t.xyz), float(1));
  return mat;
}
