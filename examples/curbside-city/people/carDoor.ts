/**
 * The front door of any car (`CarDoor`), found in its own model: the models are closed shells, so the door is the part
 * of the side round the foremost side window, cut out in small squares and drawn again on a hinge, with the dark inside
 * of the car behind it. It is one draw with the car's own material, and only while a door is open. The graphics card
 * turns the leaf, as it turns the front wheels: about the hinge, by the angle the car's material steers with. So nothing
 * is sent again while it swings, and the dirt, which goes by where a point is on the car, stays where it is.
 */
import * as THREE from 'three/webgpu';
import { CarPartMaterial } from '../../../src/assets/carShading';
import { CAR_PART_KIND } from '../../../src/assets/vehicleGlb';
import { openCabin, type Piece } from './carCabin';

/** Squares the side is cut into, m, and how much of it is looked at. */
const CELL = 0.06;
const TALL = 60;
const LONG = 240;
/** A door is this long and tall, cells, at most. */
const DOOR_LONG = 20;
const DOOR_TALL = 28;
/** How far the hole lies over the side, m, the leaf over the hole, and how thick it is. */
const OVER = 0.008;
const THICK = 0.05;
const INSIDE = [0.012, 0.012, 0.014] as const;
const LINING = [0.05, 0.05, 0.055] as const;
/** What is seen in the dark: the seat, and the step under it. */
const SEAT = [0.085, 0.088, 0.1] as const;
const STEP = [0.045, 0.045, 0.05] as const;
/** A front wheel's arch goes this far over the tyre, m: the door ends there. */
const ARCH = 0.15;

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
const TAGS = ['aPartColor', 'aPartKind', 'aWheelPivot', 'aDecalUv'] as const;
const STRIDE = 9;

/** The front wheel a door may lie over: its middle and how far from there the arch is. */
function archOf(car: THREE.BufferGeometry, side: Side): { y: number; z: number; r: number } | null {
  const hub = car.getAttribute('aWheelPivot'), r = (car.userData.wheelRadius as number | undefined) ?? 0;
  if (!hub || r <= 0) return null;
  for (let i = 0; i < hub.count; i += 3) if (hub.getZ(i) > 0.5 && hub.getX(i) * side > 0) return { y: r, z: hub.getY(i), r: r + ARCH };
  return null;
}

/** Stripes and lettering go on over the door: where on the car's picture triangle `t` has this height and length. */
function lettering(from: THREE.BufferGeometry, t: number, y: number, z: number, into: number[]): void {
  const p = from.getAttribute('position'), uv = from.getAttribute('aDecalUv');
  const ay = p.getY(t), az = p.getZ(t), by = p.getY(t + 1) - ay, bz = p.getZ(t + 1) - az, cy = p.getY(t + 2) - ay, cz = p.getZ(t + 2) - az, area = bz * cy - cz * by;
  if (Math.abs(area) < 1e-9) return;
  // A square reaches a little over its triangle; a sliver's own say ends near it.
  const near = (v: number): number => Math.max(-1, Math.min(2, v));
  const b = near(((z - az) * cy - cz * (y - ay)) / area), c = near((bz * (y - ay) - (z - az) * by) / area);
  into[0] = uv.getX(t) + (uv.getX(t + 1) - uv.getX(t)) * b + (uv.getX(t + 2) - uv.getX(t)) * c;
  into[1] = uv.getY(t) + (uv.getY(t + 1) - uv.getY(t)) * b + (uv.getY(t + 2) - uv.getY(t)) * c;
}

/**
 * Cut the squares of a door out of a car's side: the hole, then the leaf's outside and its lining. Into `old` when it
 * has room for them, else into a geometry of just that size. With `open` there is no hole drawn on the side: its pieces
 * go in there, for a car that is really open.
 */
