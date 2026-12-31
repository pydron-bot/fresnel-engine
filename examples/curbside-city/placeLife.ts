/**
 * What goes on where (v0.99.25): road works and deliveries in the streets, the snowplough and hunters on Northridge,
 * and people at the places each map has: food carts in the City, anglers and beachgoers on Low Key, dockers in Port
 * Sterling, campers and mill hands on Northridge. After the original's `scenes/roadCrews.ts`, `doubleParking.ts`,
 * `vendors.ts`, `seaside.ts` and `northridgeScenes.ts`.
 */
import * as THREE from 'three/webgpu';
import type { SidewalkCrowdSim, SidewalkPed, TrafficAgent, TrafficSystem } from '../../src/kits/urban/index';
import type { Outfit as CharacterOutfit } from '../../src/kits/characters/index';
import type { ActiveCityScene, CityLifeStepDeps, CurbsideMapId } from './livingCity';
import { walkTo, type CityServices } from './cityServices';
import { ROOM_TO_PASS, VERGE } from './laneTrack';
import { face, passerBy, stand0, within } from './streetRows';
import { placeFor } from './places/index';
import { trailLines } from './foliage/plan';

type Look = NonNullable<CharacterOutfit['look']>;
const look = (o: Partial<Look>): Look => ({ hair: 0, hat: 0, back: 0, pattern: 0, ...o });
/** Hi-vis over a dark shirt, and a cap for a hard hat. */
const CREW: CharacterOutfit = { shirt: 0x2a3340, pants: 0x2a3340, shoes: 0x1a1512, hair: 0x261c15, skin: 0xc98f66, accent: 0xffd21a, look: look({ hat: 2, back: 3, pattern: 4 }) };
const COURIER: CharacterOutfit = { shirt: 0x6b4a2b, pants: 0x3a2a1c, shoes: 0x1a1512, hair: 0x261c15, skin: 0xd9a074, accent: 0xe0b04a, look: look({ hat: 2 }) };
const VENDOR: CharacterOutfit = { shirt: 0xf2efe6, pants: 0x3b3b44, shoes: 0x1a1512, hair: 0x261c15, skin: 0xc98f66, accent: 0xd6452b, look: look({ hat: 2 }) };
const HUNTER: CharacterOutfit = { shirt: 0x4f5a36, pants: 0x3a3a2c, shoes: 0x2a1d14, hair: 0x3a2618, skin: 0xe0ac84, accent: 0xff6a10, look: look({ hat: 2, pattern: 4 }) };
const ANGLER: CharacterOutfit = { shirt: 0x56684a, pants: 0x4a4436, shoes: 0x2a2a22, hair: 0x6a6258, skin: 0xd9a074, accent: 0xb8a878, look: look({ hat: 2 }) };
const BEACH: CharacterOutfit[] = [
  { shirt: 0xff7a59, pants: 0x2ec4b6, shoes: 0xe0ac84, hair: 0x5a3a20, skin: 0xe0ac84 },
  { shirt: 0xffd23f, pants: 0x3a86c8, shoes: 0x8a5a3c, hair: 0x15100d, skin: 0x8a5a3c },
];
const CAMPER: CharacterOutfit = { shirt: 0x8a3b2e, pants: 0x3c4454, shoes: 0x3a2a1c, hair: 0x5a3a20, skin: 0xe0ac84, accent: 0xd9c08a };

const HIKERS: CharacterOutfit[] = [
  { shirt: 0xc8553d, pants: 0x4a4a3a, shoes: 0x4a2f1c, hair: 0x5a3a20, skin: 0xe0ac84, accent: 0x2f6f8f, look: look({ hat: 2, back: 1 }) },
  { shirt: 0x3f7f8c, pants: 0x3a3d30, shoes: 0x3a2a1c, hair: 0x15100d, skin: 0x8a5a3c, accent: 0xe0a030, look: look({ hat: 0, back: 1 }) },
];
/** Grey shirt, green trousers, a flat hat. */
const RANGER: CharacterOutfit = { shirt: 0x8d8f86, pants: 0x3d4a32, shoes: 0x2a1d14, hair: 0x3a2618, skin: 0xc98f66, accent: 0xb59a5e, look: look({ hat: 3 }) };

const ORANGE = 0xf26a1b;
const WHITE = 0xf2f2ee;
const CARDBOARD = 0xb98a56;
/** The road closed in front of the works truck, m, and the cones round it. */
const SITE = 12;
const CONES = 12;
const WORKS_FOR = 120;
const TRIPS = 3;
/** People at a place come and go out of sight, or this far off, m. */
const SHOW = [22, 58] as const;
const UNSEEN_FROM = 46;
const DROP = 74;
/** Of the crowd, how many may be at such places at once. */
const SHARE = 0.12;
const SERVE = 4.5;
const QUEUE = 3;

// --- Things people carry and set down --------------------------------------------------------------------------------

/** Boxes and cones for the scenes near the player: two draws, whatever is about. */
export class SceneProps {
  readonly boxes: THREE.InstancedMesh;
  readonly cones: THREE.InstancedMesh;
  private readonly at = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private nBox = 0;
  private nCone = 0;

