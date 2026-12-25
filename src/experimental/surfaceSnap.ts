import { Box3, BufferGeometry, Matrix4, Quaternion, Ray, Vector3 } from 'three';

export interface SnapShape {
  /** World transform of the geometry. A box alone represents a collider. */
  matrix: Matrix4;
  bounds: Box3;
  geometry?: BufferGeometry;
  terrain?: boolean;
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
  lean?: boolean;
  together?: boolean;
  grid?: number;
  /** In metres. Zero disables magnetic edges and corners. */
  edges?: number;
  ignore?: ReadonlySet<string>;
  /** Optional infinite fallback plane for a scene with no terrain. */
  floor?: number;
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

const up = new Vector3(0, 1, 0),
  down = new Vector3(0, -1, 0);
const axes = ['x', 'y', 'z'] as const;
const dominant = (n: Vector3) => axes.reduce((a, b) => (Math.abs(n[a]) >= Math.abs(n[b]) ? a : b));
function corners(shape: SnapShape) {
  const { min, max } = shape.bounds;
  return Array.from({ length: 8 }, (_, i) =>
    new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(shape.matrix),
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
function face(ray: Ray, s: SnapShape, tick: () => void): Hit | undefined {
  const geometry = s.geometry;
  const local = ray.clone().applyMatrix4(s.matrix.clone().invert());
  if (!local.intersectsBox(s.bounds)) return;
  const normal = new Vector3(),
    point = new Vector3();
  if (!geometry) {
    if (!local.intersectBox(s.bounds, point)) return;
    let near = Infinity;
    for (const axis of axes)
      for (const side of [-1, 1]) {
        const d = Math.abs(point[axis] - (side < 0 ? s.bounds.min : s.bounds.max)[axis]);
        if (d < near) {
          near = d;
          normal.set(0, 0, 0);
          normal[axis] = side;
        }
      }
  } else {
    const pos = geometry.getAttribute('position'),
      idx = geometry.getIndex();
    if (!pos) return;
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3(),
      p = new Vector3();
    const vertex = (i: number, v: Vector3) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
    let best = Infinity;
    const { start, count } = geometry.drawRange,
      end = Math.min(start + count, idx?.count ?? pos.count);
    for (let i = start; i + 2 < end; i += 3) {
      if ((i - start) % 384 === 0) tick();
      if (!local.intersectTriangle(vertex(i, a), vertex(i + 1, b), vertex(i + 2, c), false, p)) continue;
      const dist = p.distanceToSquared(local.origin);
      if (dist < best) {
        best = dist;
        point.copy(p);
        normal.crossVectors(b.sub(a), c.sub(a)).normalize();
      }
    }
    if (best === Infinity) return;
  }
  point.applyMatrix4(s.matrix);
  normal.transformDirection(s.matrix.clone().invert().transpose());
  if (normal.dot(ray.direction) > 0) normal.negate();
  return { point, normal, shape: s };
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
  const { bodies, grid = 0, edges = 0, clock = () => performance.now(), budgetMs = 32 } = request;
  if (!bodies.length) throw Error('Select an object first.');
  const start = clock();
  let work = 0,
    checked = 0;
  function tick() {
    if (++work > 4096 || clock() - start > budgetMs)
      throw Error('Surface search limit reached. Try a smaller selection or a simpler surface.');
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
  function hit(ray: Ray) {
    let result: Hit | undefined,
      nearest = Infinity;
    // A terrain patch can contain tens of thousands of triangles. Stop at the
    // nearest face before testing any mesh whose entire box lies behind it.
    const candidates: { shape: SnapShape; distance: number }[] = [];
    const entry = new Vector3();
    index.visit(
      (box) => ray.intersectsBox(box),
      (shape, box) => {
        tick();
        if (omit(shape)) return;
        const distance = box.containsPoint(ray.origin) ? 0 : ray.intersectBox(box, entry)!.distanceTo(ray.origin);
        candidates.push({ shape, distance });
      },
    );
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { shape, distance } of candidates) {
      if (distance > nearest) break;
      tick();
      checked++;
      const h = face(ray, shape, tick);
      if (!h) continue;
      const d = h.point.distanceTo(ray.origin);
      if (d < nearest) {
        nearest = d;
        result = h;
      }
    }
    const y = request.floor;
    if (y !== undefined && ray.direction.y < 0) {
      const t = (y - ray.origin.y) / ray.direction.y;
      if (t >= 0 && t < nearest) result = { point: ray.at(t, new Vector3()), normal: up.clone() };
    }
    if (!result) throw Error('No surface here. Move over a solid object or terrain.');
    if (grid > 0) {
      const shift = result.point.clone();
      for (const axis of axes) shift[axis] = Math.round(shift[axis] / grid) * grid - shift[axis];
      project(result.point, result.normal, shift);
      // Re-sample at the grid intersection. A rounded point can cross a triangle or leave its face.
      const probe = new Ray(
        result.point.clone().addScaledVector(result.normal, Math.max(1, grid * 2)),
        result.normal.clone().negate(),
      );
      if (result.shape) {
        const again = face(probe, result.shape, tick);
        if (!again) throw Error('The grid point misses the surface. Move closer or turn off the grid.');
        result = again;
      }
    }
    return result;
  }
  const origins = bodies.map((b) => new Vector3().setFromMatrixPosition(b.world));
  const first = hit(request.ray ?? new Ray(origins[0].clone().addScaledVector(up, 0.001), down));
  const shift = first.point.clone().sub(origins[0]);
  const poses: SnapPose[] = [];
  for (let i = 0; i < bodies.length;) {
    tick();
    const end = request.together ? bodies.length : i + 1;
    const pivot = origins[i];
    const aim = pivot.clone().add(shift);
    const h =
      i === 0
        ? first
        : request.ray
          ? hit(new Ray(aim.addScaledVector(first.normal, 2), first.normal.clone().negate()))
          : hit(new Ray(pivot.clone().addScaledVector(up, 0.001), down));
    const { normal, point } = h;
    const turn = new Quaternion();
    if (request.lean !== undefined) {
      const axis = up.clone().transformDirection(bodies[i].world);
      turn.setFromUnitVectors(axis, request.lean ? normal : up);
    }
    const footprint: Vector3[] = [];
    for (let j = i; j < end; j++) {
      const b = bodies[j];
      if (!b.shapes.length) footprint.push(origins[j].clone());
      for (const shape of b.shapes) {
        tick();
        footprint.push(...corners(shape));
      }
    }
    let low = Infinity;
    for (const p of footprint) low = Math.min(low, p.sub(pivot).applyQuaternion(turn).dot(normal));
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
    for (let j = i; j < end; j++) {
      const b = bodies[j];
      const desired = b.world.clone().premultiply(new Matrix4().makeRotationFromQuaternion(turn));
      desired.setPosition(origins[j].clone().sub(pivot).applyQuaternion(turn).add(origin));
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
      poses.push({ id: b.id, position, rotation, point, normal, support: h.shape?.owner, join });
    }
    i = end;
  }
  tick();
  return { poses, checked, ms: clock() - start };
}