export function cutDoor(from: THREE.BufferGeometry, d: DoorPlace, old: THREE.BufferGeometry | null = null, open: Piece[] | null = null): THREE.BufferGeometry {
  const { out, tri } = new SideView(from, d.side), kind = from.getAttribute('aPartKind'), arch = archOf(from, d.side);
  const z0 = Math.round(d.rear / CELL + LONG / 2), z1 = Math.min(z0 + DOOR_LONG, Math.round(d.front / CELL + LONG / 2)), y0 = Math.round(d.bottom / CELL), y1 = Math.min(y0 + DOOR_TALL, Math.round(d.top / CELL)), belt = Math.round(d.belt / CELL);
  const has = (y: number, z: number): boolean => y >= y0 && y < y1 && z >= z0 && z < z1 && out[y * LONG + z] > d.out * 0.55 && out[y * LONG + z] < d.out + 0.05;
  // The window ends along a line, and the pillar ahead of it stays on the car: from its foremost glass at the bottom to that at the top.
  const glass = (y: number): number => { for (let z = z1 - 1; z >= z0; z--) if (has(y, z) && kind.getX(tri[y * LONG + z]) === CAR_PART_KIND.glass) return z + 1; return -1; };
  let low = belt, high = y1 - 1;
  while (low < high && glass(low) < 0) low++;
  while (high > low && glass(high) < 0) high--;
  const foot = glass(low), slope = high > low ? (glass(high) - foot) / (high - low) : 0;
  const ends = (y: number): number => (y < belt || foot < 0 ? z1 : Math.min(z1, foot + slope * (y - low - 0.5)));
  // Which square of the side is seen in a square of the door; -1: none. Behind a mirror and at the pillar it is the glass beside it.
  const seen = (y: number, z: number): number => {
    const m = (z + 0.5 - LONG / 2) * CELL, h = (y + 0.5) * CELL;
    if (arch && h < arch.y + arch.r && (m > arch.z || Math.hypot(m - arch.z, h - arch.y) < arch.r)) return -1;
    if (z >= Math.max(ends(y), ends(y + 1))) return -1;
    if (y < low || y > high) return has(y, z) ? y * LONG + z : -1;
    for (let k = z; k > z - 6; k--) if (has(y, k) && (k === z || kind.getX(tri[y * LONG + k]) === CAR_PART_KIND.glass) && !(z > (z0 + z1) / 2 && kind.getX(tri[y * LONG + k]) === CAR_PART_KIND.paint)) return y * LONG + k;
    return -1;
  };
  const cells = new Int32Array(DOOR_LONG * DOOR_TALL).fill(-1);
  let leaf = 0, hole = 0;
  for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
    const c = (cells[(y - y0) * DOOR_LONG + z - z0] = seen(y, z));
    if (c < 0) continue;
    leaf++;
    if (kind.getX(tri[c]) !== CAR_PART_KIND.glass) hole++;
  }
  // How far out a corner between four squares is, and where: on the window's line and on the arch, not beyond.
  const at = (y: number, z: number): number => (y >= y0 && y < y1 && z >= z0 && z < z1 ? cells[(y - y0) * DOOR_LONG + z - z0] : -1);
  const corner = (y: number, z: number): number => {
    let sum = 0, n = 0;
    for (const c of [at(y, z), at(y - 1, z), at(y, z - 1), at(y - 1, z - 1)]) if (c >= 0) {
      sum += out[c];
      n++;
    }
    return n ? sum / n : d.out;
  };
  const place = [0, 0];
  const put = (y: number, z: number): void => {
    place[0] = y * CELL;
    place[1] = (Math.min(z, y > belt ? ends(y) : z1) - LONG / 2) * CELL;
    if (!arch) return;
    const h = place[0] - arch.y, l = place[1] - arch.z, far = Math.hypot(h, l);
    if (far >= arch.r || far < 1e-6 || (h < 0 && l > 0)) return;
    place[0] = arch.y + (h * arch.r) / far;
    place[1] = arch.z + (l * arch.r) / far;
  };
  if (open) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
    if (at(y, z) < 0) continue;
    const from = z;
    while (at(y, z + 1) >= 0) z++;
    const q: number[] = [];
    for (const [cy, cz] of [[y, from], [y, z + 1], [y + 1, z + 1], [y + 1, from]]) {
      put(cy, cz);
      // Each row goes to the arch at its own heights, or wedges of the side would stay between them.
      const h = cy * CELL - (arch?.y ?? 0);
      if (arch && place[0] !== cy * CELL && Math.abs(h) < arch.r) place[1] = arch.z - Math.sqrt(arch.r * arch.r - h * h);
      // A ledge that lies just along an edge goes with it.
      q.push(cy * CELL + (cy > y ? 0.002 : -0.002), place[1]);
    }
    open.push(q);
  }
  const count = (hole + leaf * 2) * 6, read = TAGS.map((k) => from.getAttribute(k));
  let g = old;
  if (!g || g.getAttribute('position').count < count) {
    old?.dispose();
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const parts = new THREE.InterleavedBuffer(new Float32Array(count * STRIDE), STRIDE);
    let o = 0;
    for (let k = 0; k < TAGS.length; k++) {
      g.setAttribute(TAGS[k], new THREE.InterleavedBufferAttribute(parts, read[k].itemSize, o));
      o += read[k].itemSize;
    }
  }
  const position = g.getAttribute('position'), normal = g.getAttribute('normal'), tags = (g.getAttribute('aPartColor') as THREE.InterleavedBufferAttribute).data, tag = tags.array as Float32Array;
  // What is seen of the seat: its cushion, its back and the step in front of it.
  const sits = (d.front + d.rear) / 2 - 0.25, cushion = Math.min(d.belt - 0.42, d.roof - 0.9);
  const inside = (y: number, z: number): readonly number[] => {
    const h = (y + 0.5) * CELL, m = (z + 0.5 - LONG / 2) * CELL - sits;
    if (h < d.bottom + CELL * 1.5) return STEP;
    return (h > cushion - 0.24 && h < cushion - 0.06 && m > -0.3 && m < 0.32) || (h >= cushion - 0.06 && m > -0.34 + (h - cushion) * -0.15 && m < -0.16 + (h - cushion) * -0.15) ? SEAT : INSIDE;
  };
  const uv = [-1, -1];
  let v = 0;
  const layer = (deep: number, faces: 1 | -1, look: ((y: number, z: number) => readonly number[]) | null, turns: boolean): void => {
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
      const cell = at(y, z);
      if (cell < 0) continue;
      const t = tri[cell], own = read[1].getX(t);
      // Through the window the car's own seats are seen as ever.
      if (!turns && own === CAR_PART_KIND.glass) continue;
      const corners = [corner(y, z), corner(y, z + 1), corner(y + 1, z + 1), corner(y + 1, z)], colour = look?.(y, z);
      const dz = (corners[1] + corners[2] - corners[0] - corners[3]) / (2 * CELL), dy = (corners[2] + corners[3] - corners[0] - corners[1]) / (2 * CELL), l = Math.hypot(1, dy, dz);
      for (let q = 0; q < 6; q++) {
        // Seen from outside a triangle goes round the other way than from inside.
        const [cz, cy] = CORNERS[d.side * faces > 0 ? 5 - q : q];
        put(y + cy, z + cz);
        position.setXYZ(v, (corners[cy ? 3 - cz : cz] + deep) * d.side, place[0], place[1]);
        normal.setXYZ(v, (d.side * faces) / l, (-dy * faces) / l, (-dz * faces) / l);
        const o = v * STRIDE;
        for (let c = 0; c < 3; c++) tag[o + c] = colour ? colour[c] : read[0].getComponent(t, c);
        tag[o + 3] = colour ? CAR_PART_KIND.other : own;
        // The hinge, for whatever turns with the steering.
        tag[o + 4] = turns ? d.out * d.side : 0;
        tag[o + 5] = turns ? d.front : 0;
        tag[o + 6] = turns ? 1 : 0;
        uv[0] = uv[1] = -1;
        if (!look && read[3].getX(t) >= 0) lettering(from, t, place[0], place[1], uv);
        tag[o + 7] = uv[0];
        tag[o + 8] = uv[1];
        v++;
      }
    }
  };
  if (!open) layer(OVER, 1, inside, false);
  layer(OVER * 2, 1, null, true);
  layer(OVER * 2 - THICK, -1, () => LINING, true);
  g.setDrawRange(0, v);
  // Whatever way it stands, it is within this.
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(d.out * d.side, (d.top + d.bottom) / 2, d.front), Math.hypot(d.front - d.rear + 0.1, (d.top - d.bottom) / 2));
  position.needsUpdate = normal.needsUpdate = tags.needsUpdate = true;
  return g;
}