  constructor(scene: THREE.Scene) {
    const mat = () => new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.75 });
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(), 40);
    this.cones = new THREE.InstancedMesh(new THREE.ConeGeometry(0.21, 0.72, 10).translate(0, 0.36, 0), mat(), CONES * 2);
    this.boxes.name = 'scene-boxes';
    this.cones.name = 'scene-cones';
    for (const m of [this.boxes, this.cones]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, this.tint.set(ORANGE));
      m.frustumCulled = false;
      m.visible = false;
      scene.add(m);
    }
  }

  begin(): void {
    this.nBox = this.nCone = 0;
  }

  /** A box `w` × `h` × `l` m, its middle at (x, y, z), turned `yaw` and tipped `pitch`. */
  box(x: number, y: number, z: number, yaw: number, w: number, h: number, l: number, color: number, pitch = 0, roll = 0): void {
    if (this.nBox >= this.boxes.instanceMatrix.count) return;
    this.at.position.set(x, y, z);
    this.at.rotation.set(pitch, yaw, roll, 'YXZ');
    this.at.scale.set(w, h, l);
    this.put(this.boxes, this.nBox++, color);
  }

  cone(x: number, y: number, z: number, tip = 0, yaw = 0): void {
    if (this.nCone >= this.cones.instanceMatrix.count) return;
    this.at.position.set(x, y, z);
    this.at.rotation.set(tip, yaw, 0, 'YXZ');
    this.at.scale.setScalar(1);
    this.put(this.cones, this.nCone++, ORANGE);
  }

  private put(m: THREE.InstancedMesh, i: number, color: number): void {
    this.at.updateMatrix();
    m.setMatrixAt(i, this.at.matrix);
    m.setColorAt(i, this.tint.set(color));
  }

  end(): void {
    for (const [m, n] of [[this.boxes, this.nBox], [this.cones, this.nCone]] as const) {
      m.visible = n > 0;
      m.count = n;
      if (n === 0) continue;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }
}

// --- Places --------------------------------------------------------------------------------------------------------

export interface LifePlace {
  kind: 'stall' | 'camp' | 'picnic' | 'mill' | 'dock' | 'trail' | 'ranger';
  x: number;
  z: number;
  heading: number;
  /** A walk's points, from this one to its end. */
  way?: readonly (readonly [number, number])[];
}

/** The places a map file has for people to be at. */
export function placesOf(map: { props?: { kind: string; x: number; z: number; heading?: number }[]; piers?: { x: number; z: number; rot?: number }[]; surfaces?: Parameters<typeof trailLines>[0] }, id: CurbsideMapId): LifePlace[] {
  const out: LifePlace[] = [];
  const KIND: Record<string, LifePlace['kind']> = {
    food_cart_hotdog: 'stall', food_cart_coffee: 'stall', fruit_stand: 'stall', campfire: 'camp', picnic_table: 'picnic', log_deck: 'mill', lumber_stack: 'mill',
  };
  for (const p of map.props ?? []) if (KIND[p.kind]) out.push({ kind: KIND[p.kind], x: p.x, z: p.z, heading: p.heading ?? 0 });
  const { docks, posts = [] } = placeFor(id).life;
  if (docks) for (const p of map.piers ?? []) out.push({ kind: 'dock', x: p.x, z: p.z, heading: p.rot ?? 0 });
  // A walk is met at either end.
  for (const t of trailLines(map.surfaces ?? [])) for (const way of [t, [...t].reverse()]) out.push({ kind: 'trail', x: way[0][0], z: way[0][1], heading: 0, way });
  for (const p of posts) out.push({ kind: 'ranger', ...p });
  return out;
}

type SpotKind = LifePlace['kind'] | 'angler' | 'beach';
const OPEN: Record<SpotKind, (h: number) => boolean> = {
  stall: (h) => h > 7 && h < 23,
  camp: (h) => h > 16 || h < 1.5,
  picnic: (h) => h > 10 && h < 19,
  mill: (h) => h > 6 && h < 18,
  dock: () => true,
  trail: (h) => h > 6.5 && h < 19.5,
  ranger: (h) => h > 7 && h < 20,
  angler: (h) => h > 5 && h < 21,
  beach: (h) => h > 9 && h < 18.8,
};

interface Spot {
  kind: SpotKind;
  x: number;
  z: number;
  /** The way whoever is there looks: the sea, the customers, the fire. */
  yaw: number;
  crew: SidewalkPed[];
  queue: SidewalkPed[];
  clock: number;
  next: number;
  /** Where a load is carried to, and which way the carrier is going. */
  toX: number;
  toZ: number;
  loaded: boolean;
  /** Walkers: their points, which they make for (below nothing on the way back), and when they walk on. */
  way: readonly (readonly [number, number])[];
  leg: number;
  rest: number;
}

interface Cone { x: number; z: number; vx: number; vz: number; tip: number }

export class PlaceLife {
  readonly props: SceneProps;
  readonly spots: Spot[] = [];
  private scanIn = 1;
  private cones: Cone[] = [];
  private conesOf = '';
  private shotIn = 12;

  constructor(
    scene: THREE.Scene,
    private readonly scenes: ActiveCityScene[],
    private readonly services: CityServices,
    private readonly borrowPed: (crowd: SidewalkCrowdSim, x: number, z: number) => SidewalkPed | null,
    private readonly borrowCar: (traffic: TrafficSystem, x: number, z: number, archetype: TrafficAgent['archetype']) => TrafficAgent | null,
    private readonly rand: () => number,
  ) {
    this.props = new SceneProps(scene);
  }

