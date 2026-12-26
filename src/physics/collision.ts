/**
 * High-Speed 2D Spatial-Hash Collision World (`CollisionWorld`) for Fresnel Engine:
 *  - Supports axis-aligned boxes (buildings, walls, props) and circles (trees, poles, actors)
 *  - Iterative multi-contact `resolveCircle` for smooth wall-sliding without corner snagging
 *  - Exact 2D `raycast` across AABBs and circles for AI line-of-sight, obstacle sensors & weapons
 *  - Spatial hash cell acceleration for O(1) local queries even in dense 1,000+ building cities
 *  - `raycast3D` clips the 2D footprint test against each collider's vertical extent
 *    (`baseY .. baseY + height`) so shots can pass over low cover and still hit tall towers
 *  - `blocks` only says whether anything stands on a line, and makes nothing to say it
 *
 * Ray-origin-inside convention (both `raycast` and `raycast3D`, for circles, AABBs and OBBs alike):
 * a ray that STARTS inside a collider reports a hit at `dist = 0` with the normal pointing back
 * along the ray (`-dir`). Solids are treated as solid from the inside too, which is the conservative
 * answer for line-of-sight and weapon traces.
 *
 * Vertical extent: colliders registered with an explicit `baseY` span `[baseY, baseY + height]`.
 * Colliders without `baseY` keep the legacy hitscan window `[-2, max(12, height)]`
 * (`LEGACY_COLLIDER_MIN_Y` / `LEGACY_COLLIDER_MAX_Y`), so existing scenes never block less than before.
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
  /** Optional world-space Y of the collider's bottom; when set the solid spans `[baseY, baseY + height]`. */
  readonly baseY?: number;
}

export interface CircleCollider {
  readonly kind: 'circle';
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly tag: string;
  readonly height: number;
  /** Optional world-space Y of the collider's bottom; when set the solid spans `[baseY, baseY + height]`. */
  readonly baseY?: number;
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
  /** Optional world-space Y of the collider's bottom; when set the solid spans `[baseY, baseY + height]`. */
  readonly baseY?: number;
}

export type Collider = BoxCollider | CircleCollider | OrientedBoxCollider;

/** Bottom of the legacy vertical window used for colliders registered without `baseY`. */
export const LEGACY_COLLIDER_MIN_Y = -2;
/** Top of the legacy vertical window used for colliders registered without `baseY`. */
export const LEGACY_COLLIDER_MAX_Y = 12;

/** World-space bottom of a collider's vertical extent (see module docs for the legacy default). */
export function colliderMinY(c: Collider): number {
  return c.baseY ?? LEGACY_COLLIDER_MIN_Y;
}

/** World-space top of a collider's vertical extent (see module docs for the legacy default). */
export function colliderMaxY(c: Collider): number {
  return c.baseY !== undefined ? c.baseY + c.height : Math.max(LEGACY_COLLIDER_MAX_Y, c.height);
}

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

