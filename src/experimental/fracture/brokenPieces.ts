import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Matrix4, Mesh, MeshStandardNodeMaterial, Quaternion, Ray, Vector3, Vector4, type ColorRepresentation, type Node,
} from 'three/webgpu';
import { attribute, cross, float, materialColor, mix, normalGeometry, normalize, positionGeometry, transformNormalToView, uniformArray, varying, vec3, vec4 } from 'three/tsl';
import { SeededRandom } from '../../core/random';
import type { QualityTier } from '../../core/quality';
import { RigidFragments } from '../rigidFragments';
import type { BrokenModel } from './broken';

type Triple = readonly [number, number, number];

export interface BrokenPiecesOptions {
  /** Broken things that lie about at once (default 4): one more, and the oldest goes. */
  objects?: number;
  /** Most pieces of one of them, up to 64 (default 24). Of a model with more, the largest are taken. */
  pieces?: number;
  /** Most triangles of one of them (default 1500). Pieces beyond that are left out, the smallest first: give `breakModel` the same `triangles`, and it breaks into as many pieces as fit. */
  triangles?: number;
  /**
   * What the pieces are made of: a standard material (default: matte white). Its colour, map and roughness are the old
   * surface's. It gets a position and a normal of its own, so it can't be shared with other meshes.
   */
  material?: MeshStandardNodeMaterial;
  /** The colour of the inside, where it isn't the old surface's: a node, so that it can have a pattern. Uvs there are metres. */
  insideColor?: Node<'vec3'>;
  /** The height of the ground, metres (default 0). */
  ground?: number | ((x: number, z: number) => number);
  /** How fast they fall, m/s² (default 9.81). */
  gravity?: number;
  /** Seconds they stay (default 12), and how far from the viewer, metres (default 60). */
  stay?: number;
  far?: number;
}

/** What to do with one broken thing. */
export interface BreakInto {
  /** Where it was hit, in the world: pieces fly away from there. Default its middle. */
  impact?: Triple;
  /** How fast the nearest fly off, m/s (default 3). */
  push?: number;
  /** How fast it moved, or the thing that hit it, m/s: all pieces go along. */
  velocity?: Triple;
  /**
   * Times the material's colour and the model's own colours (default white): leave it out where `meshArrays` took the
   * material's colour along. And the colour of its inside (default: the same as outside).
   */
  color?: ColorRepresentation;
  inside?: ColorRepresentation | null;
  /** Kilograms a cubic metre (default 700, wood). Only counts between pieces. */
  density?: number;
  seed?: number;
}

/** A piece that a ray meets, as it lies now. */
export interface PieceHit {
  model: BrokenModel;
  /** Which of the model's pieces: `pieceMesh(model, piece)` to break it again. */
  piece: number;
  /** Where it is: its matrixWorld, for its next {@link BrokenPieces.add}. */
  matrix: Matrix4;
  point: Vector3;
  distance: number;
  /** For {@link BrokenPieces.remove}. */
  slot: number;
  index: number;
}

/** Sensible limits for a tier: pass them to {@link BrokenPieces}, and `pieces` and `triangles` to `breakModel` too. */
export function brokenPiecesFor(tier: QualityTier): Required<Pick<BrokenPiecesOptions, 'objects' | 'pieces' | 'triangles' | 'stay' | 'far'>> {
  const [objects, pieces, triangles, stay, far] = { phone: [3, 12, 3000, 6, 35], low: [3, 16, 3000, 8, 45], medium: [4, 24, 4000, 12, 60], high: [6, 36, 6000, 16, 80], ultra: [8, 48, 8000, 20, 100] }[tier];
  return { objects, pieces, triangles, stay, far };
}

interface Slot {
  model: BrokenModel;
  /** Which of the model's pieces they are, whether they are still there, and how large the whole was. */
  taken: number[];
  there: boolean[];
  scale: Vector3;
  bodies: RigidFragments;
  /** Of each piece: takes its points from the model's axes to its box's. */
  back: Quaternion[];
  mass: number[];
  count: number;
  triangles: number;
  /** Where the points of each piece begin in the buffer, and where the last ends. */
  first: number[];
  age: number;
  /** Seconds in which nothing moved to speak of; at `STILL` it is left as it lies. */
  still: number;
  /** Its pieces have to be written (they moved, or shrink). */
  moved: boolean;
}

