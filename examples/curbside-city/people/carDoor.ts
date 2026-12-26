/**
 * The front door of any car (`CarDoor`), found in its own model: the models are closed shells, so the door is the part
 * of the side round the foremost side window, cut out in small squares and drawn again on a hinge, with the dark inside
 * of the car behind it. It is one draw with the car's own material, and only while a door is open.
 */
import * as THREE from 'three/webgpu';
import { CAR_PART_KIND } from '../../../src/assets/vehicleGlb';

/** Squares the side is cut into, m, and how much of it is looked at. */
const CELL = 0.06;
const TALL = 60;
const LONG = 240;
/** A door is this long and tall, cells, at most. */
const DOOR_LONG = 20;
const DOOR_TALL = 28;
const CELLS = DOOR_LONG * DOOR_TALL;
/** How far the hole lies over the side, m, the leaf over the hole, and how thick it is. */
const OVER = 0.008;
const THICK = 0.05;
const INSIDE = [0.012, 0.012, 0.014] as const;
const LINING = [0.05, 0.05, 0.055] as const;

export type Side = 1 | -1;

/** Where a door is, in the car's own space: +X is the car's left, +Z ahead. */
export interface DoorPlace {
  /** 1: on the left. */
  readonly side: Side;
  /** Its front, where the hinge is, and its rear edge. */
  readonly front: number;
  readonly rear: number;
  readonly bottom: number;
  readonly top: number;
  /** How far out the side is there. */
  readonly out: number;
  /** Where the window begins, and the handle just under it. */
  readonly belt: number;
  /** The roof over the seat. */
  readonly roof: number;
}

/** One side of a car, looked at from beside it: how far out it is in every square, and which triangle that is. */
class SideView {
  readonly out = new Float32Array(TALL * LONG).fill(-1);
  readonly tri = new Int32Array(TALL * LONG).fill(-1);
  constructor(geometry: THREE.BufferGeometry, readonly side: Side) {
    const p = geometry.getAttribute('position'), wheel = geometry.getAttribute('aWheelPivot');
    for (let t = 0; t + 2 < p.count; t += 3) {
      if (wheel && wheel.getZ(t) !== 0) continue;
      const ax = p.getX(t) * side, bx = p.getX(t + 1) * side, cx = p.getX(t + 2) * side;
      if (ax < 0 && bx < 0 && cx < 0) continue;
      const ay = p.getY(t) / CELL, by = p.getY(t + 1) / CELL, cy = p.getY(t + 2) / CELL;
      const az = p.getZ(t) / CELL + LONG / 2, bz = p.getZ(t + 1) / CELL + LONG / 2, cz = p.getZ(t + 2) / CELL + LONG / 2;
      const area = (bz - az) * (cy - ay) - (cz - az) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      const y1 = Math.min(TALL - 1, Math.floor(Math.max(ay, by, cy))), z1 = Math.min(LONG - 1, Math.floor(Math.max(az, bz, cz)));
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= y1; y++) for (let z = Math.max(0, Math.floor(Math.min(az, bz, cz))); z <= z1; z++) {
        const py = y + 0.5, pz = z + 0.5;
        const b = ((pz - az) * (cy - ay) - (cz - az) * (py - ay)) / area, c = ((bz - az) * (py - ay) - (pz - az) * (by - ay)) / area;
        if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
        const x = ax + (bx - ax) * b + (cx - ax) * c, i = y * LONG + z;
        if (x > this.out[i]) {
          this.out[i] = x;
          this.tri[i] = t;
        }
      }
    }
  }
}

/** Doors found so far, by model and side. */
const known = new WeakMap<THREE.BufferGeometry, Map<Side, DoorPlace | null>>();

/** The front door on this side of a car, found once for each model. Null when it has no side window to find one by. */
export function doorOf(geometry: THREE.BufferGeometry, side: Side): DoorPlace | null {
  let sides = known.get(geometry);
  if (!sides) known.set(geometry, (sides = new Map()));
  let place = sides.get(side);
  if (place === undefined) sides.set(side, (place = findDoor(geometry, side)));
  return place;
}