/** One actual solver correction. The point and outward normal lie in the XZ footprint plane. */
export interface CircleContact {
  id: string;
  x: number;
  z: number;
  normalX: number;
  normalZ: number;
  penetration: number;
  pass: number;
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

/** Result of `CollisionWorld.raycast3D` (full 3D hit point & normal; `dist` is the 3D ray distance). */
export interface RaycastHit3D {
  dist: number;
  x: number;
  y: number;
  z: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  hitId: string;
  hitTag: string;
  collider: Collider;
}

type InternalCollider = Collider & { _qStamp?: number };

/** Scratch interval for the 2D footprint ray test. `t` is in units of the (possibly non-unit) direction. */
interface RayInterval {
  tEnter: number;
  tExit: number;
  nx: number;
  nz: number;
}

/**
 * Intersect a 2D ray `o + d*t` with a 1D slab `[min, max]`. Handles a zero direction component explicitly
 * (no `0 * Infinity = NaN`): the slab is then either the whole line (origin within) or empty.
 * Writes `[lo, hi]` and the entering-face sign into `st`; returns false when the slab is missed.
 */
function slab1D(o: number, d: number, min: number, max: number, st: { lo: number; hi: number; sign: number }): boolean {
  if (Math.abs(d) < 1e-12) {
    if (o < min || o > max) return false;
    st.lo = -Infinity;
    st.hi = Infinity;
    st.sign = 0;
    return true;
  }
  const inv = 1 / d;
  const t1 = (min - o) * inv;
  const t2 = (max - o) * inv;
  if (t1 <= t2) {
    st.lo = t1;
    st.hi = t2;
    st.sign = -1; // entering through the min face (outward normal -axis)
  } else {
    st.lo = t2;
    st.hi = t1;
    st.sign = 1;
  }
  return true;
}

const slabX = { lo: 0, hi: 0, sign: 0 };
const slabZ = { lo: 0, hi: 0, sign: 0 };

/** Local-space box slab test shared by AABBs and OBBs. Normal is written in local axes. */
function rayVsLocalBox(
  ox: number, oz: number, dx: number, dz: number,
  minX: number, minZ: number, maxX: number, maxZ: number,
  out: RayInterval,
): boolean {
  if (!slab1D(ox, dx, minX, maxX, slabX)) return false;
  if (!slab1D(oz, dz, minZ, maxZ, slabZ)) return false;
  const tEnter = Math.max(slabX.lo, slabZ.lo);
  const tExit = Math.min(slabX.hi, slabZ.hi);
  if (tEnter > tExit) return false;
  out.tEnter = tEnter;
  out.tExit = tExit;
  if (slabX.lo >= slabZ.lo) {
    out.nx = slabX.sign;
    out.nz = 0;
  } else {
    out.nx = 0;
    out.nz = slabZ.sign;
  }
  return true;
}

/** Footprint (XZ) ray interval against any collider; direction may be non-unit or zero. */
function rayVsCollider2D(c: Collider, ox: number, oz: number, dx: number, dz: number, out: RayInterval): boolean {
  if (c.kind === 'circle') {
    const fx = ox - c.x;
    const fz = oz - c.z;
    const cc = fx * fx + fz * fz - c.radius * c.radius;
    const a = dx * dx + dz * dz;
    if (a < 1e-18) {
      if (cc > 0) return false;
      out.tEnter = -Infinity;
      out.tExit = Infinity;
      out.nx = 0;
      out.nz = 0;
      return true;
    }
    const b = fx * dx + fz * dz;
    const disc = b * b - a * cc;
    if (disc < 0) return false;
    const sq = Math.sqrt(disc);
    out.tEnter = (-b - sq) / a;
    out.tExit = (-b + sq) / a;
    const il = 1 / Math.max(1e-6, c.radius);
    out.nx = (fx + dx * out.tEnter) * il;
    out.nz = (fz + dz * out.tEnter) * il;
    return true;
  }
  if (c.kind === 'obb') {
    const rx = ox - c.cx;
    const rz = oz - c.cz;
    const lox = rx * c.cos - rz * c.sin;
    const loz = rx * c.sin + rz * c.cos;
    const ldx = dx * c.cos - dz * c.sin;
    const ldz = dx * c.sin + dz * c.cos;
    if (!rayVsLocalBox(lox, loz, ldx, ldz, -c.halfW, -c.halfD, c.halfW, c.halfD, out)) return false;
    const lnx = out.nx;
    const lnz = out.nz;
    out.nx = lnx * c.cos + lnz * c.sin;
    out.nz = -lnx * c.sin + lnz * c.cos;
    return true;
  }
  return rayVsLocalBox(ox, oz, dx, dz, c.minX, c.minZ, c.maxX, c.maxZ, out);
}

/**
 * Tag of colliders solid to people but not to vehicles (v6.6.0: street furniture a car knocks flying, original
 * Curbside `systems/knockables.ts`: "stops against nothing: they're not solid"). Cars resolve with `VEHICLE_SOLIDS`.
 */
export const PED_ONLY_TAG = 'ped-only';
/** A tag filter meaning "every tag but `PED_ONLY_TAG`" (what a car collides with; `collideVehicleStatic`'s default). */
export const VEHICLE_SOLIDS: readonly string[] = Object.freeze(['!' + PED_ONLY_TAG]);

const passes = (tag: string, filter: readonly string[]): boolean => (filter === VEHICLE_SOLIDS ? tag !== PED_ONLY_TAG : filter.indexOf(tag) >= 0);

export class CollisionWorld {
  private readonly cellSize: number;
  private readonly invCell: number;
  private readonly colliders = new Map<string, InternalCollider>();
  private readonly cells = new Map<number, InternalCollider[]>();
  private readonly colliderCells = new Map<string, number[]>();
  private queryStamp = 0;
  private readonly scratchCandidates: InternalCollider[] = [];
  /** How many `collectRange` found: `scratchCandidates` is not emptied between queries (it would give its memory back). */
  private candidateCount = 0;
  private readonly sweepScratch: ResolveResult = {
    x: 0, z: 0, hit: false, normalX: 0, normalZ: 0, penetration: 0, hitId: null, hitTag: null,
  };
  private readonly rayScratch: RayInterval = { tEnter: 0, tExit: 0, nx: 0, nz: 0 };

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

