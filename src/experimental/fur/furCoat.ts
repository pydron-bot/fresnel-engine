import {
  BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InstancedBufferAttribute, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Quaternion, Ray, Sphere, Vector2, Vector3,
  type BufferGeometry, type Camera, type Material, type NodeMaterial, type SkinnedMesh, type WebGPURenderer,
} from 'three/webgpu';
import { max, min } from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import { BrushField } from './brush';
import { FUR_LOOKS, furDetail, furLimitsFor, mixLooks, readyLook, type FurDetail, type FurLimits, type FurLook, type FurLookName, type ReadyLook } from './coat';
import { dropMaterial, shellMaterial, skinMaterial, strandMaterial } from './materials';
import { growRoots, type FurRoots } from './roots';
import { furSkin, furUniforms, type F, type FurUniforms } from './strand';

/** Strands that throw shadows live on this layer: `light.shadow.camera.layers.enable(FUR_SHADOW_LAYER)` makes them count. */
export const FUR_SHADOW_LAYER = 11;

/** The groom at one point of the mesh. */
export interface FurAt {
  /** Which way the fur lies, in the mesh's space. It is laid onto the surface for you. */
  way: Vector3;
  /** 0 stands, 1 lies flat (default 0.7). */
  flat: number;
  /** Metres (default 0.03). 0 is bare. */
  length: number;
  /** How much of the coat's light and dark tone it has (default 0). */
  light: number;
  dark: number;
  /** How thick it stands, 0 to 1 (default 1). */
  thick: number;
  /** How much light reaches the place, 0 to 1 (default 1). Above 1 the skin is thin and light shines through it: an ear is 2. */
  open: number;
}
export type FurGroom = (point: Vector3, normal: Vector3, out: FurAt, index: number) => void;

export interface FurCoatOptions {
  /**
   * How the fur lies. Left out, the geometry must bring it along: `furComb` (way × flat, length) and `furTone` (light, dark,
   * thick, open), four numbers for each point.
   */
  groom?: FurGroom;
  /** One of {@link FUR_LOOKS}, or your own (default 'fox'). */
  coat?: FurLookName | FurLook;
  tier?: QualityTier;
  /** Instead of what the tier gives. With `strands` alone there is no undercoat besides. */
  limits?: Partial<FurLimits>;
  /** Up to this distance, metres, every strand is drawn (default 2.2). */
  near?: number;
  seed?: number;
}

export interface FurHit {
  point: Vector3;
  normal: Vector3;
  distance: number;
}

/**
 * Fur on a mesh or a skinned mesh: strands that bend under a brush, blow in the wind, lag behind when the animal moves, and
 * clump when they are wet. On phones, layers with strands along the edge, from the same groom.
 *
 *   const fur = new FurCoat(fox, { coat: 'fox', tier });
 *   // each frame, after the animation:
 *   fur.update(dt, camera, renderer);
 *   // a finger:
 *   const hit = fur.hit(raycaster.ray);
 *   if (hit) fur.brush(hit.point, moved, { radius: 0.03 });
 *
 * It takes over the mesh's material (the skin under the fur) and adds its own meshes as children. Everything is made in the
 * constructor; warm it up with the scene (hidden parts too: the drops) and nothing compiles later, whatever the coat, the wind or the water.
 */
