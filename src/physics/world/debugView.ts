/** Draws a physics world as lines, in one draw call, on either renderer: shapes by state, joints and contacts. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments, Quaternion, Vector3 } from 'three';
import { convexHull } from './hull';
import type { PhysicsBodyId, PhysicsShape, PhysicsWorld } from './types';

export interface PhysicsDebugOptions {
  /** Default true. */
  shapes?: boolean;
  joints?: boolean;
  contacts?: boolean;
  /** Draw through what is in front (default true). */
  overlay?: boolean;
}

export interface PhysicsDebugView {
  /** Add this to the scene. */
  readonly object: LineSegments;
  /** Change what is drawn. */
  readonly show: { shapes: boolean; joints: boolean; contacts: boolean };
  /** Read the world again: call once a frame, after `world.step`. */
  update(): void;
  dispose(): void;
}

type Rgb = readonly [number, number, number];
const STILL: Rgb = [0.45, 0.52, 0.6], DRIVEN: Rgb = [0.3, 0.65, 1], AWAKE: Rgb = [1, 0.62, 0.18], ASLEEP: Rgb = [0.35, 0.62, 0.4];
const SENSOR: Rgb = [0.85, 0.35, 1], FULL: Rgb = [1, 0.9, 0.2], PERSON: Rgb = [0.3, 1, 0.9], JOINT: Rgb = [1, 1, 1], CONTACT: Rgb = [1, 0.25, 0.25];
const ROUND = 24;

const outlines = new WeakMap<PhysicsShape, Float32Array>();
/** The line pieces of a shape in its body's frame, two points each. */
function outline(s: PhysicsShape): Float32Array {
  let lines = outlines.get(s);
  if (lines) return lines;
  const out: number[] = [];
  const ring = (y: number, r: number, plane: 0 | 1 | 2, from = 0, to = ROUND): void => {
    for (let i = from; i < to; i++)
      for (const k of [i, i + 1]) {
        const a = (k / ROUND) * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r;
        if (plane === 0) out.push(u, y, v);
        else if (plane === 1) out.push(u, y + v, 0);
        else out.push(0, y + v, u);
      }
  };
  const edges = (v: ArrayLike<number>, pairs: Iterable<readonly [number, number]>): void => {
    for (const p of pairs) for (const i of p) out.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
  };
  switch (s.kind) {
    case 'box': {
      const [x, y, z] = (s.size as readonly number[]).map((v) => v / 2), v: number[] = [], pairs: [number, number][] = [];
      for (let i = 0; i < 8; i++) {
        v.push(i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z);
        for (const bit of [1, 2, 4]) if (!(i & bit)) pairs.push([i, i | bit]);
      }
      edges(v, pairs);
      break;
    }
    case 'sphere':
      for (const plane of [0, 1, 2] as const) ring(0, s.radius, plane);
      break;
    case 'capsule': {
      const h = s.height / 2 - s.radius;
      for (const y of [-h, h]) ring(y, s.radius, 0);
      for (const plane of [1, 2] as const) {
        ring(h, s.radius, plane, 0, ROUND / 2);
        ring(-h, s.radius, plane, ROUND / 2, ROUND);
      }
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push(x * s.radius, -h, z * s.radius, x * s.radius, h, z * s.radius);
      break;
    }
    case 'convex': {
      const hull = convexHull(s.points), pairs: [number, number][] = [];
      for (let e = 0; e < hull.edges.length; e += 4) pairs.push([hull.edges[e], hull.edges[e + 1]]);
      edges(hull.verts, pairs);
      break;
    }
    case 'heightfield': {
      const { columns: c, rows: r, heights, size } = s, pairs: [number, number][] = [], v = new Float32Array(c * r * 3);
      for (let i = 0; i < c * r; i++) {
        const x = i % c, z = Math.floor(i / c);
        v.set([(x / (c - 1) - 0.5) * size[0], heights[i], (z / (r - 1) - 0.5) * size[1]], i * 3);
        if (x + 1 < c) pairs.push([i, i + 1]);
        if (z + 1 < r) pairs.push([i, i + c]);
      }
      edges(v, pairs);
      break;
    }
    case 'mesh': {
      const seen = new Map<string, [number, number]>();
      for (let i = 0; i < s.indices.length; i++) {
        const a = s.indices[i], b = s.indices[i % 3 === 2 ? i - 2 : i + 1];
        seen.set(`${Math.min(a, b)}:${Math.max(a, b)}`, [a, b]);
      }
      edges(s.vertices, seen.values());
    }
  }
  lines = Float32Array.from(out);
  // The shape's own place on its body.
  const p = new Vector3(), q = new Quaternion(...((s.rotation as [number, number, number, number] | undefined) ?? [0, 0, 0, 1])), o = (s.offset as readonly number[] | undefined) ?? [0, 0, 0];
  for (let i = 0; i < lines.length; i += 3) p.fromArray(lines, i).applyQuaternion(q).add(P.set(o[0], o[1], o[2])).toArray(lines, i);
  outlines.set(s, lines);
  return lines;
}
const P = new Vector3();

