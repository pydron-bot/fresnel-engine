import type { PickIndex } from './picking';
import { Box3, BufferGeometry, Matrix4, Quaternion, Ray, Vector3 } from 'three';

export interface SnapShape {
  /** World transform of the geometry. A box alone represents a collider. */
  matrix: Matrix4;
  bounds: Box3;
  geometry?: BufferGeometry;
  indexedPick?: PickIndex;
  /** A height field. All that lies below it is under the ground. */
  terrain?: boolean;
  /** Grows out of the ground at its origin. A wide crown does not lift it off a slope. */
  planted?: boolean;
  /** Its faces show from behind, too. */
  double?: boolean;
  owner?: string;
}
export interface SnapBody {
  id: string;
  /** Transform of the selected root. Child shapes are included in the footprint. */
  world: Matrix4;
  parent?: Matrix4;
  shapes: SnapShape[];
}
export interface SurfaceRequest {
  bodies: SnapBody[];
  /** No ray drops vertically at each current position. The first body is the drag handle. */
  ray?: Ray;
  /** Without a ray: go this far sideways first. */
  shift?: Vector3;
  /** Turn from what an object rests on to the new surface. Otherwise it keeps its rotation. */
  lean?: boolean;
  together?: boolean;
  grid?: number;
  /** In metres. Zero disables magnetic edges and corners. */
  edges?: number;
  ignore?: ReadonlySet<string>;
  /** Optional infinite fallback plane for a scene with no terrain. */
  floor?: number;
  /** Give up with {@link SlowSurface} after this long. Only for a picture on the way: a slow device must be able to place, too. */
  budgetMs?: number;
  clock?: () => number;
}
export interface SnapPose {
  id: string;
  position: Vector3;
  rotation: Quaternion;
  point: Vector3;
  normal: Vector3;
  support?: string;
  join: 'face' | 'edge' | 'corner';
}

/** There was no time left. The same request without `budgetMs` has an answer. */
export class SlowSurface extends Error {}

const up = new Vector3(0, 1, 0),
  down = new Vector3(0, -1, 0);
const axes = ['x', 'y', 'z'] as const;
const dominant = (n: Vector3) => axes.reduce((a, b) => (Math.abs(n[a]) >= Math.abs(n[b]) ? a : b));
function corners(shape: SnapShape) {
  const { min, max } = shape.bounds;
  return Array.from({ length: 8 }, (_, i) =>
    (shape.planted && !(i & 2)
      ? new Vector3()
      : new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z)
    ).applyMatrix4(shape.matrix),
  );
}
type Leaf = { box: Box3; shape: SnapShape };
type Tree = { box: Box3; leaves?: Leaf[]; children?: Tree[] };
function tree(leaves: Leaf[]): Tree {
  const box = new Box3();
  for (const leaf of leaves) box.union(leaf.box);
  if (leaves.length <= 8) return { box, leaves };
  const axis = dominant(box.getSize(new Vector3()));
  leaves.sort((a, b) => a.box.min[axis] + a.box.max[axis] - b.box.min[axis] - b.box.max[axis]);
  const half = leaves.length >> 1;
  return { box, children: [tree(leaves.slice(0, half)), tree(leaves.slice(half))] };
}
/** Build once when a drag begins. Use just the mounted tiles in a streaming editor. */
export class SurfaceIndex {
  /** What each object stood on when the drag began. Set by the first solve. */
  readonly rest = new WeakMap<SnapBody, Vector3>();
  private readonly root: Tree;
  constructor(shapes: readonly SnapShape[]) {
    this.root = tree(
      shapes
        .filter((s) => !s.bounds.isEmpty())
        .map((shape) => ({ shape, box: shape.bounds.clone().applyMatrix4(shape.matrix) })),
    );
  }
  visit(test: (bounds: Box3) => boolean, visit: (shape: SnapShape, bounds: Box3) => void) {
    function scan(node: Tree) {
      if (!test(node.box)) return;
      if (node.children) node.children.forEach(scan);
      else for (const leaf of node.leaves!) if (test(leaf.box)) visit(leaf.shape, leaf.box);
    }
    scan(this.root);
  }
}
type Hit = { point: Vector3; normal: Vector3; shape?: SnapShape };
/**
 * Every face of a shape on a line, seen along `ray` from `back` metres behind its origin. Normals point out of the
 * shape. `behind`: the ray comes out of the shape there.
 */