  private between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }

  private carry(p: SidewalkPed, deps: CityLifeStepDeps, w = 0.42, color = CARDBOARD): void {
    this.props.box(p.x + Math.sin(p.yaw) * 0.42, deps.surfaceY(p.x, p.z) + 1.08, p.z + Math.cos(p.yaw) * 0.42, p.yaw, w, 0.32, 0.34, color);
  }

  // --- At their places --------------------------------------------------------------------------------------------

  stepPlaces(deps: CityLifeStepDeps): void {
    this.scanIn -= deps.dt;
    if (this.scanIn <= 0) {
      this.scanIn = 1.2;
      this.open(deps);
    }
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i];
      // Walkers take their spot along with them.
      if (s.kind === 'trail' && s.crew[0]) ({ x: s.x, z: s.z } = s.crew[0]);
      const d = Math.hypot(s.x - deps.playerX, s.z - deps.playerZ);
      s.crew = s.crew.filter((p) => {
        if (p.mode === 'walk') return true;
        // Hurt or frightened off: the street's again.
        p.sceneLocked = false;
        return false;
      });
      const over = s.crew.length === 0 || d > DROP || (!OPEN[s.kind](deps.hour) && (d > UNSEEN_FROM || !this.seen(s, deps)));
      if (over) {
        for (const q of s.queue) this.walkOn(q, deps);
        for (const p of s.crew) deps.crowd.recycleFarFrom(p, deps.playerX + 95, deps.playerZ + 95, deps.restorePedLook);
        this.spots.splice(i, 1);
        continue;
      }
      s.clock += deps.dt;
      this.stepSpot(s, deps);
    }
  }

  private seen(at: { x: number; z: number }, deps: CityLifeStepDeps): boolean {
    return deps.inView?.(at.x, at.z) ?? false;
  }

  private walkOn(p: SidewalkPed, deps: CityLifeStepDeps): void {
    p.sceneLocked = false;
    if (p.mode === 'walk') deps.crowd.resumeWalking(p);
  }

  /** Can somebody stand at (x, z)? */
  private clear(x: number, z: number, deps: CityLifeStepDeps): boolean {
    const at = deps.collide?.(x, z);
    return !at || Math.hypot(at.x - x, at.z - z) < 0.05;
  }

  private open(deps: CityLifeStepDeps): void {
    const out = this.spots.reduce((n, s) => n + s.crew.length, 0);
    const room = Math.floor(deps.crowd.pedestrians.filter((p) => !p.dormant).length * SHARE) - out;
    if (room < 2 || this.spots.length >= 4) return;
    const free = (x: number, z: number, apart: number) => !this.spots.some((s) => Math.hypot(s.x - x, s.z - z) < apart);
    let best: LifePlace | null = null;
    let bestD: number = SHOW[1];
    for (const p of deps.places ?? []) {
      const d = Math.hypot(p.x - deps.playerX, p.z - deps.playerZ);
      if (d < SHOW[0] || d >= bestD || !OPEN[p.kind](deps.hour) || !free(p.x, p.z, 14) || (d < UNSEEN_FROM && this.seen(p, deps))) continue;
      best = p;
      bestD = d;
    }
    if (best) this.staff(best, deps, room);
    else if (!deps.wet) this.waterside(deps, room, free);
  }

  private add(kind: SpotKind, x: number, z: number, yaw: number, deps: CityLifeStepDeps, at: { x: number; z: number; outfit: CharacterOutfit | null }[], to = { x, z }, way: Spot['way'] = []): void {
    const crew: SidewalkPed[] = [];
    for (const a of at) {
      if (!this.clear(a.x, a.z, deps)) continue;
      const p = this.borrowPed(deps.crowd, deps.playerX, deps.playerZ);
      if (!p) break;
      Object.assign(p, { x: a.x, z: a.z, vx: 0, vz: 0, speed: 0, yaw });
      if (a.outfit) deps.pedModels[p.id]?.setOutfit(a.outfit);
      crew.push(p);
    }
    if (crew.length > 0) this.spots.push({ kind, x, z, yaw, crew, queue: [], clock: 0, next: this.between(3, 9), toX: to.x, toZ: to.z, loaded: false, way, leg: 0, rest: 0 });
  }

  private staff(p: LifePlace, deps: CityLifeStepDeps, room: number): void {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    if (p.kind === 'stall') {
      // Serving the side away from the traffic, from the cart's end.
      const off = (s: number) => deps.graph.nearestLane(p.x + fx * 1.6 * s, p.z + fz * 1.6 * s, 14)?.side ?? 99;
      const s = Math.abs(off(1)) >= Math.abs(off(-1)) ? 1 : -1;
      const end = this.clear(p.x + fz * 1.35, p.z - fx * 1.35, deps) ? 1 : -1;
      this.add('stall', p.x, p.z, Math.atan2(fx * s, fz * s), deps, [{ x: p.x + fz * 1.35 * end, z: p.z - fx * 1.35 * end, outfit: VENDOR }]);
    } else if (p.kind === 'trail') {
      this.add('trail', p.x, p.z, 0, deps, HIKERS.slice(0, Math.min(room, 2)).map((outfit, k) => ({ x: p.x + k * 0.9, z: p.z + k * 0.5, outfit })), { x: p.x, z: p.z }, p.way);
    } else if (p.kind === 'ranger') {
      this.add('ranger', p.x, p.z, p.heading, deps, [{ x: p.x, z: p.z, outfit: RANGER }]);
    } else if (p.kind === 'camp' || p.kind === 'picnic') {
      const n = Math.min(room, p.kind === 'camp' ? 3 : 2);
      const from = this.rand() * Math.PI * 2;
      this.add(p.kind, p.x, p.z, 0, deps, Array.from({ length: n }, (_, k) => {
        const a = from + (k / n) * Math.PI * 2;
        return { x: p.x + Math.sin(a) * 1.9, z: p.z + Math.cos(a) * 1.9, outfit: k % 2 ? CAMPER : { ...CAMPER, shirt: 0x3d6b5c, hair: 0x15100d, skin: 0x8a5a3c } };
      }));
    } else {
      // Loads from the stack to a spot a few steps off, over clear ground.
      for (let k = 0; k < 8; k++) {
        const a = this.rand() * Math.PI * 2;
        const x = p.x + Math.sin(a) * 4, z = p.z + Math.cos(a) * 4;
        const toX = p.x + Math.sin(a + 0.9) * 10, toZ = p.z + Math.cos(a + 0.9) * 10;
        if (!this.clear(x, z, deps) || !this.clear(toX, toZ, deps) || (deps.shore?.(x, z) ?? 9) < 1 || (deps.shore?.(toX, toZ) ?? 9) < 1) continue;
        if (!(deps.clearWalk?.(x, z, toX, toZ) ?? true) || deps.graph.nearestLane(toX, toZ, 5)) continue;
        this.add(p.kind, x, z, a, deps, [{ x, z, outfit: CREW }, { x: toX, z: toZ, outfit: { ...CREW, skin: 0x7a4a30 } }], { x: toX, z: toZ });
        return;
      }
    }
  }

  /** Somewhere by the water near the player: a cast from the bank, or a place on the sand. */
  private waterside(deps: CityLifeStepDeps, room: number, free: (x: number, z: number, apart: number) => boolean): void {
    const { shore } = deps;
    if (!shore) return;
    const kinds = placeFor(deps.mapId).life.waterside;
    const kind = kinds[Math.floor(this.rand() * kinds.length)];
    if (!OPEN[kind](deps.hour)) return;
    const [lo, hi] = kind === 'angler' ? [0.9, 2.2] : [4, 9];
    for (let k = 0; k < 14; k++) {
      const a = this.rand() * Math.PI * 2;
      const r = this.between(SHOW[0], SHOW[1]);
      let x = deps.playerX + Math.sin(a) * r;
      let z = deps.playerZ + Math.cos(a) * r;
      const gx = shore(x + 1, z) - shore(x - 1, z), gz = shore(x, z + 1) - shore(x, z - 1);
      const g = Math.hypot(gx, gz);
      if (g < 0.4) continue;
      // Down to the water's edge, as far as this kind goes.
      const move = shore(x, z) - this.between(lo, hi);
      if (Math.abs(move) > 24) continue;
      x -= (gx / g) * move;
      z -= (gz / g) * move;
      const at = shore(x, z);
      if (at < lo - 0.3 || at > hi + 1 || !within({ x, z }, deps, SHOW[0], SHOW[1]) || !free(x, z, kind === 'angler' ? 11 : 8)) continue;
      if (!this.clear(x, z, deps) || deps.graph.nearestLane(x, z, 6)) continue;
      if (Math.hypot(x - deps.playerX, z - deps.playerZ) < UNSEEN_FROM && this.seen({ x, z }, deps)) continue;
      const yaw = Math.atan2(-gx, -gz);
      if (kind === 'angler') this.add(kind, x, z, yaw, deps, [{ x, z, outfit: ANGLER }]);
      else {
        const s = this.between(0.7, 1);
        const who = [-1, 1].slice(0, Math.min(2, room)).map((side, n) => ({ x: x + Math.cos(yaw) * side * s, z: z - Math.sin(yaw) * side * s, outfit: BEACH[n] }));
        this.add(kind, x, z, yaw, deps, who, { x: x + Math.sin(yaw) * (at - 0.4), z: z + Math.cos(yaw) * (at - 0.4) });
      }
      return;
    }
  }

  private stepSpot(s: Spot, deps: CityLifeStepDeps): void {
    const say = (k: number) => deps.pedModels[s.crew[k % s.crew.length].id];
    if (s.kind === 'stall') return this.stepStall(s, deps);
    if (s.kind === 'mill' || s.kind === 'dock') {
      // One carries, the other sees to it at the far end.
      const p = s.crew[0];
      const to = s.loaded ? { x: s.toX, z: s.toZ } : s;
      if (s.clock < s.next) stand0(p);
      else if (walkTo(p, to.x, to.z, s.loaded ? 1.1 : 1.5, deps, 0.9) <= 0.9) {
        s.loaded = !s.loaded;
        s.next = s.clock + 1.6;
      }
      if (s.loaded) this.carry(p, deps, 0.62, s.kind === 'mill' ? 0xa9793f : 0x7a5a36);
      if (s.crew[1]) {
        stand0(s.crew[1]);
        face(s.crew[1], p.x, p.z);
      }
      return;
    }
    if (s.kind === 'trail') return this.stepTrail(s, deps);
    s.crew.forEach((p, k) => {
      if (s.kind === 'ranger') {
        // Looks at whoever comes up.
        stand0(p);
        if (Math.hypot(deps.playerX - p.x, deps.playerZ - p.z) < 9) face(p, deps.playerX, deps.playerZ);
        else p.yaw = s.yaw + Math.sin(s.clock * 0.21) * 0.7;
      } else if (s.kind === 'camp' || s.kind === 'picnic') {
        stand0(p);
        face(p, s.x, s.z);
      } else if (s.kind === 'angler') {
        stand0(p);
        p.yaw = s.yaw + Math.sin(s.clock * 0.3) * 0.12;
        const up = 0.42 + (s.clock > s.next - 2 ? Math.sin(s.clock * 22) * 0.06 : 0);
        const reach = 1.25 * Math.cos(up);
        this.props.box(p.x + Math.sin(p.yaw) * (0.35 + reach), deps.surfaceY(p.x, p.z) + 1.05 + 1.25 * Math.sin(up), p.z + Math.cos(p.yaw) * (0.35 + reach), p.yaw, 0.035, 0.035, 2.5, 0x4a3524, -up);
      } else {
        // Now and then one of them goes down to the water and comes back.
        const out = k === 0 && s.clock > s.next && s.clock < s.next + 14;
        const side = k === 0 ? -0.85 : 0.85;
        const home = { x: s.x + Math.cos(s.yaw) * side, z: s.z - Math.sin(s.yaw) * side };
        if (walkTo(p, out ? s.toX : home.x, out ? s.toZ : home.z, 1.1, deps, 0.3) <= 0.3) p.yaw = s.yaw + (k === 0 ? 0.35 : -0.35);
        // Their towels stay where they were put.
        this.props.box(home.x, deps.surfaceY(home.x, home.z) + 0.03, home.z, s.yaw, 0.85, 0.03, 1.8, k === 0 ? 0xf25f5c : 0x3fa7d6);
      }
    });
    if (s.clock < s.next + (s.kind === 'beach' ? 14 : 0)) return;
    if (s.kind === 'angler') say(0)?.cheer(2);
    else if (s.kind !== 'beach') say(Math.floor(s.clock))?.hail(0.6);
    s.next = s.clock + (s.kind === 'camp' || s.kind === 'picnic' ? this.between(2.5, 6) : this.between(14, 32));
  }

  /** From point to point, one behind the other, with a breather and the view now and then; at the end, back again. */
  private stepTrail(s: Spot, deps: CityLifeStepDeps): void {
    const [first, second] = s.crew, [x, z] = s.way[Math.abs(s.leg)], resting = s.clock < s.rest;
    if (resting) stand0(first);
    else if (walkTo(first, x, z, 1.25, deps, 0.7) <= 0.7) {
      if (s.leg === s.way.length - 1) s.leg = -s.leg;
      s.leg++;
      if (this.rand() < 0.3) s.rest = s.clock + this.between(3, 8);
    }
    if (!second) return;
    if (Math.hypot(second.x - first.x, second.z - first.z) > 1.6) walkTo(second, first.x, first.z, 1.4, deps, 1.4);
    else {
      stand0(second);
      if (resting) face(second, first.x, first.z);
    }
  }

  /** Passers-by stop at the cart, are served one at a time, and walk on. */
  private stepStall(s: Spot, deps: CityLifeStepDeps): void {
    const vendor = s.crew[0];
    stand0(vendor);
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    s.queue = s.queue.filter((q) => {
      if (q.mode === 'walk') return true;
      this.walkOn(q, deps);
      return false;
    });
    if (s.queue.length < QUEUE && this.rand() < deps.dt * 0.25) {
      const q = deps.crowd.pedestrians.find((p) => passerBy(p) && Math.hypot(p.x - s.x, p.z - s.z) < 11 && (deps.clearWalk?.(p.x, p.z, s.x + fx * 1.6, s.z + fz * 1.6) ?? true));
      if (q) {
        q.sceneLocked = true;
        s.queue.push(q);
      }
    }
    s.queue.forEach((q, k) => {
      const x = s.x + fx * 1.35 + fz * k * 0.85, z = s.z + fz * 1.35 - fx * k * 0.85;
      if (walkTo(q, x, z, 1.3, deps, 0.25) <= 0.3) {
        if (k === 0) face(q, s.x, s.z);
        else face(q, x - fz, z + fx);
      } else if (k === 0) s.next = s.clock + SERVE;
    });
    const first = s.queue[0];
    face(vendor, first ? first.x : s.x + fx * 3, first ? first.z : s.z + fz * 3);
    if (!first) {
      s.next = s.clock + SERVE;
      return;
    }
    if (s.clock < s.next) return;
    deps.pedModels[vendor.id]?.hail(0.5);
    s.queue.shift();
    this.walkOn(first, deps);
    s.next = s.clock + SERVE;
  }

  // --- In the road ------------------------------------------------------------------------------------------------

  private scene(kind: ActiveCityScene['kind'], title: string, at: { x: number; z: number }, timer: number, more: Partial<ActiveCityScene>, deps: CityLifeStepDeps): ActiveCityScene {
    const sc: ActiveCityScene = { id: `${kind}-${Math.floor(deps.simTime * 10)}`, kind, title, x: at.x, z: at.z, timer, phase: 'onsite', reward: 0, carIds: [], pedIds: [], stage: 0, clock: 0, ...more };
    this.scenes.push(sc);
    return sc;
  }

  private block(deps: CityLifeStepDeps, room: number): { edge: TrafficAgent['edge'] } | null {
    const { edges } = deps.graph;
    const from = Math.floor(this.rand() * edges.length);
    for (let k = 0; k < edges.length; k++) {
      const edge = edges[(from + k) % edges.length];
      if (edge.length < room) continue;
      const at = deps.graph.lanePosition(edge, 0.5, 2.6);
      if (!within(at, deps, 30, 75) || (Math.hypot(at.x - deps.playerX, at.z - deps.playerZ) < UNSEEN_FROM && this.seen(at, deps))) continue;
      if (this.scenes.some((s) => Math.hypot(s.x - at.x, s.z - at.z) < 45)) continue;
      return { edge };
    }
    return null;
  }

  /** A crew has the lane up in front of its truck, coned off; traffic goes round. */
  startWorks(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.block(deps, 58);
    const truck = spot && this.borrowCar(deps.traffic, deps.playerX, deps.playerZ, 'pickup');
    if (!spot || !truck) return null;
    deps.traffic.standOnLane(truck, spot.edge, 0.5 - SITE / 2 / spot.edge.length, 2.9);
    truck.hazards = true;
    truck.siteAhead = SITE;
    const sc = this.scene('road_works', 'ROAD WORKS', truck, 420, { carIds: [truck.id] }, deps);
    for (let k = 0; k < 3; k++) {
      const p = this.services.getOut(sc, truck, truck, k === 1 ? { ...CREW, skin: 0x7a4a30 } : CREW, deps);
      if (!p) break;
      const at = this.onSite(truck, k === 2 ? -4.5 : 6 + k * 2, 4.4);
      p.x = at.x;
      p.z = at.z;
    }
    this.cones = Array.from({ length: CONES }, (_, k) => {
      // Down the open side, and across the far end.
      const at = k < 9 ? this.onSite(truck, 3 + k * 1.15, 1.75) : this.onSite(truck, SITE + 0.6, 2.3 + (k - 9) * 0.85);
      return { ...at, vx: 0, vz: 0, tip: 0 };
    });
    this.conesOf = sc.id;
    return sc;
  }

  /** `along` m ahead of the truck, `side` m to the kerb side of the middle of the road. */
  private onSite(truck: TrafficAgent, along: number, side: number): { x: number; z: number } {
    const { dx, dz } = truck.edge;
    const off = side - truck.laneOffset;
    return { x: truck.x + dx * along - dz * off, z: truck.z + dz * along + dx * off };
  }

  stepWorks(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const truck = deps.traffic.agents[sc.carIds[0]];
    if (!truck || truck.wrecked || truck.away || truck.damage.burning) {
      sc.timer = 0;
      return;
    }
    sc.clock = (sc.clock ?? 0) + deps.dt;
    // Packed up once nobody is looking.
    const far = !within(truck, deps, 0, 70);
    if (sc.clock > WORKS_FOR && (far || (!within(truck, deps, 0, 35) && !this.seen(truck, deps)))) {
      for (const id of [...sc.pedIds]) this.services.aboard(sc, deps.crowd.pedestrians[id], deps);
      sc.timer = 0;
      return;
    }
    const { props } = this;
    const { yaw } = truck;
    const y = (at: { x: number; z: number }) => deps.surfaceY(at.x, at.z);
    const put = (along: number, side: number, up: number, w: number, h: number, l: number, color: number, roll = 0) => {
      const at = this.onSite(truck, along, side);
      props.box(at.x, y(at) + up, at.z, yaw, w, h, l, color, 0, roll);
    };
    // The hole, a plate beside it, the spoil, a barrier across the end, and a sign back up the road.
    put(7.2, 3.1, 0.015, 1.5, 0.03, 3.2, 0x1a1613);
    put(10.2, 3.1, 0.03, 1.6, 0.06, 1.5, 0x5a5f66);
    put(5.4, 4.2, 0.18, 0.9, 0.36, 0.9, 0x5c4630);
    put(SITE, 3.1, 0.75, 2.3, 0.22, 0.08, ORANGE);
    put(SITE, 3.1, 0.45, 2.3, 0.14, 0.08, WHITE);
    for (const s of [2.1, 4.1]) put(SITE, s, 0.43, 0.08, 0.86, 0.4, 0x3a3f46);
    put(-13, 5.3, 0.6, 0.07, 1.2, 0.07, 0x3a3f46);
    put(-13, 5.3, 1.45, 0.72, 0.72, 0.05, ORANGE, Math.PI / 4);
    if (this.conesOf === sc.id) this.stepCones(deps);
    sc.pedIds.forEach((id, k) => {
      const p = deps.crowd.pedestrians[id];
      if (p.mode !== 'walk') return;
      if (k === 0) {
        // Digging: down into it and up again.
        const at = this.onSite(truck, 7.2, 4.25);
        if (walkTo(p, at.x, at.z, 1.3, deps, 0.2) > 0.25) return;
        const hole = this.onSite(truck, 7.2, 3.1);
        face(p, hole.x, hole.z);
        p.cower = sc.clock! % 2.4 < 1 ? 0.2 : 0;
        const dig = p.cower > 0 ? 0.9 : 0.45;
        props.box(p.x + Math.sin(p.yaw) * 0.55, y(p) + 0.75, p.z + Math.cos(p.yaw) * 0.55, p.yaw, 0.05, 0.05, 1.3, 0x8a6a42, dig);
      } else if (k === 1) {
        // To the truck and back.
        const leg = sc.clock! % 22;
        const at = this.onSite(truck, leg < 11 ? 9.6 : 1.2, 4.6);
        if (walkTo(p, at.x, at.z, 1.3, deps, 0.3) <= 0.3) face(p, truck.x, truck.z);
        if (leg < 11 && p.speed > 0) this.carry(p, deps, 0.5, 0x8a9099);
      } else {
        // Seeing the traffic round.
        const at = this.onSite(truck, -4.5, 4.7);
        if (walkTo(p, at.x, at.z, 1.3, deps, 0.2) > 0.25) return;
        p.yaw = yaw + Math.PI - 0.4;
        if (Math.floor(sc.clock! / 2.6) !== Math.floor((sc.clock! - deps.dt) / 2.6)) deps.pedModels[id]?.hail(0.9);
      }
    });
  }

  /** Cones stand until the player's car sends them flying. */
  private stepCones(deps: CityLifeStepDeps): void {
    for (const c of this.cones) {
      const dx = c.x - deps.playerX, dz = c.z - deps.playerZ;
      const d = Math.hypot(dx, dz);
      if (deps.playerInCar && d < 1.7 && deps.playerSpeed > 1.5 && c.vx === 0 && c.vz === 0) {
        const v = Math.min(12, deps.playerSpeed * 0.8);
        c.vx = (dx / (d || 1)) * v + (this.rand() - 0.5) * 2;
        c.vz = (dz / (d || 1)) * v + (this.rand() - 0.5) * 2;
        c.tip = Math.PI / 2;
      }
      const v = Math.hypot(c.vx, c.vz);
      if (v > 0) {
        c.x += c.vx * deps.dt;
        c.z += c.vz * deps.dt;
        const k = Math.max(0, 1 - (6 * deps.dt) / v);
        c.vx *= k;
        c.vz *= k;
      }
      this.props.cone(c.x, deps.surfaceY(c.x, c.z) + (c.tip ? 0.2 : 0), c.z, c.tip, c.tip ? c.x : 0);
    }
  }

  /** A van stopped where it shouldn't, and somebody running parcels to a door. */
  startDelivery(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.block(deps, 15);
    if (!spot) return null;
    const far = spot.edge.length < ROOM_TO_PASS;
    const door = (far ? [10.5, 9.3, 8.4] : [8.4, 7, 6]).map((side) => deps.graph.lanePosition(spot.edge, 0.5 - 2 / spot.edge.length, side)).find((p) => this.clear(p.x, p.z, deps));
    const van = door && this.borrowCar(deps.traffic, deps.playerX, deps.playerZ, 'van');
    if (!van) return null;
    deps.traffic.standOnLane(van, spot.edge, 0.5, far ? VERGE : 3.4);
    van.hazards = true;
    const sc = this.scene('delivery', 'DELIVERY — BACK IN TWO MINUTES', van, 110, { carIds: [van.id], targetX: door.x, targetZ: door.z }, deps);
    if (!this.services.getOut(sc, van, door, COURIER, deps, 1.5)) sc.timer = 0;
    return sc;
  }

  stepDelivery(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const van = deps.traffic.agents[sc.carIds[0]];
    const p = deps.crowd.pedestrians[sc.pedIds[0]];
    if (!van || van.wrecked || van.away || van.damage.burning || !p || p.mode !== 'walk') {
      sc.timer = 0;
      return;
    }
    const door = { x: sc.targetX!, z: sc.targetZ! };
    const done = Math.floor(sc.stage! / 2);
    for (let k = 0; k < done; k++) this.props.box(door.x + (k % 2) * 0.46, deps.surfaceY(door.x, door.z) + 0.17 + Math.floor(k / 2) * 0.34, door.z, van.yaw, 0.44, 0.34, 0.4, CARDBOARD);
    // By the back doors, on the kerb side.
    const back = { x: van.x - Math.sin(van.yaw) * 2.6 - Math.cos(van.yaw) * 1.5, z: van.z - Math.cos(van.yaw) * 2.6 + Math.sin(van.yaw) * 1.5 };
    if (done >= TRIPS) {
      if (walkTo(p, back.x, back.z, 2.2, deps, 0.5) > 0.5) return;
      this.services.aboard(sc, p, deps);
      sc.timer = 0;
      return;
    }
    const loaded = sc.stage! % 2 === 1;
    if (loaded) this.carry(p, deps);
    if ((sc.clock = Math.max(0, (sc.clock ?? 0) - deps.dt)) > 0) return stand0(p);
    const to = loaded ? door : back;
    if (walkTo(p, to.x, to.z, loaded ? 1.7 : 2.3, deps, 0.7) > 0.7) return;
    sc.stage!++;
    sc.clock = 1.1;
  }

  // --- Northridge ---------------------------------------------------------------------------------------------------

  /** Out past the player while there is snow on the road. */
  startPlough(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.block(deps, 14);
    if (!spot) return null;
    const at = deps.graph.lanePosition(spot.edge, 0.5);
    const plough = deps.traffic.dispatch('snowplough', at.x, at.z, { fromX: deps.playerX, fromZ: deps.playerZ, minR: 70, maxOff: 14 });
    if (!plough) return null;
    plough.maxSpeed = Math.min(plough.maxSpeed, 9);
    return this.scene('plough', 'SNOWPLOUGH OUT', plough, 75, { carIds: [plough.id] }, deps);
  }

  stepPlough(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const a = deps.traffic.agents[sc.carIds[0]];
    if (!a?.call || a.wrecked || a.call.onScene) {
      sc.timer = 0;
      return;
    }
    sc.x = a.x;
    sc.z = a.z;
    if (!within(a, deps, 0, 90)) return;
    const y = deps.surfaceY(a.x, a.z);
    const t = deps.simTime * 1.6;
    if (Math.floor(t) !== Math.floor(t - deps.dt * 1.6)) deps.flashes.flash(a.x, y + 3.1, a.z, 0xffa21a, 3, 16, 0.22);
    if (a.speed < 2 || this.rand() > deps.dt * 40) return;
    // Snow off the blade, to the kerb.
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    deps.particles.emit({
      x: a.x + fx * 3.4 - fz * 1.2, y: y + 0.35, z: a.z + fz * 3.4 + fx * 1.2,
      vx: -fz * 3.2 + fx * a.speed * 0.4, vy: 1.4 + this.rand(), vz: fx * 3.2 + fz * a.speed * 0.4,
      sizeStart: 0.35, sizeEnd: 1.1, life: 0.7, colorStart: 0xffffff, colorEnd: 0xdfe9f2, additive: false,
    });
  }

  /** Blaze orange among the trees, by day. */
  startHunters(deps: CityLifeStepDeps): ActiveCityScene | null {
    for (let k = 0; k < 16; k++) {
      const a = this.rand() * Math.PI * 2;
      const r = this.between(26, 52);
      const x = deps.playerX + Math.sin(a) * r, z = deps.playerZ + Math.cos(a) * r;
      if (deps.graph.nearestLane(x, z, 15) || !this.clear(x, z, deps) || (deps.shore?.(x, z) ?? 9) < 2 || !(deps.woods?.(x, z) ?? true)) continue;
      if (r < UNSEEN_FROM && this.seen({ x, z }, deps)) continue;
      const sc = this.scene('hunters', 'HUNTING SEASON', { x, z }, 150, {}, deps);
      for (let n = 0; n < 3; n++) {
        const px = x + this.between(-5, 5), pz = z + this.between(-5, 5);
        if (!this.clear(px, pz, deps)) continue;
        const p = this.borrowPed(deps.crowd, deps.playerX, deps.playerZ);
        if (!p) break;
        Object.assign(p, { x: px, z: pz, yaw: this.rand() * 6.28 });
        deps.pedModels[p.id]?.setOutfit(n === 1 ? { ...HUNTER, skin: 0x8a5a3c, shirt: 0x5a4a30 } : HUNTER);
        sc.pedIds.push(p.id);
      }
      if (sc.pedIds.length === 0) sc.timer = 0;
      return sc;
    }
    return null;
  }

  stepHunters(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    sc.clock = (sc.clock ?? 0) + deps.dt;
    // They leave when nobody can see them go.
    if (sc.timer < 2) {
      if (within(sc, deps, 0, 60) && this.seen(sc, deps)) sc.timer = 2;
      else {
        for (const id of [...sc.pedIds]) this.services.aboard(sc, deps.crowd.pedestrians[id], deps);
        sc.timer = 0;
        return;
      }
    }
    sc.pedIds.forEach((id, k) => {
      const p = deps.crowd.pedestrians[id];
      if (p.mode !== 'walk') return;
      // A few steps, then a stand and a listen; never far from where they were put.
      const turn = Math.floor((sc.clock! + k * 5) / 13);
      const a = turn * 2.4 + k * 2.1;
      const x = sc.x + Math.sin(a) * (3 + k * 1.5), z = sc.z + Math.cos(a) * (3 + k * 1.5);
      if ((sc.clock! + k * 5) % 13 < 6 && this.clear(x, z, deps)) walkTo(p, x, z, 0.9, deps, 0.5);
      else {
        stand0(p);
        p.yaw += Math.sin(sc.clock! * 0.5 + k) * deps.dt * 0.4;
      }
      // Over the shoulder.
      this.props.box(p.x - Math.sin(p.yaw) * 0.17 + Math.cos(p.yaw) * 0.12, deps.surfaceY(p.x, p.z) + 1.2, p.z - Math.cos(p.yaw) * 0.17 - Math.sin(p.yaw) * 0.12, p.yaw, 0.05, 1.05, 0.06, 0x3b2a1c, 0, 0.25);
    });
    // One goes off a long way away. Never at anybody.
    if ((this.shotIn -= deps.dt) > 0) return;
    this.shotIn = this.between(16, 40);
    const a = this.rand() * Math.PI * 2;
    const r = this.between(70, 110);
    deps.onFarShot?.(deps.playerX + Math.sin(a) * r, deps.playerZ + Math.cos(a) * r);
  }
}