function findDoor(geometry: THREE.BufferGeometry, side: Side): DoorPlace | null {
  const kind = geometry.getAttribute('aPartKind');
  if (!kind) return null;
  const { out, tri } = new SideView(geometry, side);
  let widest = 0;
  for (const x of out) widest = Math.max(widest, x);
  // Up and down each column: where the glass of the side is, not of the windscreen or a lamp.
  const from = new Int16Array(LONG).fill(-1), to = new Int16Array(LONG).fill(-1);
  for (let z = 0; z < LONG; z++) for (let y = 12; y < TALL; y++) {
    const i = y * LONG + z;
    if (tri[i] < 0 || kind.getX(tri[i]) !== CAR_PART_KIND.glass || out[i] < widest * 0.62) continue;
    if (from[z] < 0) from[z] = y;
    to[z] = y;
  }
  let head = LONG - 1;
  while (head >= 0 && (from[head] < 0 || to[head] - from[head] < 3)) head--;
  if (head < 0) return null;
  let tail = head;
  while (tail > 0 && from[tail - 1] >= 0 && head - tail < DOOR_LONG - 3) tail--;
  // At least so long that somebody gets through; a little of the frame ahead of the glass and behind it.
  tail = Math.min(tail - 1, head - 13);
  const belt = Math.min(...from.slice(Math.max(0, tail), head + 1).filter((v) => v >= 0)), high = Math.max(...to.slice(tail, head + 1));
  const middle = (head + tail) >> 1, under: number[] = [];
  for (let y = Math.max(2, belt - 12); y < belt; y++) for (let z = Math.max(0, tail); z <= head; z++) if (tri[y * LONG + z] >= 0) under.push(out[y * LONG + z]);
  if (!under.length) return null;
  // The side itself, whatever hangs on it: a mirror, a shelf.
  const x = under.sort((a, b) => a - b)[Math.floor(under.length * 0.6)];
  let bottom = belt;
  for (let y = belt - 1; y >= 4 && out[y * LONG + middle] > x * 0.84; y--) bottom = y;
  let roof = high;
  for (let y = high; y < TALL; y++) if (out[y * LONG + middle] > 0) roof = y;
  return {
    side,
    front: (head + 2 - LONG / 2) * CELL, rear: (tail - LONG / 2) * CELL,
    bottom: Math.max(bottom, high + 1 - DOOR_TALL) * CELL, top: (high + 1) * CELL,
    out: x, belt: belt * CELL, roof: (roof + 1) * CELL,
  };
}

const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const;

/** A car's door, open or shut. It hangs in the car's own space; the game puts it there with {@link CarDoor.on}. */
export class CarDoor {
  readonly mesh: THREE.Mesh;
  /** Where the hinge is and how far round it is, for a hand on the handle: `turn` rad from shut. */
  place: DoorPlace | null = null;
  private readonly shut = new Float32Array(CELLS * 3 * 6 * 3);
  private readonly level = new Float32Array(CELLS * 3 * 6 * 3);
  private leaf = 0;
  private count = 0;
  private turned = 0;
  private of: THREE.BufferGeometry | null = null;