export class FurCoat {
  readonly limits: FurLimits;
  readonly roots: FurRoots;
  readonly field: BrushField;
  /** Wind in the world: its direction, and as its length how strong (1 is a fresh breeze). */
  readonly wind = new Vector3();
  /** Which way things hang, in the world. */
  readonly down = new Vector3(0, -1, 0);
  /** 0 dry, 1 dripping. */
  wet = 0;
  near: number;
  /** Set by hand to keep a level: `{ strands: 1, shells: 0, skin: 0 }`; null (default) follows the distance. */
  detail: FurDetail | null = null;
  private readonly level: FurDetail = { strands: 1, shells: 0, skin: 0 };
  readonly strands: Mesh | null = null;
  readonly undercoat: Mesh | null = null;
  readonly shells: Mesh | null = null;
  readonly drops: Mesh | null = null;
  private readonly shadows: Mesh | null = null;
  private readonly u: FurUniforms;
  private readonly look: ReadyLook;
  private readonly from: ReadyLook;
  private to: ReadyLook;
  private growing = 1;
  private growTime = 1;
  private now = 0;
  private readonly before: Material | Material[];
  private readonly skeleton: SkinnedMesh['skeleton'] | null;
  /** Speed of each number of the lagging matrices. */
  private readonly speed: Float32Array;
  private started = false;
  /** The mesh's points in the world, moved by the bones; worked out only in frames that ask for them. */
  private readonly posed: Float32Array;
  private readonly turned: Float32Array;
  private posedAt = -1;
  /** All that is drawn of it, in the mesh's space, and its radius at rest. */
  private readonly bound = new Sphere();
  private readonly reach: number;
  private readonly m = new Matrix4();
  private readonly back = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly size = new Vector2();
  private readonly result: FurHit = { point: new Vector3(), normal: new Vector3(), distance: 0 };
  private readonly left: [number, number, number] = [0, 0, 0];

  constructor(readonly mesh: Mesh | SkinnedMesh, o: FurCoatOptions = {}) {
    const { coat = 'fox', tier = 'high', near = 2.2, seed = 1 } = o, g = mesh.geometry as BufferGeometry;
    this.limits = { ...furLimitsFor(tier), ...(o.limits?.strands === undefined ? {} : { under: 0 }), ...o.limits };
    this.near = near;
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
    if (o.groom) comb(g, o.groom);
    const combed = g.getAttribute('furComb') as BufferAttribute | undefined, tone = g.getAttribute('furTone') as BufferAttribute | undefined;
    if (!combed || !tone) throw TypeError('FurCoat: give a groom, or a geometry with furComb and furTone');
    const skinned = (mesh as SkinnedMesh).isSkinnedMesh === true, skeleton = this.skeleton = skinned ? (mesh as SkinnedMesh).skeleton : null;
    const { strands, segments, under, shells, shadow, drops } = this.limits, points = g.getAttribute('position').count;
    const roots = this.roots = growRoots({
      position: g.getAttribute('position').array, normal: g.getAttribute('normal').array, index: g.index!.array, comb: combed.array, tone: tone.array,
      ...(skinned ? { skinIndex: g.getAttribute('skinIndex').array, skinWeight: g.getAttribute('skinWeight').array } : {}),
    }, strands + under, { seed });
    // Two matrices for each bone in one uniform buffer; WebGL 2 promises 16 KB of it.
    if (skeleton && skeleton.bones.length > 128) throw RangeError(`${skeleton.bones.length} bones: at most 128`);
    this.look = readyLook(typeof coat === 'string' ? FUR_LOOKS[coat] : coat);
    this.from = readyLook(typeof coat === 'string' ? FUR_LOOKS[coat] : coat);
    this.to = this.from;
    const bones = skeleton ? skeleton.bones.length : 1, u = this.u = furUniforms(this.look, bones), skin = furSkin(u), field = this.field = new BrushField(points);
    this.speed = new Float32Array(bones * 16);
    this.posed = new Float32Array(points * 3);
    this.turned = new Float32Array(points * 3);
    for (let i = 0; i < bones * 2; i++) for (let k = 0; k < 4; k++) u.bones.data[i * 16 + k * 5] = 1;

    this.before = mesh.material;
    mesh.material = skinMaterial(field, u, skin, skinned);
    const guards = Math.min(roots.count, strands), fine = roots.count - guards, buffers = strandBuffers(roots, 0, guards);
    const bound = this.bound;
    g.computeBoundingSphere();
    bound.copy(g.boundingSphere!);
    bound.radius = this.reach = bound.radius * 1.15 + roots.longest * 2;
    const add = (geometry: InstancedBufferGeometry, material: NodeMaterial, order: number): Mesh => {
      geometry.boundingSphere = bound;
      const it = new Mesh(geometry, material);
      it.name = material.name;
      it.renderOrder = order;
      it.receiveShadow = true;
      mesh.add(it);
      return it;
    };
    if (roots.count) {
      // How many of all are undercoat is the coat's own: the fine strands take it on first, the others what is left.
      const share = fine / roots.count, more = fine ? (s: F): F => max(s.sub(share), 0).div(Math.max(1e-3, 1 - share)) : undefined;
      this.strands = add(ribbon(segments, buffers, guards), strandMaterial(field, u, skin, skinned, roots.longest, roots.reach, { rim: shells > 0, count: guards, under: more }), 1);
      if (fine) this.undercoat = add(ribbon(3, strandBuffers(roots, guards, fine), fine), strandMaterial(field, u, skin, skinned, roots.longest, roots.reach, { count: fine, under: (s) => min(s.div(share), 1), curls: 0.3 }), 1);
      if (shadow) {
        this.shadows = add(ribbon(3, buffers, Math.min(shadow, guards)), strandMaterial(field, u, skin, skinned, roots.longest, roots.reach, { shadow: true, count: guards }), 0);
        this.shadows.castShadow = true;
        this.shadows.layers.set(FUR_SHADOW_LAYER);
      }
      if (drops) {
        this.drops = add(quad(buffers, Math.min(drops, guards)), dropMaterial(field, u, skin, skinned, roots.longest, roots.reach), 3);
        this.drops.visible = false;
      }
    }
    if (shells) {
      const layers = new InstancedBufferGeometry();
      layers.setIndex(g.index);
      for (const name of ['position', 'normal', 'furComb', 'furTone', ...(skinned ? ['skinIndex', 'skinWeight'] : [])]) layers.setAttribute(name, g.getAttribute(name) as BufferAttribute);
      layers.instanceCount = shells;
      this.shells = add(layers, shellMaterial(field, u, skin, skinned, shells), 0);
      u.layers.value = 1;
    }
  }