  /** Put back a collider taken out with `remove` (the same object `get` or an `add…` call returned). */
  readd(c: Collider): void {
    this.insert(c as InternalCollider);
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

  /** `baseY` (optional) is the world Y of the box bottom; see module docs for the default vertical extent. */
  addBox(id: string, minX: number, minZ: number, maxX: number, maxZ: number, tag = 'solid', height = 10, baseY?: number): BoxCollider {
    const c: BoxCollider = {
      kind: 'box',
      id,
      minX: Math.min(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxX: Math.max(minX, maxX),
      maxZ: Math.max(minZ, maxZ),
      tag,
      height,
      baseY,
    };
    this.insert(c);
    return c;
  }

  addBoxCenter(id: string, cx: number, cz: number, width: number, depth: number, tag = 'solid', height = 10, baseY?: number): BoxCollider {
    return this.addBox(id, cx - width * 0.5, cz - depth * 0.5, cx + width * 0.5, cz + depth * 0.5, tag, height, baseY);
  }

  addCircle(id: string, x: number, z: number, radius: number, tag = 'solid', height = 4, baseY?: number): CircleCollider {
    const c: CircleCollider = { kind: 'circle', id, x, z, radius: Math.max(0.05, radius), tag, height, baseY };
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
    baseY?: number,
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
      baseY,
    };
    this.insert(c);
    return c;
  }

  /** Look up a registered collider by id. */
  get(id: string): Collider | undefined {
    return this.colliders.get(id);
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

  /** The colliders whose cells the range touches: the first `candidateCount` of what it returns. */
  private collectRange(minX: number, minZ: number, maxX: number, maxZ: number, tagFilter?: readonly string[]): InternalCollider[] {
    const x0 = Math.floor(minX * this.invCell);
    const z0 = Math.floor(minZ * this.invCell);
    const x1 = Math.floor(maxX * this.invCell);
    const z1 = Math.floor(maxZ * this.invCell);
    const stamp = ++this.queryStamp;
    const out = this.scratchCandidates;
    let n = 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.cells.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const c = bucket[i];
          if (c._qStamp === stamp) continue;
          c._qStamp = stamp;
          if (tagFilter && !passes(c.tag, tagFilter)) continue;
          out[n++] = c;
        }
      }
    }
    this.candidateCount = n;
    return out;
  }