/** A car's door, open or shut. It hangs in the car's own space; the game puts it there with {@link CarDoor.on}. */
export class CarDoor {
  readonly mesh: THREE.Mesh;
  /** Where it hangs now; null: on no car. */
  place: DoorPlace | null = null;
  private turned = 0;
  private of: THREE.BufferGeometry | null = null;
  private side: Side = 1;
  /** The model really open there, for a door that has a cabin; the mesh that wears it now, and the model it had. */
  private opened: THREE.BufferGeometry | null = null;
  private wears: THREE.Mesh | null = null;
  /** What is to be cut out of the car for it, and by which door, until that is done. */
  private hole: Piece[] | null = null;
  private at: DoorPlace | null = null;
  private car: THREE.Mesh | null = null;

  /**
   * `cut`: a door that is cut out already, for the one place it has; without one it is cut again for every other car.
   * `cabin`: whether the car is really open there, with its cabin to be seen, while the door is.
   */
  constructor(private readonly none: THREE.Material, private readonly cut: THREE.BufferGeometry | null = null, private readonly cabin: (place: DoorPlace) => boolean = () => false) {
    this.mesh = new THREE.Mesh(cut ?? new THREE.BufferGeometry(), none);
    this.mesh.visible = false;
    this.mesh.name = 'car-door';
  }