  /** Grow another coat, over so many seconds (0: at once). */
  grow(coat: FurLookName | FurLook, seconds = 1.4): void {
    // From what it is now, wherever it had got to.
    mixLooks(this.look, this.look, 0, this.from);
    this.to = readyLook(typeof coat === 'string' ? FUR_LOOKS[coat] : coat);
    this.growing = 0;
    this.growTime = seconds;
    if (seconds <= 0) this.wear(1);
  }

  private wear(t: number): void {
    this.growing = t;
    const { u } = this, look = mixLooks(this.from, this.to, t * t * (3 - 2 * t), this.look) as unknown as Record<string, unknown>;
    for (const k in look) {
      const slot = u[k as keyof ReadyLook] as unknown as { value: unknown };
      if (typeof look[k] === 'number') slot.value = look[k];
      else (slot.value as ReadyLook['main']).copy(look[k] as ReadyLook['main']);
    }
  }

  /** Seconds this coat has lived. */
  get time(): number {
    return this.now;
  }

  /** Each frame, after the animation. The renderer's height sets how wide a strand must be to be seen. */
  update(dt: number, camera: Camera, renderer?: WebGPURenderer | null): void {
    const { u, mesh, skeleton } = this;
    dt = dt > 0 ? Math.min(0.1, dt) : 0;
    this.now += dt;
    u.time.value = this.now;
    u.wet.value = this.wet > 0 ? Math.min(1, this.wet) : 0;
    u.fling.value += dt;
    u.hold.value = this.field.hold;
    u.rise.value = this.field.rise;
    if (this.growing < 1) this.wear(Math.min(1, this.growing + dt / Math.max(1e-3, this.growTime)));
    mesh.updateWorldMatrix(true, false);
    const scale = mesh.getWorldScale(this.v).y;
    u.scale.value = scale;
    mesh.getWorldQuaternion(this.q).invert();
    (u.down.value as Vector3).copy(this.down).applyQuaternion(this.q);
    (u.wind.value as Vector3).copy(this.wind).applyQuaternion(this.q);
    if (skeleton) this.bend(dt, skeleton);
    if ((camera as PerspectiveCamera).isPerspectiveCamera) {
      const { fov, zoom } = camera as PerspectiveCamera, high = renderer ? renderer.getDrawingBufferSize(this.size).y : 1080;
      u.pixel.value = (2 * Math.tan((fov * Math.PI) / 360)) / zoom / Math.max(1, high);
    }
    // Shells to begin with, or strands: with neither the other would leave a gap.
    const at = this.v.copy(this.bound.center).applyMatrix4(mesh.matrixWorld), far = at.distanceTo(camera.getWorldPosition(this.result.point)), level = this.detail ?? furDetail(far / scale, this.near, this.level), always = this.limits.shells > 0;
    const keep = always ? Math.max(0, level.strands) : level.strands;
    u.keep.value = keep;
    u.layers.value = always ? 1 - level.skin : level.shells;
    u.plain.value = always ? level.skin : Math.max(level.skin, level.shells);
    for (let k = 0; k < 2; k++) {
      const it = k ? this.undercoat : this.strands, all = k ? this.limits.under : this.limits.strands;
      if (!it) continue;
      it.visible = keep > 0.004;
      (it.geometry as InstancedBufferGeometry).instanceCount = Math.ceil(all * Math.min(1, keep * 1.12));
    }
    if (this.shells) this.shells.visible = u.layers.value > 0.01;
    if (this.drops) this.drops.visible = (u.wet.value > 0.02 || u.fling.value < 2.2) && keep > 0.5;
  }