function faces(
  ray: Ray,
  back: number,
  s: SnapShape,
  tick: () => void,
  found: (distance: number, normal: Vector3, behind: boolean) => void,
) {
  if (!s.matrix.determinant()) return;
  const inverse = s.matrix.clone().invert();
  const start = ray.at(-back, new Vector3());
  const direction = start.clone().add(ray.direction).applyMatrix4(inverse).sub(start.applyMatrix4(inverse));
  /** One metre along the ray, in the units of the shape. */
  const metre = direction.length();
  const local = new Ray(start, direction.divideScalar(metre));
  if (!local.intersectsBox(s.bounds)) return;
  const outward = inverse.transpose();
  const report = (distance: number, normal: Vector3) => {
    normal.transformDirection(outward);
    found(distance / metre - back, normal, normal.dot(ray.direction) > 0);
  };
  if (!s.geometry) {
    let from = -Infinity,
      to = Infinity,
      entry: (typeof axes)[number] = 'x',
      exit: (typeof axes)[number] = 'x';
    for (const axis of axes) {
      const way = local.direction[axis];
      if (!way) continue;
      const a = (s.bounds.min[axis] - local.origin[axis]) / way,
        b = (s.bounds.max[axis] - local.origin[axis]) / way;
      if (Math.min(a, b) > from) [from, entry] = [Math.min(a, b), axis];
      if (Math.max(a, b) < to) [to, exit] = [Math.max(a, b), axis];
    }
    const side = (axis: (typeof axes)[number], out: number) => {
      const normal = new Vector3();
      normal[axis] = out * Math.sign(local.direction[axis]);
      return normal;
    };
    if (from >= 0) report(from, side(entry, -1));
    if (to >= 0) report(to, side(exit, 1));
    return;
  }
  const pos = s.geometry.getAttribute('position'),
    idx = s.geometry.getIndex();
  if (!pos) return;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    p = new Vector3();
  const vertex = (i: number, v: Vector3) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
  const { start: first, count } = s.geometry.drawRange,
    end = Math.min(first + count, idx?.count ?? pos.count);
  // Preserve the 128 triangle work unit, charging for candidates actually tested.
  const subset = s.indexedPick?.offsets(s.geometry, local);
  const countFaces = subset?.length ?? Math.floor((end - first) / 3);
  for (let j = 0; j < countFaces; j++) {
    if (j % 128 === 0) tick();
    const i = subset ? subset[j] : first + j * 3;
    if (!local.intersectTriangle(vertex(i, a), vertex(i + 1, b), vertex(i + 2, c), false, p)) continue;
    report(p.distanceTo(local.origin), new Vector3().crossVectors(b.sub(a), c.sub(a)));
  }
}

/** Snap in the two coordinates of the dominant plane and solve for the third. */
function project(point: Vector3, n: Vector3, offset: Vector3) {
  const axis = dominant(n);
  offset[axis] = 0;
  offset[axis] = -n.dot(offset) / n[axis];
  point.add(offset);
}