  /** Colliders overlapping the circle. Pass `out` to reuse an array (it is cleared first). */
  queryRadius(x: number, z: number, radius: number, tags?: readonly string[], out?: Collider[]): Collider[] {
    const candidates = this.collectRange(x - radius, z - radius, x + radius, z + radius, tags);
    const hits: Collider[] = out ?? [];
    hits.length = 0;
    for (let k = 0; k < this.candidateCount; k++) {
      const c = candidates[k];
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
   * Performs up to 5 relaxation passes for clean multi-wall corner sliding.
   * Pass `out` to write the result into a reusable object instead of allocating one.
   * Optional contact output is cleared on entry. Each entry records the touching point
   * immediately after its correction, before later walls or relaxation passes can move it.
   */
  resolveCircle(
    x: number, z: number, radius: number,
    tags?: readonly string[], out?: ResolveResult, contacts?: CircleContact[],
  ): ResolveResult {
    if (contacts) contacts.length = 0;
    const filter = tags;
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
      for (let k = 0; k < this.candidateCount; k++) {
        const c = candidates[k];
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
            contacts?.push({
              id: c.id, x: rx - cnx * radius, z: rz - cnz * radius,
              normalX: cnx, normalZ: cnz, penetration: push, pass,
            });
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
            contacts?.push({
              id: c.id, x: rx - cnx * radius, z: rz - cnz * radius,
              normalX: cnx, normalZ: cnz, penetration: push, pass,
            });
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
            contacts?.push({
              id: c.id, x: rx - cnx * radius, z: rz - cnz * radius,
              normalX: cnx, normalZ: cnz, penetration: push, pass,
            });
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

    if (!out) return { x: rx, z: rz, hit, normalX: nx, normalZ: nz, penetration: maxPen, hitId, hitTag };
    out.x = rx;
    out.z = rz;
    out.hit = hit;
    out.normalX = nx;
    out.normalZ = nz;
    out.penetration = maxPen;
    out.hitId = hitId;
    out.hitTag = hitTag;
    return out;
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
    out?: ResolveResult,
  ): ResolveResult {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dz);
    const maxStep = Math.max(0.18, radius * 0.65);
    if (dist <= maxStep) {
      return this.resolveCircle(toX, toZ, radius, tags, out);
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
    const res = this.sweepScratch;
    for (let s = 0; s < steps; s++) {
      this.resolveCircle(cx + stepX, cz + stepZ, radius, tags, res);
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
    if (!out) return { x: cx, z: cz, hit, normalX, normalZ, penetration, hitId, hitTag };
    out.x = cx;
    out.z = cz;
    out.hit = hit;
    out.normalX = normalX;
    out.normalZ = normalZ;
    out.penetration = penetration;
    out.hitId = hitId;
    out.hitTag = hitTag;
    return out;
  }

  /**
   * 2D Raycast from `(ox, oz)` along unit/non-unit direction `(dx, dz)` up to `maxDist`.
   * Ignores vertical extents (pure footprint test). A ray starting inside a collider hits at `dist = 0`
   * with normal `-dir` (see module docs). Pass `out` to reuse a result object.
   */
  raycast(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
    tags?: readonly string[],
    out?: RaycastHit,
  ): RaycastHit | null {
    const len = Math.hypot(dx, dz);
    if (!(len >= 1e-8) || !(maxDist > 0)) return null;
    const ux = dx / len;
    const uz = dz / len;
    const ex = ox + ux * maxDist;
    const ez = oz + uz * maxDist;
    const candidates = this.collectRange(
      Math.min(ox, ex),
      Math.min(oz, ez),
      Math.max(ox, ex),
      Math.max(oz, ez),
      tags,
    );

    const iv = this.rayScratch;
    let bestT = maxDist;
    let best: Collider | null = null;
    let bnx = 0;
    let bnz = 0;
    for (let i = 0; i < this.candidateCount; i++) {
      const c = candidates[i];
      if (!rayVsCollider2D(c, ox, oz, ux, uz, iv)) continue;
      if (iv.tExit < 0) continue; // entirely behind the origin
      const inside = iv.tEnter < 0;
      const t = inside ? 0 : iv.tEnter;
      if (t >= bestT) continue;
      bestT = t;
      best = c;
      bnx = inside ? -ux : iv.nx;
      bnz = inside ? -uz : iv.nz;
    }
    if (!best) return null;
    const hit: RaycastHit = out ?? { dist: 0, x: 0, z: 0, normalX: 0, normalZ: 0, hitId: '', hitTag: '' };
    hit.dist = bestT;
    hit.x = ox + ux * bestT;
    hit.z = oz + uz * bestT;
    hit.normalX = bnx;
    hit.normalZ = bnz;
    hit.hitId = best.id;
    hit.hitTag = best.tag;
    return hit;
  }

  /**
   * Does anything solid stand on the line from a to b? It walks the grid along the line, stops at the first thing it
   * finds and makes nothing, so it is cheap enough to ask every frame (what muffles a sound, who can see whom).
   * Unlike `raycast3D`, a collider without `baseY` is as tall as its `height`: a kerb rail does not count as a house.
   * What is lower than `minHeight` is left out.
   */
  blocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number, tags?: readonly string[], minHeight = 0): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, { invCell, cellSize, rayScratch: iv } = this, stamp = ++this.queryStamp;
    let cx = Math.floor(ax * invCell), cz = Math.floor(az * invCell);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    // Along the line, 0 … 1: how far to cross a cell, and where the next one starts.
    const acrossX = dx === 0 ? Infinity : cellSize / Math.abs(dx), acrossZ = dz === 0 ? Infinity : cellSize / Math.abs(dz);
    let nextX = dx === 0 ? Infinity : ((cx + (dx > 0 ? 1 : 0)) * cellSize - ax) / dx;
    let nextZ = dz === 0 ? Infinity : ((cz + (dz > 0 ? 1 : 0)) * cellSize - az) / dz;
    for (;;) {
      const bucket = this.cells.get(this.cellKey(cx, cz));
      for (let i = 0; bucket && i < bucket.length; i++) {
        const c = bucket[i];
        if (c._qStamp === stamp) continue;
        c._qStamp = stamp;
        if (c.height < minHeight || (tags && !passes(c.tag, tags)) || !rayVsCollider2D(c, ax, az, dx, dz, iv)) continue;
        const from = Math.max(0, iv.tEnter), to = Math.min(1, iv.tExit);
        if (from > to) continue;
        const y0 = ay + dy * from, y1 = ay + dy * to, base = c.baseY ?? 0;
        if (Math.min(y0, y1) <= base + c.height && Math.max(y0, y1) >= base) return true;
      }
      if (Math.min(nextX, nextZ) > 1) return false;
      if (nextX < nextZ) {
        cx += stepX;
        nextX += acrossX;
      } else {
        cz += stepZ;
        nextZ += acrossZ;
      }
    }
  }

  /**
   * 3D raycast from `(ox, oy, oz)` along `(dx, dy, dz)` up to `maxDist` (3D distance). Each collider is an
   * extruded prism spanning `[colliderMinY, colliderMaxY]`, so a ray passing over (or under) a collider keeps
   * travelling and can hit something farther away; rays can also hit a collider's top/bottom face.
   * A ray starting inside a collider hits at `dist = 0` with normal `-dir`. Pass `out` to reuse a result object.
   */
  raycast3D(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    tags?: readonly string[],
    out?: RaycastHit3D,
  ): RaycastHit3D | null {
    const len = Math.hypot(dx, dy, dz);
    if (!(len >= 1e-8) || !(maxDist > 0)) return null;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    const ex = ox + ux * maxDist;
    const ez = oz + uz * maxDist;
    const candidates = this.collectRange(
      Math.min(ox, ex),
      Math.min(oz, ez),
      Math.max(ox, ex),
      Math.max(oz, ez),
      tags,
    );

    const iv = this.rayScratch;
    let bestT = maxDist;
    let best: Collider | null = null;
    let bnx = 0;
    let bny = 0;
    let bnz = 0;
    for (let i = 0; i < this.candidateCount; i++) {
      const c = candidates[i];
      // (ux, uz) is the horizontal part of the 3D unit vector, so footprint t values are 3D distances.
      if (!rayVsCollider2D(c, ox, oz, ux, uz, iv)) continue;
      let lo = iv.tEnter;
      let hi = iv.tExit;
      let nx = iv.nx;
      let ny = 0;
      let nz = iv.nz;
      const minY = colliderMinY(c);
      const maxY = colliderMaxY(c);
      if (Math.abs(uy) < 1e-12) {
        if (oy < minY || oy > maxY) continue;
      } else {
        const v1 = (minY - oy) / uy;
        const v2 = (maxY - oy) / uy;
        const vlo = Math.min(v1, v2);
        const vhi = Math.max(v1, v2);
        if (vlo > lo) {
          lo = vlo;
          nx = 0;
          ny = uy > 0 ? -1 : 1;
          nz = 0;
        }
        if (vhi < hi) hi = vhi;
      }
      if (lo > hi || hi < 0) continue;
      const inside = lo < 0;
      const t = inside ? 0 : lo;
      if (t >= bestT) continue;
      bestT = t;
      best = c;
      if (inside) {
        bnx = -ux;
        bny = -uy;
        bnz = -uz;
      } else {
        bnx = nx;
        bny = ny;
        bnz = nz;
      }
    }
    if (!best) return null;
    const hit: RaycastHit3D = out ?? {
      dist: 0, x: 0, y: 0, z: 0, normalX: 0, normalY: 0, normalZ: 0, hitId: '', hitTag: '', collider: best,
    };
    hit.dist = bestT;
    hit.x = ox + ux * bestT;
    hit.y = oy + uy * bestT;
    hit.z = oz + uz * bestT;
    hit.normalX = bnx;
    hit.normalY = bny;
    hit.normalZ = bnz;
    hit.hitId = best.id;
    hit.hitTag = best.tag;
    hit.collider = best;
    return hit;
  }
}