  /** Bone matrices for the shader, and the lagging ones: each number on a spring of its own. */
  private bend(dt: number, skeleton: SkinnedMesh['skeleton']): void {
    skeleton.update();
    const { mesh, m, back, speed } = this, { data, count } = this.u.bones, bind = (mesh as SkinnedMesh).bindMatrix, away = (mesh as SkinnedMesh).bindMatrixInverse;
    for (let b = 0; b < count; b++) {
      m.fromArray(skeleton.boneMatrices!, b * 16);
      back.multiplyMatrices(away, m).multiply(bind).toArray(data, b * 16);
    }
    this.surround(count);
    const first = count * 16;
    if (!this.started) {
      this.started = true;
      data.copyWithin(first, 0, first);
      return;
    }
    // Hair swings about three times a second and settles in half of one.
    const steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
    for (let s = 0; s < steps; s++) for (let i = 0; i < first; i++) {
      speed[i] += ((data[i] - data[first + i]) * 420 - speed[i] * 17) * h;
      data[first + i] += speed[i] * h;
    }
  }

  /**
   * A sphere round the animal as its bones hold it. Each point lies between where its bones would carry it, so it is inside
   * a sphere round all the places the bones carry the middle to, larger by the radius at rest.
   */
  private surround(count: number): void {
    const { bound, v, m } = this, { data } = this.u.bones, middle = this.mesh.geometry.boundingSphere!.center;
    let grown = 1;
    bound.center.set(0, 0, 0);
    for (let b = 0; b < count; b++) {
      bound.center.add(v.copy(middle).applyMatrix4(m.fromArray(data, b * 16)));
      grown = Math.max(grown, m.getMaxScaleOnAxis());
    }
    bound.center.divideScalar(count);
    let far = 0;
    for (let b = 0; b < count; b++) far = Math.max(far, v.copy(middle).applyMatrix4(m.fromArray(data, b * 16)).distanceToSquared(bound.center));
    bound.radius = Math.sqrt(far) + this.reach * grown;
  }