export function createPhysicsDebugView(world: PhysicsWorld, options: PhysicsDebugOptions = {}): PhysicsDebugView {
  const show = { shapes: options.shapes ?? true, joints: options.joints ?? true, contacts: options.contacts ?? true };
  const overlay = options.overlay ?? true;
  const geometry = new BufferGeometry();
  const material = new LineBasicMaterial({ vertexColors: true, depthTest: !overlay, depthWrite: false, transparent: overlay, toneMapped: false });
  const object = new LineSegments(geometry, material);
  object.name = 'physics-debug';
  object.frustumCulled = false;
  if (overlay) object.renderOrder = 1e4;
  let points = new Float32Array(0), colors = new Float32Array(0), n = 0;

  const room = (count: number): void => {
    if (count * 3 <= points.length) return;
    points = new Float32Array(Math.max(count, 1024) * 2 * 3);
    colors = new Float32Array(points.length);
    // The renderers don't resize a buffer they already hold, so a larger one is a new one.
    geometry.dispose();
    geometry.setAttribute('position', new BufferAttribute(points, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('color', new BufferAttribute(colors, 3).setUsage(DynamicDrawUsage));
  };
  const point = (x: number, y: number, z: number, c: Rgb): void => {
    points[n * 3] = x;
    points[n * 3 + 1] = y;
    points[n * 3 + 2] = z;
    colors.set(c, n++ * 3);
  };
  const p = new Vector3(), q = new Quaternion(), a = new Vector3(), b = new Vector3();
  const cross = (at: Vector3, size: number, c: Rgb): void => {
    point(at.x - size, at.y, at.z, c);
    point(at.x + size, at.y, at.z, c);
    point(at.x, at.y - size, at.z, c);
    point(at.x, at.y + size, at.z, c);
    point(at.x, at.y, at.z - size, c);
    point(at.x, at.y, at.z + size, c);
  };

  return {
    object,
    show,
    update() {
      const bodies: PhysicsBodyId[] = show.shapes ? world.bodies() : [], joints = show.joints ? world.joints() : [], contacts = show.contacts ? world.contacts() : [];
      let need = joints.length * 14 + contacts.length * 8;
      for (const id of bodies) for (const s of world.bodyShapes(id)) need += outline(s).length / 3;
      room(need);
      n = 0;
      const people = new Set(world.characters().map((c) => c.body));
      for (const id of bodies) {
        const kind = world.bodyKind(id);
        const color = world.isSensor(id) ? (world.inside(id).length ? FULL : SENSOR) : people.has(id) ? PERSON : kind === 'static' ? STILL : kind === 'kinematic' ? DRIVEN : world.asleep(id) ? ASLEEP : AWAKE;
        world.pose(id, p, q);
        for (const s of world.bodyShapes(id)) {
          const lines = outline(s);
          for (let i = 0; i < lines.length; i += 3) {
            a.fromArray(lines, i).applyQuaternion(q).add(p);
            point(a.x, a.y, a.z, color);
          }
        }
      }
      for (const j of joints) {
        world.jointAnchors(j, a, b);
        cross(a, 0.08, JOINT);
        cross(b, 0.08, JOINT);
        point(a.x, a.y, a.z, JOINT);
        point(b.x, b.y, b.z, JOINT);
      }
      for (const c of contacts) {
        cross(c.point, 0.03, CONTACT);
        point(c.point.x, c.point.y, c.point.z, CONTACT);
        point(c.point.x + c.normal.x * 0.2, c.point.y + c.normal.y * 0.2, c.point.z + c.normal.z * 0.2, CONTACT);
      }
      geometry.setDrawRange(0, n);
      object.visible = n > 0;
      for (const name of ['position', 'color']) {
        const attribute = geometry.getAttribute(name) as BufferAttribute | undefined;
        if (!attribute) continue;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, n * 3);
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      object.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
