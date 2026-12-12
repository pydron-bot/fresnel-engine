/**
 * High-Speed 2D Spatial-Hash Collision World (`CollisionWorld`) for Fresnel Engine:
 *  - Supports axis-aligned boxes (buildings, walls, props) and circles (trees, poles, actors)
 *  - Iterative multi-contact `resolveCircle` for smooth wall-sliding without corner snagging
 *  - Exact 2D `raycast` across AABBs and circles for AI line-of-sight, obstacle sensors & weapons
 *  - Spatial hash cell acceleration for O(1) local queries even in dense 1,000+ building cities
 */
export interface BoxCollider {
  readonly kind: 'box';
  readonly id: string;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly tag: string;
  readonly height: number;
}

export interface CircleCollider {
  readonly kind: 'circle';
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly tag: string;
  readonly height: number;
}

export interface OrientedBoxCollider {
  readonly kind: 'obb';
  readonly id: string;
  readonly cx: number;
  readonly cz: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly cos: number;
  readonly sin: number;
  readonly tag: string;
  readonly height: number;
}

export type Collider = BoxCollider | CircleCollider | OrientedBoxCollider;

/** Resolve a 2D circle `(x, z, radius)` against a single oriented box (OBB). */
export function resolveCircleVsObb(
  x: number,
  z: number,
  radius: number,
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  yaw: number,
): { hit: boolean; x: number; z: number; normalX: number; normalZ: number; penetration: number } {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const dx = x - cx;
  const dz = z - cz;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  const clx = Math.max(-halfW, Math.min(lx, halfW));
  const clz = Math.max(-halfD, Math.min(lz, halfD));
  const dlx = lx - clx;
  const dlz = lz - clz;
  const d2 = dlx * dlx + dlz * dlz;
  if (d2 >= radius * radius) {
    return { hit: false, x, z, normalX: 0, normalZ: 0, penetration: 0 };
  }

  let lnx: number;
  let lnz: number;
  let push: number;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    push = radius - d;
    lnx = dlx / d;
    lnz = dlz / d;
  } else {
    const px = halfW - Math.abs(lx);
    const pz = halfD - Math.abs(lz);
    if (px < pz) {
      push = px + radius;
      lnx = lx >= 0 ? 1 : -1;
      lnz = 0;
    } else {
      push = pz + radius;
      lnx = 0;
      lnz = lz >= 0 ? 1 : -1;
    }
  }
  const wnx = lnx * cos + lnz * sin;
  const wnz = -lnx * sin + lnz * cos;
  return {
    hit: true,
    x: x + wnx * push,
    z: z + wnz * push,
    normalX: wnx,
    normalZ: wnz,
    penetration: push,
  };
}

export interface ResolveResult {
  x: number;
  z: number;
  hit: boolean;
  normalX: number;
  normalZ: number;
  penetration: number;
  hitId: string | null;
  hitTag: string | null;
}

export interface RaycastHit {
  dist: number;
  x: number;
  z: number;
  normalX: number;
  normalZ: number;
  hitId: string;
  hitTag: string;
}

type InternalCollider = Collider & { _qStamp?: number };

export class CollisionWorld {
  private readonly cellSize: number;
  private readonly invCell: number;
  private readonly colliders = new Map<string, InternalCollider>();
  private readonly cells = new Map<number, InternalCollider[]>();
  private readonly colliderCells = new Map<string, number[]>();
  private queryStamp = 0;
  private readonly scratchCandidates: InternalCollider[] = [];

  constructor(cellSize = 16) {
    this.cellSize = Math.max(2, cellSize);
    this.invCell = 1 / this.cellSize;
  }

  private cellKey(cx: number, cz: number): number {
    return (((cx + 32768) & 0xffff) << 16) | ((cz + 32768) & 0xffff);
  }