  /** The mesh's points as they lie now, a little up in the fur, in the world. */
  private pose(): void {
    if (this.posedAt === this.now) return;
    this.posedAt = this.now;
    const { mesh, posed, turned } = this, g = mesh.geometry, p = g.getAttribute('position').array, n = g.getAttribute('normal').array, c = g.getAttribute('furComb').array, { data } = this.u.bones, w = mesh.matrixWorld.elements, up = this.look.length * 0.45;
    const index = this.skeleton ? g.getAttribute('skinIndex').array : null, weight = this.skeleton ? g.getAttribute('skinWeight').array : null;
    for (let i = 0, count = posed.length / 3; i < count; i++) {
      const lift = c[i * 4 + 3] * up, nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2], px = p[i * 3] + nx * lift, py = p[i * 3 + 1] + ny * lift, pz = p[i * 3 + 2] + nz * lift;
      let x = px, y = py, z = pz, a = nx, b = ny, d = nz;
      if (index && weight) {
        x = y = z = a = b = d = 0;
        for (let k = 0; k < 4; k++) {
          const s = weight[i * 4 + k], e = index[i * 4 + k] * 16;
          if (!s) continue;
          x += s * (data[e] * px + data[e + 4] * py + data[e + 8] * pz + data[e + 12]);
          y += s * (data[e + 1] * px + data[e + 5] * py + data[e + 9] * pz + data[e + 13]);
          z += s * (data[e + 2] * px + data[e + 6] * py + data[e + 10] * pz + data[e + 14]);
          a += s * (data[e] * nx + data[e + 4] * ny + data[e + 8] * nz);
          b += s * (data[e + 1] * nx + data[e + 5] * ny + data[e + 9] * nz);
          d += s * (data[e + 2] * nx + data[e + 6] * ny + data[e + 10] * nz);
        }
      }
      posed[i * 3] = w[0] * x + w[4] * y + w[8] * z + w[12];
      posed[i * 3 + 1] = w[1] * x + w[5] * y + w[9] * z + w[13];
      posed[i * 3 + 2] = w[2] * x + w[6] * y + w[10] * z + w[14];
      turned[i * 3] = w[0] * a + w[4] * b + w[8] * d;
      turned[i * 3 + 1] = w[1] * a + w[5] * b + w[9] * d;
      turned[i * 3 + 2] = w[2] * a + w[6] * b + w[10] * d;
    }
  }

  /** Where a ray in the world meets the coat, as it is posed now. The result is used again by the next call. */
  hit(ray: Ray): FurHit | null {
    this.pose();
    const { posed: p, turned: n } = this, I = this.mesh.geometry.index!.array, { origin: o, direction: d } = ray;
    let best = Infinity, face = -1, bu = 0, bv = 0;
    for (let f = 0; f < I.length; f += 3) {
      const a = I[f] * 3, b = I[f + 1] * 3, c = I[f + 2] * 3;
      const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2], e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
      const hx = d.y * e2z - d.z * e2y, hy = d.z * e2x - d.x * e2z, hz = d.x * e2y - d.y * e2x, det = e1x * hx + e1y * hy + e1z * hz;
      // Only what faces the ray.
      if (det < 1e-14) continue;
      const sx = o.x - p[a], sy = o.y - p[a + 1], sz = o.z - p[a + 2], u = (sx * hx + sy * hy + sz * hz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t > 0 && t < best) { best = t; face = f; bu = u; bv = v; }
    }
    if (face < 0) return null;
    const a = I[face] * 3, b = I[face + 1] * 3, c = I[face + 2] * 3, w = 1 - bu - bv, r = this.result;
    r.normal.set(n[a] * w + n[b] * bu + n[c] * bv, n[a + 1] * w + n[b + 1] * bu + n[c + 1] * bv, n[a + 2] * w + n[b + 2] * bu + n[c + 2] * bv).normalize();
    r.point.copy(o).addScaledVector(d, best);
    r.distance = best;
    return r;
  }

  /**
   * Brush the fur round a point of the world, the way the hand moved (`moved`, metres; its length doesn't count). It stays
   * flat for `field.hold` seconds and rises over `field.rise`.
   */
  brush(point: Vector3, moved: Vector3, { radius = 0.03, pressure = 0.8 }: { radius?: number; pressure?: number } = {}): number {
    const l = moved.length();
    if (!(l > 0) || !(l < Infinity) || !(radius > 0) || !(pressure > 0)) return 0;
    this.pose();
    const { posed: p, turned: n, mesh, back, field } = this, mx = moved.x / l, my = moved.y / l, mz = moved.z / l, r2 = radius * radius, g = mesh.geometry;
    const index = this.skeleton ? g.getAttribute('skinIndex').array : null, weight = this.skeleton ? g.getAttribute('skinWeight').array : null, rest = g.getAttribute('normal').array, { data } = this.u.bones;
    back.copy(mesh.matrixWorld).invert();
    const e = back.elements;
    let touched = 0;
    for (let i = 0, count = p.length / 3; i < count; i++) {
      const dx = p[i * 3] - point.x, dy = p[i * 3 + 1] - point.y, dz = p[i * 3 + 2] - point.z, d2 = dx * dx + dy * dy + dz * dz;
      if (!(d2 < r2)) continue;
      // The way along the skin here, and nothing on the far side of a thin part.
      const nl = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1, nx = n[i * 3] / nl, ny = n[i * 3 + 1] / nl, nz = n[i * 3 + 2] / nl, into = mx * nx + my * ny + mz * nz;
      const wx = mx - nx * into, wy = my - ny * into, wz = mz - nz * into, wl = Math.hypot(wx, wy, wz);
      if (wl < 0.05) continue;
      const k = 1 - d2 / r2, strength = Math.min(1, pressure * k * k * (3 - 2 * k) * 1.15);
      // A finger parts the hair: at its sides it is also pushed outwards.
      const side = Math.min(1, Math.sqrt(d2) / radius) * 0.55, al = Math.hypot(dx, dy, dz) || 1, vx = wx / wl + (dx / al) * side, vy = wy / wl + (dy / al) * side, vz = wz / wl + (dz / al) * side;
      // Back into the mesh's space, and from the pose to rest.
      let x = e[0] * vx + e[4] * vy + e[8] * vz, y = e[1] * vx + e[5] * vy + e[9] * vz, z = e[2] * vx + e[6] * vy + e[10] * vz;
      if (index && weight) {
        let best = 0;
        for (let q = 1; q < 4; q++) if (weight[i * 4 + q] > weight[i * 4 + best]) best = q;
        const b = index[i * 4 + best] * 16, ax = data[b] * x + data[b + 1] * y + data[b + 2] * z, ay = data[b + 4] * x + data[b + 5] * y + data[b + 6] * z, az = data[b + 8] * x + data[b + 9] * y + data[b + 10] * z;
        x = ax; y = ay; z = az;
      }
      const off = x * rest[i * 3] + y * rest[i * 3 + 1] + z * rest[i * 3 + 2];
      x -= rest[i * 3] * off; y -= rest[i * 3 + 1] * off; z -= rest[i * 3 + 2] * off;
      const s = Math.hypot(x, y, z);
      if (s < 1e-6) continue;
      field.push(i, x / s, y / s, z / s, strength, this.now);
      touched++;
    }
    if (touched) field.send();
    return touched;
  }

  /** What is left of the brushing at a point of the mesh, in its own space at rest. */
  brushed(point: number): readonly [number, number, number] {
    return this.field.read(point, this.now, this.left);
  }

  /** Let go of the water that hangs on it. Lower `wet` meanwhile. */
  flingDrops(): void {
    this.u.fling.value = 0;
  }

  /** Triangles that the coat asks for in a picture, without shadows. */
  get triangles(): number {
    const of = (m: Mesh | null): number => (!m?.visible ? 0 : (m.geometry.index!.count / 3) * (m.geometry as InstancedBufferGeometry).instanceCount);
    return this.mesh.geometry.index!.count / 3 + of(this.strands) + of(this.undercoat) + of(this.shells) + of(this.drops);
  }

  /** Takes the coat off again. */
  dispose(): void {
    const mine = this.mesh.material as Material;
    this.mesh.material = this.before;
    mine.dispose();
    for (const it of [this.strands, this.undercoat, this.shells, this.drops, this.shadows]) {
      if (!it) continue;
      it.removeFromParent();
      // The layers share the mesh's own buffers, which stay.
      if (it === this.shells) for (const name of Object.keys(it.geometry.attributes)) it.geometry.deleteAttribute(name);
      if (it === this.shells) it.geometry.setIndex(null);
      it.geometry.dispose();
      (it.material as Material).dispose();
    }
    this.field.dispose();
  }
}