/** Seconds in which pieces shrink away at the end. */
const LEAVE = 0.6;
/** Slower than this, m/s, for so many seconds: a heap that only trembles is done. */
const SLOW = 0.35;
const STILL = 0.4;
/** RigidFragments' own limits. */
const SMALLEST = 0.04;
const LARGEST = 10;
/** Colours are linear; the bytes keep their square root, which is finer where it is dark. */
const byte = (v: number): number => Math.round(Math.sqrt(Math.min(1, v)) * 255);
/** Less of a thing than this part of it, and what is missing is seen. */
const ENOUGH = 0.9;

/**
 * All that is broken and lies about, drawn in one go: the points of every piece in one buffer, and a place and a turn for
 * each. Nothing is made or compiled once this is, so make it while loading and warm it up with the scene.
 *
 *   const pieces = new BrokenPieces(brokenPiecesFor(tier));
 *   scene.add(pieces.mesh);
 *   // it breaks:
 *   crate.visible = false;
 *   pieces.add(broken, crate.matrixWorld, { impact: [x, y, z] });
 *   // each frame:
 *   pieces.update(dt, camera.position);
 *
 * The pieces are boxes to the physics ({@link RigidFragments}), which knows the ground and the other pieces of the same
 * thing. They fall asleep, and then cost nothing but the draw; they go after `stay` seconds, or when far.
 */
export class BrokenPieces {
  readonly mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>;
  readonly limits: { readonly objects: number; readonly pieces: number; readonly triangles: number };
  private readonly slots: (Slot | null)[];
  /** Two for each piece: its place and size (0: gone), and its turn. */
  private readonly places: Vector4[];
  private readonly stay: number;
  private readonly far: number;
  private readonly ground: number | ((x: number, z: number) => number);
  private readonly gravity: number;
  /** {@link SLOW}, and as much faster as things fall faster than on Earth. */
  private readonly slow: number;
  private told = false;
  /** The inside has a colour of its own (`insideColor`). */
  private readonly inner: boolean;
  private readonly random = new SeededRandom(1);
  private readonly q = new Quaternion();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly away = new Vector3();