  private indexBounds(c: Collider): [number, number, number, number] {
    if (c.kind === 'box') {
      return [
        Math.floor(c.minX * this.invCell),
        Math.floor(c.minZ * this.invCell),
        Math.floor(c.maxX * this.invCell),
        Math.floor(c.maxZ * this.invCell),
      ];
    }
    if (c.kind === 'obb') {
      const ex = Math.abs(c.cos) * c.halfW + Math.abs(c.sin) * c.halfD;
      const ez = Math.abs(c.sin) * c.halfW + Math.abs(c.cos) * c.halfD;
      return [
        Math.floor((c.cx - ex) * this.invCell),
        Math.floor((c.cz - ez) * this.invCell),
        Math.floor((c.cx + ex) * this.invCell),
        Math.floor((c.cz + ez) * this.invCell),
      ];
    }
    return [
      Math.floor((c.x - c.radius) * this.invCell),
      Math.floor((c.z - c.radius) * this.invCell),
      Math.floor((c.x + c.radius) * this.invCell),
      Math.floor((c.z + c.radius) * this.invCell),
    ];
  }

  private insert(c: InternalCollider): void {
    if (this.colliders.has(c.id)) this.remove(c.id);
    this.colliders.set(c.id, c);
    const [x0, z0, x1, z1] = this.indexBounds(c);
    const keys: number[] = [];
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.cellKey(cx, cz);
        let bucket = this.cells.get(k);
        if (!bucket) {
          bucket = [];
          this.cells.set(k, bucket);
        }
        bucket.push(c);
        keys.push(k);
      }
    }
    this.colliderCells.set(c.id, keys);
  }

  addBox(id: string, minX: number, minZ: number, maxX: number, maxZ: number, tag = 'solid', height = 10): BoxCollider {
    const c: BoxCollider = {
      kind: 'box',
      id,
      minX: Math.min(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxX: Math.max(minX, maxX),
      maxZ: Math.max(minZ, maxZ),
      tag,
      height,
    };
    this.insert(c);
    return c;
  }

  addBoxCenter(id: string, cx: number, cz: number, width: number, depth: number, tag = 'solid', height = 10): BoxCollider {
    return this.addBox(id, cx - width * 0.5, cz - depth * 0.5, cx + width * 0.5, cz + depth * 0.5, tag, height);
  }

  addCircle(id: string, x: number, z: number, radius: number, tag = 'solid', height = 4): CircleCollider {
    const c: CircleCollider = { kind: 'circle', id, x, z, radius: Math.max(0.05, radius), tag, height };
    this.insert(c);
    return c;
  }

  /** Register a rotated 2D oriented box (OBB) collider for angled buildings, cars, dumpsters & cover. */
  addOrientedBox(
    id: string,
    cx: number,
    cz: number,
    width: number,
    depth: number,
    yaw = 0,
    tag = 'solid',
    height = 6,
  ): OrientedBoxCollider {
    const c: OrientedBoxCollider = {
      kind: 'obb',
      id,
      cx,
      cz,
      halfW: Math.max(0.05, width * 0.5),
      halfD: Math.max(0.05, depth * 0.5),
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      tag,
      height,
    };
    this.insert(c);
    return c;
  }

  remove(id: string): boolean {
    const c = this.colliders.get(id);
    if (!c) return false;
    const keys = this.colliderCells.get(id);
    if (keys) {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const bucket = this.cells.get(k);
        if (bucket) {
          const idx = bucket.indexOf(c);
          if (idx >= 0) {
            const last = bucket.length - 1;
            if (idx !== last) bucket[idx] = bucket[last];
            bucket.pop();
          }
          if (bucket.length === 0) this.cells.delete(k);
        }
      }
      this.colliderCells.delete(id);
    }
    this.colliders.delete(id);
    return true;
  }

  clear(): void {
    this.colliders.clear();
    this.cells.clear();
    this.colliderCells.clear();
  }

  get size(): number {
    return this.colliders.size;
  }

  private collectRange(minX: number, minZ: number, maxX: number, maxZ: number, tagFilter?: Set<string>): InternalCollider[] {
    const x0 = Math.floor(minX * this.invCell);
    const z0 = Math.floor(minZ * this.invCell);
    const x1 = Math.floor(maxX * this.invCell);
    const z1 = Math.floor(maxZ * this.invCell);
    const stamp = ++this.queryStamp;
    const out = this.scratchCandidates;
    out.length = 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.cells.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const c = bucket[i];
          if (c._qStamp === stamp) continue;
          c._qStamp = stamp;
          if (tagFilter && !tagFilter.has(c.tag)) continue;
          out.push(c);
        }
      }
    }
    return out;
  }

  queryRadius(x: number, z: number, radius: number, tags?: readonly string[]): Collider[] {
    const filter = tags ? new Set(tags) : undefined;
    const candidates = this.collectRange(x - radius, z - radius, x + radius, z + radius, filter);
    const hits: Collider[] = [];
    for (const c of candidates) {
      if (c.kind === 'circle') {
        const d = c.radius + radius;
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz <= d * d) hits.push(c);
      } else if (c.kind === 'obb') {
        const dx = x - c.cx, dz = z - c.cz;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        const clx = Math.max(-c.halfW, Math.min(lx, c.halfW));
        const clz = Math.max(-c.halfD, Math.min(lz, c.halfD));
        const dlx = lx - clx, dlz = lz - clz;
        if (dlx * dlx + dlz * dlz <= radius * radius) hits.push(c);
      } else {
        const cx = Math.max(c.minX, Math.min(x, c.maxX));
        const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz <= radius * radius) hits.push(c);
      }
    }
    return hits;
  }

  /**
   * Resolve a moving circle `(x, z, radius)` against all nearby boxes and circles.
   * Performs up to 3 relaxation passes for clean multi-wall corner sliding.
   */
  resolveCircle(x: number, z: number, radius: number, tags?: readonly string[]): ResolveResult {
    const filter = tags ? new Set(tags) : undefined;
    let rx = x;
    let rz = z;
    let hit = false;
    let nx = 0;
    let nz = 0;
    let maxPen = 0;
    let hitId: string | null = null;
    let hitTag: string | null = null;

    for (let pass = 0; pass < 5; pass++) {
      const candidates = this.collectRange(rx - radius, rz - radius, rx + radius, rz + radius, filter);
      let moved = false;
      for (const c of candidates) {
        if (c.kind === 'circle') {
          const dx = rx - c.x;
          const dz = rz - c.z;
          const minD = radius + c.radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < minD * minD) {
            const d = Math.sqrt(d2);
            const push = minD - d;
            const cnx = d > 1e-6 ? dx / d : 1;
            const cnz = d > 1e-6 ? dz / d : 0;
            rx += cnx * push;
            rz += cnz * push;
            moved = true;
            hit = true;
            if (push > maxPen) {
              maxPen = push;
              nx = cnx;
              nz = cnz;
              hitId = c.id;
              hitTag = c.tag;
            }
          }
        } else if (c.kind === 'obb') {
          const dx = rx - c.cx;
          const dz = rz - c.cz;
          const lx = dx * c.cos - dz * c.sin;
          const lz = dx * c.sin + dz * c.cos;
          const clx = Math.max(-c.halfW, Math.min(lx, c.halfW));
          const clz = Math.max(-c.halfD, Math.min(lz, c.halfD));
          const dlx = lx - clx;
          const dlz = lz - clz;
          const d2 = dlx * dlx + dlz * dlz;
          if (d2 < radius * radius) {
            let lnx: number;
            let lnz: number;
            let push: number;
            if (d2 > 1e-10) {
              const d = Math.sqrt(d2);
              push = radius - d;
              lnx = dlx / d;
              lnz = dlz / d;
            } else {
              const px = c.halfW - Math.abs(lx);
              const pz = c.halfD - Math.abs(lz);
              if (px < pz) {
                push = px + radius;
                lnx = lx >= 0 ? 1 : -1;
                lnz = 0;
              } else {
                push = pz + radius;
                lnx = 0;
                lnz = lz >= 0 ? 1 : -1;
              }
            }
            const cnx = lnx * c.cos + lnz * c.sin;
            const cnz = -lnx * c.sin + lnz * c.cos;
            rx += cnx * push;
            rz += cnz * push;
            moved = true;
            hit = true;
            if (push > maxPen) {
              maxPen = push;
              nx = cnx;
              nz = cnz;
              hitId = c.id;
              hitTag = c.tag;
            }
          }
        } else {
          const cx = Math.max(c.minX, Math.min(rx, c.maxX));
          const cz = Math.max(c.minZ, Math.min(rz, c.maxZ));
          const dx = rx - cx;
          const dz = rz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < radius * radius) {
            let push: number;
            let cnx: number;
            let cnz: number;
            if (d2 > 1e-10) {
              const d = Math.sqrt(d2);
              push = radius - d;
              cnx = dx / d;
              cnz = dz / d;
            } else {
              // Circle center is inside AABB — push out along shallowest face
              const dl = rx - c.minX;
              const dr = c.maxX - rx;
              const dt = rz - c.minZ;
              const db = c.maxZ - rz;
              const m = Math.min(dl, dr, dt, db);
              push = m + radius;
              if (m === dl) { cnx = -1; cnz = 0; }
              else if (m === dr) { cnx = 1; cnz = 0; }
              else if (m === dt) { cnx = 0; cnz = -1; }
              else { cnx = 0; cnz = 1; }
            }
            rx += cnx * push;
            rz += cnz * push;
            moved = true;
            hit = true;
            if (push > maxPen) {
              maxPen = push;
              nx = cnx;
              nz = cnz;
              hitId = c.id;
              hitTag = c.tag;
            }
          }
        }
      }
      if (!moved) break;
    }

    return { x: rx, z: rz, hit, normalX: nx, normalZ: nz, penetration: maxPen, hitId, hitTag };
  }

  /**
   * Anti-tunneling swept circle move: sub-steps from `(fromX, fromZ)` to `(toX, toZ)` so fast-moving
   * characters or vehicles can never clip through thin cover walls, barriers, or street props!
   */
  resolveSweptCircle(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    radius: number,
    tags?: readonly string[],
  ): ResolveResult {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dz);
    const maxStep = Math.max(0.18, radius * 0.65);
    if (dist <= maxStep) {
      return this.resolveCircle(toX, toZ, radius, tags);
    }
    const steps = Math.min(8, Math.ceil(dist / maxStep));
    const stepX = dx / steps;
    const stepZ = dz / steps;
    let cx = fromX;
    let cz = fromZ;
    let hit = false;
    let normalX = 0;
    let normalZ = 0;
    let penetration = 0;
    let hitId: string | null = null;
    let hitTag: string | null = null;
    for (let s = 0; s < steps; s++) {
      const res = this.resolveCircle(cx + stepX, cz + stepZ, radius, tags);
      cx = res.x;
      cz = res.z;
      if (res.hit) {
        hit = true;
        normalX = res.normalX;
        normalZ = res.normalZ;
        penetration = Math.max(penetration, res.penetration);
        hitId = res.hitId;
        hitTag = res.hitTag;
      }
    }
    return { x: cx, z: cz, hit, normalX, normalZ, penetration, hitId, hitTag };
  }

  /**
   * 2D Raycast from `(ox, oz)` along unit/non-unit direction `(dx, dz)` up to `maxDist`.
   */
  raycast(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
    tags?: readonly string[],
  ): RaycastHit | null {
    const len = Math.hypot(dx, dz);
    if (len < 1e-8 || maxDist <= 0) return null;
    const ux = dx / len;
    const uz = dz / len;
    const ex = ox + ux * maxDist;
    const ez = oz + uz * maxDist;
    const filter = tags ? new Set(tags) : undefined;
    const candidates = this.collectRange(
      Math.min(ox, ex),
      Math.min(oz, ez),
      Math.max(ox, ex),
      Math.max(oz, ez),
      filter,
    );

    let best: RaycastHit | null = null;
    let bestT = maxDist;

    for (const c of candidates) {
      if (c.kind === 'circle') {
        const fx = ox - c.x;
        const fz = oz - c.z;
        const b = fx * ux + fz * uz;
        const cc = fx * fx + fz * fz - c.radius * c.radius;
        const disc = b * b - cc;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t >= 0 && t < bestT) {
          bestT = t;
          const hx = ox + ux * t;
          const hz = oz + uz * t;
          const il = 1 / Math.max(1e-6, c.radius);
          best = {
            dist: t,
            x: hx,
            z: hz,
            normalX: (hx - c.x) * il,
            normalZ: (hz - c.z) * il,
            hitId: c.id,
            hitTag: c.tag,
          };
        }
      } else if (c.kind === 'obb') {
        // Transform ray into OBB local frame for exact slab intersection
        const dx0 = ox - c.cx;
        const dz0 = oz - c.cz;
        const lox = dx0 * c.cos - dz0 * c.sin;
        const loz = dx0 * c.sin + dz0 * c.cos;
        const lux = ux * c.cos - uz * c.sin;
        const luz = ux * c.sin + uz * c.cos;

        const invX = Math.abs(lux) > 1e-8 ? 1 / lux : Infinity;
        const invZ = Math.abs(luz) > 1e-8 ? 1 / luz : Infinity;
        const tx1 = (-c.halfW - lox) * invX;
        const tx2 = (c.halfW - lox) * invX;
        const tminX = Math.min(tx1, tx2);
        const tmaxX = Math.max(tx1, tx2);

        const tz1 = (-c.halfD - loz) * invZ;
        const tz2 = (c.halfD - loz) * invZ;
        const tminZ = Math.min(tz1, tz2);
        const tmaxZ = Math.max(tz1, tz2);

        const tEnter = Math.max(tminX, tminZ);
        const tExit = Math.min(tmaxX, tmaxZ);
        if (tExit < Math.max(0, tEnter) || tEnter > bestT) continue;
        const t = tEnter >= 0 ? tEnter : 0;
        if (t < bestT) {
          bestT = t;
          let lnx = 0, lnz = 0;
          if (tminX > tminZ) lnx = lux > 0 ? -1 : 1;
          else lnz = luz > 0 ? -1 : 1;
          best = {
            dist: t,
            x: ox + ux * t,
            z: oz + uz * t,
            normalX: lnx * c.cos + lnz * c.sin,
            normalZ: -lnx * c.sin + lnz * c.cos,
            hitId: c.id,
            hitTag: c.tag,
          };
        }
      } else {
        // Exact slab intersection for AABB
        const invX = Math.abs(ux) > 1e-8 ? 1 / ux : Infinity;
        const invZ = Math.abs(uz) > 1e-8 ? 1 / uz : Infinity;
        const tx1 = (c.minX - ox) * invX;
        const tx2 = (c.maxX - ox) * invX;
        const tminX = Math.min(tx1, tx2);
        const tmaxX = Math.max(tx1, tx2);

        const tz1 = (c.minZ - oz) * invZ;
        const tz2 = (c.maxZ - oz) * invZ;
        const tminZ = Math.min(tz1, tz2);
        const tmaxZ = Math.max(tz1, tz2);

        const tEnter = Math.max(tminX, tminZ);
        const tExit = Math.min(tmaxX, tmaxZ);
        if (tExit < Math.max(0, tEnter) || tEnter > bestT) continue;
        const t = tEnter >= 0 ? tEnter : 0;
        if (t < bestT) {
          bestT = t;
          let rnx = 0, rnz = 0;
          if (tminX > tminZ) rnx = ux > 0 ? -1 : 1;
          else rnz = uz > 0 ? -1 : 1;
          best = {
            dist: t,
            x: ox + ux * t,
            z: oz + uz * t,
            normalX: rnx,
            normalZ: rnz,
            hitId: c.id,
            hitTag: c.tag,
          };
        }
      }
    }

    return best;
  }
}