  constructor(private readonly none: THREE.Material) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), none);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'car-door';
  }

  /** Cut a door out before somebody wants it. Do it while the game loads: the first ones take a browser far longer. */
  ready(car: THREE.BufferGeometry, place: DoorPlace): void {
    if (this.of === car && this.mesh.userData.side === place.side) return;
    this.cut(car, place);
    this.of = car;
    this.mesh.userData.side = place.side;
  }

  /** Hang this door of a car, ready to open. */
  on(car: THREE.Mesh, place: DoorPlace): void {
    this.ready(car.geometry, place);
    this.place = place;
    // The car's own look: its paint, dirt and light.
    this.mesh.material = car.material;
    this.mesh.onBeforeRender = car.onBeforeRender;
    car.parent!.add(this.mesh);
    this.mesh.position.copy(car.position);
    this.mesh.quaternion.copy(car.quaternion);
    this.mesh.receiveShadow = car.receiveShadow;
    this.turned = -1;
    this.open(0);
  }

  /** Rad from shut. At 0 the car is as it always is. */
  open(turn: number): void {
    this.mesh.visible = turn > 0.004;
    if (Math.abs(turn - this.turned) < 1e-4 || !this.place) return;
    this.turned = turn;
    if (!this.mesh.visible) return;
    const { side, front, out } = this.place, a = turn * side, s = Math.sin(a), c = Math.cos(a), hx = out * side;
    const g = this.mesh.geometry, p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute;
    const at = p.array as Float32Array, up = n.array as Float32Array, { shut, level } = this;
    // The rear edge swings out: a turn about the upright hinge at the front.
    for (let i = this.leaf * 3; i < this.count * 3; i += 3) {
      const x = shut[i] - hx, z = shut[i + 2] - front;
      at[i] = hx + x * c - z * s;
      at[i + 2] = front + x * s + z * c;
      up[i] = level[i] * c - level[i + 2] * s;
      up[i + 2] = level[i] * s + level[i + 2] * c;
    }
    p.needsUpdate = n.needsUpdate = true;
  }

  get angle(): number { return Math.max(0, this.turned); }

  /** Nobody uses it any more. */
  off(): void {
    this.mesh.visible = false;
    this.mesh.removeFromParent();
    this.mesh.material = this.none;
    this.mesh.onBeforeRender = () => {};
    this.place = null;
  }

  dispose(): void {
    this.off();
    this.mesh.geometry.dispose();
  }

  /** Stripes and lettering go on over the door: where on the car's picture triangle `t` has this height and length. */
  private lettering(from: THREE.BufferGeometry, t: number, y: number, z: number, into: Float32Array, at: number): void {
    const p = from.getAttribute('position'), uv = from.getAttribute('aDecalUv');
    const ay = p.getY(t), az = p.getZ(t), by = p.getY(t + 1) - ay, bz = p.getZ(t + 1) - az, cy = p.getY(t + 2) - ay, cz = p.getZ(t + 2) - az, area = bz * cy - cz * by;
    if (Math.abs(area) < 1e-9) return;
    // A square reaches a little over its triangle; a sliver's own say ends near it.
    const near = (v: number): number => Math.max(-1, Math.min(2, v));
    const b = near(((z - az) * cy - cz * (y - ay)) / area), c = near((bz * (y - ay) - (z - az) * by) / area);
    into[at] = uv.getX(t) + (uv.getX(t + 1) - uv.getX(t)) * b + (uv.getX(t + 2) - uv.getX(t)) * c;
    into[at + 1] = uv.getY(t) + (uv.getY(t + 1) - uv.getY(t)) * b + (uv.getY(t + 2) - uv.getY(t)) * c;
  }

  /** Cut the squares of a door out of the side: the hole, then the leaf's outside and its lining. */
  private cut(from: THREE.BufferGeometry, d: DoorPlace): void {
    const view = new SideView(from, d.side), { out, tri } = view, { shut, level } = this;
    const z0 = Math.round(d.rear / CELL + LONG / 2), z1 = Math.min(z0 + DOOR_LONG, Math.round(d.front / CELL + LONG / 2)), y0 = Math.round(d.bottom / CELL), y1 = Math.min(y0 + DOOR_TALL, Math.round(d.top / CELL));
    // How far out a corner between four squares is, and the squares that belong to the door.
    const has = (y: number, z: number): boolean => out[y * LONG + z] > d.out * 0.55 && out[y * LONG + z] < d.out + 0.05;
    const corner = (y: number, z: number): number => {
      let sum = 0, n = 0;
      for (const [j, i] of [[y, z], [y - 1, z], [y, z - 1], [y - 1, z - 1]]) if (j >= y0 && j < y1 && i >= z0 && i < z1 && has(j, i)) {
        sum += out[j * LONG + i];
        n++;
      }
      return n ? sum / n : d.out;
    };
    const names = ['aPartColor', 'aPartKind', 'aWheelPivot', 'aDecalUv'] as const, read = names.map((k) => from.getAttribute(k)), stride = 9;
    let g = this.mesh.geometry;
    if (!g.getAttribute('position')) {
      const parts = new THREE.InterleavedBuffer(new Float32Array(CELLS * 3 * 6 * stride), stride);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shut.length), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(shut.length), 3).setUsage(THREE.DynamicDrawUsage));
      let o = 0;
      for (let k = 0; k < names.length; k++) {
        g.setAttribute(names[k], new THREE.InterleavedBufferAttribute(parts, read[k].itemSize, o));
        o += read[k].itemSize;
      }
    }
    const tags = (g.getAttribute('aPartColor') as THREE.InterleavedBufferAttribute).data, tag = tags.array as Float32Array;
    let v = 0;
    const layer = (deep: number, faces: 1 | -1, look: readonly number[] | null): void => {
      for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
        if (!has(y, z)) continue;
        const t = tri[y * LONG + z], corners = [corner(y, z), corner(y, z + 1), corner(y + 1, z + 1), corner(y + 1, z)];
        const dz = (corners[1] + corners[2] - corners[0] - corners[3]) / (2 * CELL), dy = (corners[2] + corners[3] - corners[0] - corners[1]) / (2 * CELL), l = Math.hypot(1, dy, dz);
        for (let q = 0; q < 6; q++) {
          // Seen from outside a triangle goes round the other way than from inside.
          const [cz, cy] = CORNERS[d.side * faces > 0 ? 5 - q : q], x = corners[cy ? 3 - cz : cz] + deep;
          shut[v * 3] = x * d.side;
          shut[v * 3 + 1] = (y + cy) * CELL;
          shut[v * 3 + 2] = (z + cz - LONG / 2) * CELL;
          level[v * 3] = (d.side * faces) / l;
          level[v * 3 + 1] = (-dy * faces) / l;
          level[v * 3 + 2] = (-dz * faces) / l;
          const o = v * stride;
          for (let c = 0; c < 3; c++) tag[o + c] = look ? look[c] : read[0].getComponent(t, c);
          tag[o + 3] = look ? CAR_PART_KIND.other : read[1].getX(t);
          tag[o + 4] = tag[o + 5] = tag[o + 6] = 0;
          tag[o + 7] = tag[o + 8] = -1;
          if (!look && read[3].getX(t) >= 0) this.lettering(from, t, (y + cy) * CELL, (z + cz - LONG / 2) * CELL, tag, o + 7);
          v++;
        }
      }
    };
    layer(OVER, 1, INSIDE);
    this.leaf = v;
    layer(OVER * 2, 1, null);
    layer(OVER * 2 - THICK, -1, LINING);
    this.count = v;
    (g.getAttribute('position').array as Float32Array).set(shut);
    (g.getAttribute('normal').array as Float32Array).set(level);
    g.setDrawRange(0, v);
    g.getAttribute('position').needsUpdate = g.getAttribute('normal').needsUpdate = tags.needsUpdate = true;
  }
}