/** Fills `furComb` and `furTone` from a function. */
function comb(g: BufferGeometry, groom: FurGroom): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), lie = new Float32Array(p.count * 4), tone = new Float32Array(p.count * 4), at = new Vector3(), up = new Vector3(), out: FurAt = { way: new Vector3(), flat: 0.7, length: 0.03, light: 0, dark: 0, thick: 1, open: 1 };
  for (let i = 0; i < p.count; i++) {
    out.way.set(0, -1, 0);
    out.flat = 0.7; out.length = 0.03; out.light = out.dark = 0; out.thick = out.open = 1;
    up.fromBufferAttribute(n, i);
    groom(at.fromBufferAttribute(p, i), up, out, i);
    out.way.addScaledVector(up, -out.way.dot(up));
    const l = out.way.length(), s = l < 1e-6 ? 0 : Math.min(1, Math.max(0, out.flat)) / l;
    lie.set([out.way.x * s, out.way.y * s, out.way.z * s, Math.max(0, out.length)], i * 4);
    tone.set([out.light, out.dark, out.length > 0 ? out.thick : 0, out.open], i * 4);
  }
  g.setAttribute('furComb', new BufferAttribute(lie, 4));
  g.setAttribute('furTone', new BufferAttribute(tone, 4));
}

type Buffers = Record<string, InstancedBufferAttribute | InterleavedBufferAttribute>;
/** The strands from `from` on, `count` of them. */
function strandBuffers(r: FurRoots, from: number, count: number): Buffers {
  const part = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(a: T, size: number): T => a.subarray(from * size, (from + count) * size) as T;
  const lie = new InstancedInterleavedBuffer(part(r.lie, 12), 12), tone = new InstancedInterleavedBuffer(part(r.tone, 8), 8);
  return {
    furPlace: new InstancedBufferAttribute(part(r.place, 4), 4), furNormal: new InterleavedBufferAttribute(lie, 4, 0, true), furLie: new InterleavedBufferAttribute(lie, 4, 4, true), furTuft: new InterleavedBufferAttribute(lie, 4, 8, true),
    furTint: new InterleavedBufferAttribute(tone, 4, 0, true), furWeights: new InterleavedBufferAttribute(tone, 4, 4, true), furCorner: new InstancedBufferAttribute(part(r.corner, 4), 4), furBones: new InstancedBufferAttribute(part(r.bones, 4), 4),
  };
}

/** A ribbon that ends in a point: x is the side, y the way along. */
function ribbon(segments: number, buffers: Buffers, count: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry(), p: number[] = [], index: number[] = [];
  for (let i = 0; i < segments; i++) {
    p.push(-1, i / segments, 1, i / segments);
    const a = i * 2;
    if (i < segments - 1) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else index.push(a, a + 1, a + 2);
  }
  p.push(0, 1);
  return finish(g, p, index, buffers, count);
}
function quad(buffers: Buffers, count: number): InstancedBufferGeometry {
  return finish(new InstancedBufferGeometry(), [-1, -1, 1, -1, -1, 1, 1, 1], [0, 1, 2, 1, 3, 2], buffers, count);
}
function finish(g: InstancedBufferGeometry, p: number[], index: number[], buffers: Buffers, count: number): InstancedBufferGeometry {
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 2));
  g.setIndex(index);
  for (const [name, b] of Object.entries(buffers)) g.setAttribute(name, b);
  g.instanceCount = count;
  return g;
}