  constructor(o: BrokenPiecesOptions = {}) {
    const { objects = 4, pieces = 24, triangles = 1500, stay = 12, far = 60, ground = 0, gravity = 9.81 } = o;
    for (const [name, n, most] of [['objects', objects, 64], ['pieces', pieces, 64], ['triangles', triangles, 1e6]] as const) if (!Number.isInteger(n) || n < 1 || n > most) throw RangeError(`${name}: 1 to ${most}`);
    // Two rows of four numbers for each: 16 KB, the smallest limit there is for a uniform buffer.
    if (objects * pieces > 512) throw RangeError('objects × pieces: at most 512');
    this.limits = { objects, pieces, triangles };
    this.stay = stay;
    this.far = far;
    this.ground = ground;
    this.gravity = gravity;
    this.slow = SLOW * Math.max(1, gravity / 9.81);
    this.inner = !!o.insideColor;
    this.slots = Array(objects).fill(null);
    this.places = Array.from({ length: objects * pieces * 2 }, (_, i) => new Vector4(0, 0, 0, i % 2));
    const n = objects * triangles * 3, g = new BufferGeometry();
    for (const [name, wide] of [['position', 3], ['normal', 3], ['uv', 2], ['paint', 4], ['piece', 1]] as const) {
      const a = name === 'paint' ? new BufferAttribute(new Uint8Array(n * wide), wide, true) : new BufferAttribute(new Float32Array(n * wide), wide);
      g.setAttribute(name, a.setUsage(DynamicDrawUsage));
    }
    g.setDrawRange(0, 0);
    this.mesh = new Mesh(g, this.dress(o.material ?? new MeshStandardNodeMaterial({ roughness: 0.85 }), o.insideColor));
    this.mesh.name = 'broken-pieces';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** Things lying about, how many of their pieces still move, and the triangles drawn. */
  get stats(): { objects: number; pieces: number; awake: number; triangles: number } {
    const on = this.slots.filter((s) => !!s) as Slot[], sum = (f: (s: Slot) => number): number => on.reduce((n, s) => n + f(s), 0);
    return { objects: on.length, pieces: sum((s) => s.there.filter(Boolean).length), awake: sum((s) => (s.still < STILL ? s.bodies.awake : 0)), triangles: this.mesh.visible ? this.mesh.geometry.drawRange.count / 3 : 0 };
  }

  /** How long, in seconds, the thing has lain there that would go for one more; Infinity while there is a free place. */
  get room(): number {
    return this.slots.reduce((most, s) => Math.max(most, s ? s.age : Infinity), 0);
  }

  /** Puts the pieces of `model` where the whole stood (`matrix`: its matrixWorld) and lets them go. How many there are. */
  add(model: BrokenModel, matrix: Matrix4, o: BreakInto = {}): number {
    const { limits, q, at, size, away, random } = this;
    let left = limits.triangles;
    const taken = model.pieces.map((p) => p).sort((a, b) => b.volume - a.volume).filter((p) => p.count <= left && (left -= p.count) >= 0).slice(0, limits.pieces);
    if (!taken.length) return 0;
    const sum = (pieces: readonly { volume: number }[]): number => pieces.reduce((n, p) => n + p.volume, 0);
    if (!this.told && sum(taken) < ENOUGH * sum(model.pieces)) {
      this.told = true;
      console.warn(`BrokenPieces: only ${taken.length} of ${model.pieces.length} pieces fit into ${limits.pieces} pieces and ${limits.triangles} triangles, the rest is missing. Give breakModel the same limits.`);
    }
    const slot = this.free(), turn = new Quaternion(), move = new Vector3();
    matrix.decompose(move, turn, size);
    const middle = taken.reduce((v, p) => v.add(at.fromArray(p.center)), new Vector3()).divideScalar(taken.length).applyMatrix4(matrix);
    const from = o.impact ? new Vector3(...o.impact) : middle, reach = Math.max(0.2, ...taken.map((p) => at.fromArray(p.center).applyMatrix4(matrix).distanceTo(from)));
    random.setState(o.seed ?? 1);
    const s: Slot = { model, taken: taken.map((p) => model.pieces.indexOf(p)), there: taken.map(() => true), scale: size.clone(), bodies: new RigidFragments(limits.pieces, this.ground, this.gravity), back: [], mass: [], first: [], still: 0, count: taken.length, triangles: limits.triangles - left, age: 0, moved: true };
    this.slots[slot] = s;
    const attributes = this.mesh.geometry.attributes as Record<string, BufferAttribute>, [position, normal, uv, paint, piece] = ['position', 'normal', 'uv', 'paint', 'piece'].map((name) => attributes[name].array);
    const first = slot * limits.triangles * 3, tint = new Color(o.color ?? 0xffffff), inner = o.inside === undefined || o.inside === null ? null : new Color(o.inside), scale = Math.cbrt(Math.abs(size.x * size.y * size.z));
    // Mirrored: the triangles run the other way round, and the boxes lie the other way.
    const mirrored = matrix.determinant() < 0, order = mirrored ? [0, 2, 1] : [0, 1, 2], { x: sx, y: sy, z: sz } = size, c = model.color;
    let v = first, triangles = 0;
    for (const [i, p] of taken.entries()) {
      s.first.push(v);
      for (let t = p.first; t < p.first + p.count; t++) {
        const inside = !!model.inside[t] && (!!inner || this.inner);
        const own = !inside && c, r = byte(inside ? (inner ? inner.r : 1) : own ? (tint.r * own[t * 3]) / 255 : tint.r), g = byte(inside ? (inner ? inner.g : 1) : own ? (tint.g * own[t * 3 + 1]) / 255 : tint.g), b = byte(inside ? (inner ? inner.b : 1) : own ? (tint.b * own[t * 3 + 2]) / 255 : tint.b);
        for (let j = 0; j < 3; j++, v++) {
          const k = t * 3 + order[j], x = model.normal[k * 3] / sx, y = model.normal[k * 3 + 1] / sy, z = model.normal[k * 3 + 2] / sz, l = Math.sqrt(x * x + y * y + z * z) || 1;
          position[v * 3] = model.position[k * 3] * sx;
          position[v * 3 + 1] = model.position[k * 3 + 1] * sy;
          position[v * 3 + 2] = model.position[k * 3 + 2] * sz;
          normal[v * 3] = x / l;
          normal[v * 3 + 1] = y / l;
          normal[v * 3 + 2] = z / l;
          uv[v * 2] = model.uv[k * 2];
          uv[v * 2 + 1] = model.uv[k * 2 + 1];
          paint[v * 4] = r;
          paint[v * 4 + 1] = g;
          paint[v * 4 + 2] = b;
          paint[v * 4 + 3] = inside ? 255 : 0;
          piece[v] = slot * limits.pieces + i;
        }
      }
      triangles += p.count;
      q.fromArray(p.turn);
      if (mirrored) q.set(q.x, -q.y, -q.z, q.w);
      s.back.push(q.clone().invert());
      const box = this.box(p.size, p.volume, scale);
      at.fromArray(p.center).applyMatrix4(matrix);
      away.copy(at).sub(from);
      const far = away.length(), push = (o.push ?? 3) * (1 - (0.7 * far) / reach) * random.range(0.7, 1.3);
      if (far > 1e-6) away.multiplyScalar(push / far);
      else away.set(0, push, 0);
      const way = o.velocity ?? [0, 0, 0], spin = push / Math.max(0.15, Math.max(...box));
      const mass = Math.min(1000, Math.max(0.01, p.volume * scale ** 3 * (o.density ?? 700)));
      s.mass.push(mass);
      s.bodies.add({
        position: at.toArray(),
        size: box,
        mass,
        velocity: [0, 1, 2].map((k) => Math.max(-50, Math.min(50, away.getComponent(k) + way[k] * random.range(0.8, 1.1)))) as [number, number, number],
        spin: [0, 1, 2].map(() => Math.max(-20, Math.min(20, random.range(-spin, spin)))) as [number, number, number],
      });
      (s.bodies.bodies[i].rotation as Quaternion).copy(turn).multiply(q).normalize();
    }
    s.first.push(v);
    for (const a of Object.values(attributes)) {
      a.addUpdateRange(first * a.itemSize, triangles * 3 * a.itemSize);
      a.needsUpdate = true;
    }
    this.write(slot, s, 1);
    this.show();
    return taken.length;
  }

  /** The whole box is wider than the piece: boxes that fill as much as the pieces do lie beside each other from the start. */
  private box(size: readonly number[], volume: number, scale: number): [number, number, number] {
    const thin = size.indexOf(Math.min(...size)), fill = Math.sqrt(Math.min(1, volume / (size[0] * size[1] * size[2] * 0.95)));
    return size.map((s, k) => Math.min(LARGEST, Math.max(SMALLEST, s * scale * (k === thin ? 0.95 : Math.max(0.5, fill))))) as [number, number, number];
  }

  /** Pushes what lies within `radius` of a point away from it, at up to `speed` m/s: a second hit, a blast. */
  push(point: Triple, radius: number, speed: number): void {
    const { away } = this, from = this.at.fromArray(point);
    for (const s of this.slots) {
      s?.bodies.bodies.forEach((b, i) => {
        const far = away.copy(b.position).sub(from).length();
        if (far >= radius || !s.there[i]) return;
        // Up as well: what lies on the ground can't go down. (Given as momentum: speed times mass.)
        away.y += radius * 0.3;
        away.setLength(speed * (1 - far / radius) * s.mass[i]);
        s.bodies.impulse(i, away.toArray(), [0, 0.02, 0]);
        s.moved = true;
        s.still = 0;
      });
    }
  }

  /** The nearest piece on a line (`direction` of length 1), to hit or break it again. */
  hit(origin: { x: number; y: number; z: number }, direction: { x: number; y: number; z: number }, far = Infinity): PieceHit | null {
    const { position } = this.mesh.geometry.attributes, { pieces } = this.limits, ray = new Ray(), a = new Vector3(), b = new Vector3(), c = new Vector3(), at = new Vector3();
    let best: PieceHit | null = null;
    for (const [slot, s] of this.slots.entries()) {
      for (let i = 0; s && i < s.count; i++) {
        const place = this.places[(slot * pieces + i) * 2], turn = this.places[(slot * pieces + i) * 2 + 1];
        if (!place.w) continue;
        // The line in the piece's own space.
        const back = this.q.set(turn.x, turn.y, turn.z, turn.w).conjugate();
        ray.origin.copy(origin as Vector3).sub(at.set(place.x, place.y, place.z)).applyQuaternion(back);
        ray.direction.copy(direction as Vector3).applyQuaternion(back);
        for (let v = s.first[i]; v < s.first[i + 1]; v += 3) {
          if (!ray.intersectTriangle(a.fromBufferAttribute(position, v), b.fromBufferAttribute(position, v + 1), c.fromBufferAttribute(position, v + 2), true, at)) continue;
          const distance = at.distanceTo(ray.origin);
          if (distance >= far) continue;
          far = distance;
          best = {
            model: s.model, piece: s.taken[i], distance, slot, index: i,
            matrix: new Matrix4().compose(new Vector3(place.x, place.y, place.z), new Quaternion(turn.x, turn.y, turn.z, turn.w), s.scale),
            point: new Vector3().copy(origin as Vector3).addScaledVector(direction as Vector3, distance),
          };
        }
      }
    }
    return best;
  }

  /** Takes one piece away: it is broken again, or picked up. */
  remove({ model, slot, index }: PieceHit): void {
    const s = this.slots[slot];
    if (s?.model !== model) return;
    s.there[index] = false;
    s.moved = true;
    if (!s.there.includes(true)) {
      this.drop(slot);
      this.show();
    } else this.write(slot, s, 1);
  }

  /** Each frame, `dt` seconds of the game (0 while paused). `viewer`: where from it is seen. */
  update(dt: number, viewer?: { x: number; y: number; z: number }): void {
    let gone = false;
    for (const [i, s] of this.slots.entries()) {
      if (!s) continue;
      s.age += dt;
      const b = s.bodies.bodies[0].position, left = this.stay - s.age;
      if (left <= 0 || (viewer && Math.hypot(b.x - viewer.x, b.y - viewer.y, b.z - viewer.z) > this.far)) {
        this.drop(i);
        gone = true;
        continue;
      }
      if (dt > 0 && s.still < STILL && s.bodies.awake) {
        s.bodies.step(dt);
        s.moved = true;
        s.still = s.bodies.bodies.some((b) => b.velocity.lengthSq() > this.slow ** 2) ? 0 : s.still + dt;
      }
      if (s.moved || left < LEAVE) this.write(i, s, Math.min(1, left / LEAVE));
      s.moved = false;
    }
    if (gone) this.show();
  }

  /** All of it away. */
  clear(): void {
    for (const i of this.slots.keys()) this.drop(i);
    this.show();
  }

  dispose(): void {
    this.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private free(): number {
    const empty = this.slots.indexOf(null);
    if (empty >= 0) return empty;
    const oldest = this.slots.reduce((best, s, i) => (s!.age > this.slots[best]!.age ? i : best), 0);
    this.drop(oldest);
    return oldest;
  }

  private drop(slot: number): void {
    this.slots[slot] = null;
    for (let i = slot * this.limits.pieces * 2, k = 0; k < this.limits.pieces; k++) this.places[i + k * 2].w = 0;
  }

  private write(slot: number, s: Slot, size: number): void {
    const first = slot * this.limits.pieces * 2, points = this.mesh.geometry.attributes.position.array;
    for (let i = 0; i < s.count; i++) {
      const { position: p, rotation } = s.bodies.bodies[i];
      this.q.copy(rotation).multiply(s.back[i]);
      this.places[first + i * 2].set(p.x, p.y + this.above(points, s.first[i], s.first[i + 1], p, size), p.z, s.there[i] ? size : 0);
      this.places[first + i * 2 + 1].set(this.q.x, this.q.y, this.q.z, this.q.w);
    }
  }

  /** How far a piece turned by `q` has to be lifted so that no corner of it is in the ground: its box is smaller than it. */
  private above(points: ArrayLike<number>, from: number, to: number, p: Vector3, size: number): number {
    // Of the turned point only its height is wanted: the middle row of the matrix.
    const { x, y, z, w } = this.q, a = 2 * (x * y + w * z), b = 1 - 2 * (x * x + z * z), c = 2 * (y * z - w * x);
    let low = 0;
    for (let i = from * 3; i < to * 3; i += 3) low = Math.min(low, points[i] * a + points[i + 1] * b + points[i + 2] * c);
    return Math.max(0, (typeof this.ground === 'number' ? this.ground : this.ground(p.x, p.z)) - p.y - low * size);
  }

  /** Draws as far as the last one in use reaches; what is empty before it has no size. */
  private show(): void {
    let last = -1;
    this.slots.forEach((s, i) => { if (s) last = i; });
    this.mesh.visible = last >= 0;
    this.mesh.geometry.setDrawRange(0, last < 0 ? 0 : (last * this.limits.triangles + this.slots[last]!.triangles) * 3);
  }

  private dress(m: MeshStandardNodeMaterial, inner?: Node<'vec3'>): MeshStandardNodeMaterial {
    const places = uniformArray<'vec4'>(this.places, 'vec4'), row = attribute<'float'>('piece', 'float').mul(2).add(0.5).toInt();
    const place = places.element(row), turn = places.element(row.add(1)), paint = attribute<'vec4'>('paint', 'vec4');
    const turned = (v: Node<'vec3'>): Node<'vec3'> => {
      const t = cross(turn.xyz, v).mul(2);
      return v.add(t.mul(turn.w)).add(cross(turn.xyz, t));
    };
    m.positionNode = turned(positionGeometry.mul(place.w)).add(place.xyz);
    m.normalNode = normalize(transformNormalToView(varying(turned(normalGeometry))));
    const base = vec3((m.colorNode ?? materialColor) as Node<'vec3'>), colour = paint.xyz.mul(paint.xyz);
    m.colorNode = vec4(mix(base, inner ?? vec3(1), paint.w).mul(colour), float(1));
    return m;
  }
}