/** Query hits and solve every pose without touching the input objects. Callers commit the result atomically. */
export function snapSurface(index: SurfaceIndex, request: SurfaceRequest) {
  const { bodies, grid = 0, edges = 0, clock = () => performance.now(), budgetMs = Infinity } = request;
  if (!bodies.length) throw Error('Select an object first.');
  const start = clock();
  let work = 0,
    checked = 0;
  // Counted, not timed: the same placement works on every device, and the first one as well as the next.
  const most = 4096 * bodies.length;
  function tick() {
    if (++work > most) throw Error('Surface search limit reached. Try a smaller selection or a simpler surface.');
    if (budgetMs < Infinity && clock() - start > budgetMs) throw new SlowSurface('Surface search limit reached for now.');
  }
  tick();
  const ignore = new Set(request.ignore);
  const hidden = new Set<SnapShape>();
  for (const b of bodies) {
    ignore.add(b.id);
    for (const s of b.shapes) {
      hidden.add(s);
      if (s.owner) ignore.add(s.owner);
    }
  }
  const omit = (s: SnapShape) => hidden.has(s) || (s.owner !== undefined && ignore.has(s.owner));
  const leafOf = (shape: SnapShape): Leaf => ({ shape, box: shape.bounds.clone().applyMatrix4(shape.matrix) });
  /** Selected objects that have their place already. What comes after them may stand on them. */
  const placed: Leaf[] = [];
  function visit(test: (box: Box3) => boolean, each: (shape: SnapShape, box: Box3) => void, more = placed) {
    index.visit(test, (shape, box) => {
      tick();
      if (!omit(shape)) each(shape, box);
    });
    for (const { shape, box } of more) if (test(box)) each(shape, box);
  }
  /** The face the ray meets first, or the one nearest to `around` metres along it. Never one from its hidden side. */
  function cast(ray: Ray, { far = Infinity, around = 0, above = false, more = placed } = {}) {
    let result: Hit | undefined,
      best = Infinity;
    // A terrain patch can contain tens of thousands of triangles. Stop at the
    // nearest face before testing any mesh whose entire box lies behind it.
    const candidates: { shape: SnapShape; distance: number }[] = [];
    const entry = new Vector3();
    visit(
      (box) => ray.intersectsBox(box),
      (shape, box) => {
        const distance = box.containsPoint(ray.origin) ? 0 : ray.intersectBox(box, entry)!.distanceTo(ray.origin);
        if (distance <= far) candidates.push({ shape, distance });
      },
      more,
    );
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { shape, distance } of candidates) {
      if (distance - around > best) break;
      tick();
      checked++;
      faces(ray, 0, shape, tick, (d, normal, behind) => {
        const off = Math.abs(d - around);
        if (d > far || off >= best || (above ? !behind : behind && !shape.double)) return;
        best = off;
        result = { point: ray.at(d, new Vector3()), normal: behind && !above ? normal.negate() : normal, shape };
      });
    }
    const y = request.floor;
    if (y !== undefined && ray.direction.y < 0 && far === Infinity) {
      const t = (y - ray.origin.y) / ray.direction.y;
      if (t >= 0 && t < best) result = { point: ray.at(t, new Vector3()), normal: up.clone() };
    }
    return result;
  }
  /** Where the solid or the ground around a point ends, going along `axis`. Nothing when the point is in the open. */
  function wayOut(from: Vector3, axis: Vector3) {
    let result: Hit | undefined;
    const at = from.clone();
    for (let i = 0; i < 16; i++) {
      let out: Hit | undefined;
      visit(
        (box) =>
          !out &&
          (box.containsPoint(at) ||
            (axis === up && box.max.y > at.y && box.min.x <= at.x && box.max.x >= at.x && box.min.z <= at.z && box.max.z >= at.z)),
        (shape, box) => {
          if (out || !(box.containsPoint(at) || shape.terrain)) return;
          let above = Infinity,
            below = -Infinity,
            leaves = false,
            solid = false;
          const normal = new Vector3();
          const ray = new Ray(at, axis);
          checked++;
          faces(ray, box.getSize(new Vector3()).length() + 1, shape, tick, (d, n, behind) => {
            if (d >= 0 && d < above) {
              above = d;
              leaves = behind;
              normal.copy(n);
            } else if (d < 0 && d > below) {
              below = d;
              solid = !behind;
            }
          });
          if (leaves && (solid || (shape.terrain && below === -Infinity))) out = { point: ray.at(above, new Vector3()), normal, shape };
        },
      );
      if (!out) break;
      // A ceiling between here and the ground above: this is a cellar, not the earth.
      if (out.shape!.terrain && cast(new Ray(at.clone(), axis), { far: out.point.distanceTo(at) })) break;
      result = out;
      at.copy(out.point).addScaledVector(axis, 1e-3);
    }
    return result;
  }
  function onGrid(hit: Hit): Hit {
    if (!(grid > 0)) return hit;
    const shift = hit.point.clone();
    for (const axis of axes) shift[axis] = Math.round(shift[axis] / grid) * grid - shift[axis];
    const point = hit.point.clone();
    project(point, hit.normal, shift);
    if (!hit.shape) return { ...hit, point };
    // The next triangle, tile or plank may be the one at the grid point, a little higher or lower than this plane.
    const reach = Math.max(0.05, point.distanceTo(hit.point));
    const k = dominant(hit.normal);
    const axis = new Vector3();
    axis[k] = Math.sign(hit.normal[k]);
    const ray = new Ray(point.addScaledVector(axis, reach), axis.clone().negate());
    return cast(ray, { far: 2 * reach, around: reach }) ?? hit;
  }
  function found(hit: Hit | undefined) {
    if (!hit) throw Error('No surface here. Move over a solid object or terrain.');
    return onGrid(hit);
  }
  /** Down onto the nearest surface, or up to where it is in the open. */
  function settle(from: Vector3, axis: Vector3) {
    const below = new Ray(from, axis.clone().negate());
    return found(wayOut(from, axis) ?? cast(below) ?? (axis === up ? cast(new Ray(from, up), { above: true }) ?? sunk(from) : undefined));
  }
  const sunk = (from: Vector3): Hit | undefined =>
    request.floor !== undefined && from.y < request.floor ? { point: from.clone().setY(request.floor), normal: up.clone() } : undefined;
  const origins = bodies.map((b) => new Vector3().setFromMatrixPosition(b.world));
  const outlines = bodies.map((b, i) =>
    b.shapes.length ? b.shapes.flatMap((shape) => (tick(), corners(shape))) : [origins[i].clone()],
  );
  const lowest = outlines.map((points) => Math.min(...points.map((p) => p.y)));
  /** Which way is up for an object, by what it stands on or is mounted on. */
  function rest(i: number) {
    const pivot = origins[i];
    const own = axes.map((_, k) => new Vector3().setFromMatrixColumn(bodies[i].world, k).normalize());
    const ways = own.flatMap((v) => [v, v.clone().negate()]).filter((v) => v.y > 0.5);
    ways.sort((a, b) => b.y - a.y);
    const others = bodies.flatMap((b, j) => (j === i ? [] : b.shapes.map(leafOf)));
    for (const way of [...ways, own[1]]) {
      const depth = pivot.dot(way) - Math.min(...outlines[i].map((p) => p.dot(way)));
      const slack = 0.03 + 0.1 * Math.abs(depth);
      const lift = Math.max(0, -depth) + slack;
      const hit = cast(new Ray(pivot.clone().addScaledVector(way, lift), way.clone().negate()), {
        far: lift + depth + slack,
        around: lift + depth,
        more: others,
      });
      if (hit && hit.normal.dot(way) > 0.9) return way;
    }
    return up;
  }
  const first = request.ray && found(cast(request.ray));
  const poses: SnapPose[] = [];
  // Each one alone goes from the lowest up, so that a pile stays a pile. The one in the hand goes where it is held.
  const order = request.together ? [0] : bodies.map((_, i) => i);
  order.sort((a, b) => (first ? Number(b === 0) - Number(a === 0) : 0) || lowest[a] - lowest[b]);
  for (const i of order) {
    tick();
    const group = request.together ? bodies.map((_, j) => j) : [i];
    const pivot = origins[i];
    let h = first;
    if (!first) {
      const from = pivot.clone().add(request.shift ?? new Vector3());
      from.y += Math.max(0, ...outlines[i].map((p) => p.y - pivot.y)) + 0.001;
      h = settle(from, up);
    } else if (i) {
      // Beside the first one, from a little above its surface. A step or a hill there may be higher still.
      const axis = first.normal.y > 0.5 ? up : first.normal;
      const from = pivot.clone().sub(origins[0]).add(first.point);
      const height = from.clone().sub(first.point).dot(axis);
      h = settle(from.addScaledVector(axis, Math.max(0, -height) + 2), axis);
    }
    const { normal, point, shape } = h!;
    const turn = new Quaternion();
    if (request.lean) {
      let was = index.rest.get(bodies[i]);
      if (!was) index.rest.set(bodies[i], (was = rest(i)));
      turn.setFromUnitVectors(was, normal);
    }
    const footprint = group.flatMap((j) => outlines[j].map((p) => p.clone().sub(pivot).applyQuaternion(turn)));
    const low = Math.min(...footprint.map((p) => p.dot(normal)));
    // On a slope keep an upright object's pivot on its grid column. On a wall
    // or a leaning placement, measure the mount offset out from the face.
    const origin =
      !request.lean && normal.y > 0.5
        ? point.clone().addScaledVector(up, -low / normal.y)
        : point.clone().addScaledVector(normal, -low);
    const bounds = new Box3();
    for (const p of footprint) bounds.expandByPoint(p.add(origin));
    let join: SnapPose['join'] = 'face';
    if (edges > 0) {
      const near = bounds.clone().expandByScalar(edges),
        axis = dominant(normal);
      const lateral = axes.filter((k) => k !== axis);
      const chosen = new Vector3();
      let score = Infinity;
      index.visit(
        (box) => box.intersectsBox(near),
        (s) => {
          if (omit(s) || s.terrain) return;
          tick();
          const other = s.bounds.clone().applyMatrix4(s.matrix);
          const delta = new Vector3();
          let matches = 0;
          for (const k of lateral) {
            let nearest = Infinity;
            for (const a of [bounds.min[k], bounds.max[k]])
              for (const b of [other.min[k], other.max[k]])
                if (Math.abs(b - a) < Math.abs(nearest)) nearest = b - a;
            if (Math.abs(nearest) <= edges) {
              matches++;
              delta[k] = nearest;
            }
          }
          if (!matches) return;
          const cost = delta.lengthSq() + (2 - matches) * 3 * edges * edges;
          if (cost < score) {
            score = cost;
            chosen.copy(delta);
            join = matches === 2 ? 'corner' : 'edge';
          }
        },
      );
      project(origin, normal, chosen);
    }
    for (const j of group) {
      const b = bodies[j];
      const desired = b.world.clone().premultiply(new Matrix4().makeRotationFromQuaternion(turn));
      desired.setPosition(origins[j].clone().sub(pivot).applyQuaternion(turn).add(origin));
      if (!request.together && b.world.determinant()) {
        const moved = desired.clone().multiply(b.world.clone().invert());
        for (const s of b.shapes) placed.push(leafOf({ ...s, owner: b.id, matrix: moved.clone().multiply(s.matrix) }));
      }
      if (b.parent) {
        if (Math.abs(b.parent.determinant()) < 1e-12)
          throw Error('The parent is too small to position this object.');
        desired.premultiply(b.parent.clone().invert());
      }
      const position = new Vector3(),
        rotation = new Quaternion(),
        scale = new Vector3();
      desired.decompose(position, rotation, scale);
      rotation.normalize();
      const rebuilt = new Matrix4().compose(position, rotation, scale);
      if (desired.elements.some((v, k) => Math.abs(v - rebuilt.elements[k]) > 1e-5))
        throw Error('Uneven parent scale prevents leaning. Try upright.');
      poses[j] = { id: b.id, position, rotation, point, normal, support: shape?.owner, join };
    }
  }
  tick();
  return { poses, checked, ms: clock() - start };
}