  /** Cut a door out before somebody wants it. Do it while the game loads: the first ones take a browser far longer. */
  ready(car: THREE.BufferGeometry, place: DoorPlace): void {
    if (this.cut || (this.of === car && this.side === place.side)) return;
    const hole: Piece[] | null = this.cabin(place) ? [] : null;
    this.mesh.geometry = cutDoor(car, place, this.mesh.geometry.hasAttribute('position') ? this.mesh.geometry : null, hole);
    this.shell();
    this.opened?.dispose();
    this.opened = null;
    this.hole = hole;
    this.at = place;
    this.of = car;
    this.side = place.side;
  }

  /** The cabin, once there is a way in: in another frame than the door, for neither is done in no time. */
  cabinReady(): void {
    if (!this.hole || !this.of) return;
    this.opened = openCabin(this.of, this.at!, this.hole);
    known.set(this.opened, known.get(this.of)!);
    this.hole = null;
  }

  /** The car as it is modelled again, unless it has become another one meanwhile. */
  private shell(): void {
    if (this.wears && this.wears.geometry === this.opened) this.wears.geometry = this.of!;
    this.wears = null;
  }

  /** Hang this door of a car, ready to open. */
  on(car: THREE.Mesh, place: DoorPlace): void {
    this.shell();
    this.ready(car.geometry, place);
    this.car = car;
    this.place = place;
    // The car's own look: its paint, dirt and light. What its wheels are turned by turns the door.
    const material = car.material, looks = car.onBeforeRender;
    this.mesh.material = material;
    this.mesh.onBeforeRender = (...of) => {
      looks.apply(car, of);
      if (!(material instanceof CarPartMaterial)) return;
      material.steerNormalNode.value = -this.turned * place.side;
      material.wheelRollNode.value.set(1, 0, 0);
    };
    car.parent!.add(this.mesh);
    this.mesh.position.copy(car.position);
    this.mesh.quaternion.copy(car.quaternion);
    this.mesh.receiveShadow = car.receiveShadow;
    this.open(0);
  }

  /** Rad from shut. At 0 the car is as it always is. */
  open(turn: number): void {
    this.turned = Math.max(0, turn);
    this.mesh.visible = this.place !== null && turn > 0.004;
    if (this.mesh.visible) this.cabinReady();
    if (!this.opened) return;
    if (!this.mesh.visible) this.shell();
    else if (this.car && this.car.geometry === this.of) (this.wears = this.car).geometry = this.opened;
  }

  /** How far it stands open, rad. */
  get angle(): number { return this.turned; }

  /** Nobody uses it any more. */
  off(): void {
    this.turned = 0;
    this.shell();
    this.car = null;
    this.mesh.visible = false;
    this.mesh.removeFromParent();
    this.mesh.material = this.none;
    this.mesh.onBeforeRender = () => {};
    this.place = null;
  }

  dispose(): void {
    this.off();
    this.opened?.dispose();
    this.mesh.geometry.dispose();
  }
}
