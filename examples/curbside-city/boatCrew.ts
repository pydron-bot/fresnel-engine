/**
 * The people on Curbside's boats and in its water who aren't the player (`BoatCrew`): somebody at the helm of every
 * boat that sails, who falls off it when it is hit hard or taken from them and makes for the shore, and those who wait
 * to be picked up. Bodies come from the game's crowd, so none of them is a draw of its own.
 */
import * as THREE from 'three';
import { HumanoidPuppet } from '../../src/kits/characters/index';
import { boatModel } from './boatModels';
import type { Boat, BoatKind } from './boats';
import { Overboard } from './overboard';

/** What this needs of a crowd's `CharacterModel`. */
export interface CrewBody {
  readonly root: THREE.Object3D;
  riding: boolean;
  update(dt: number, groundSpeed: number, down?: boolean, downLeft?: number, visible?: boolean): void;
  cloneRig(): THREE.Object3D | null;
  followRig(rig: THREE.Object3D | null, blendOut?: number): void;
  boneMatrix(name: string, out: THREE.Matrix4): boolean;
  dispose(): void;
}
export interface BoatCrewOptions {
  scene: THREE.Object3D;
  /** A body from the crowd; `null` for somebody in the water with no boat. */
  make(kind: BoatKind | null): CrewBody;
  water(x: number, z: number): number;
  /** Depth of the bottom, m. */
  depth(x: number, z: number): number;
  /** How far over the water whoever is at (x, z) would be drawn, m (`HarbourInput.raised`). */
  sunk?(x: number, z: number): number;
  /** The `Ride` clip's hips over its root, m. */
  hip: number;
  range: number;
  splash?(x: number, z: number): void;
}

/** At most so many in the water at once; the first to have fallen in goes first. */
const MOST = 6;
const P = new THREE.Vector3();

interface Swimmer { body: CrewBody; puppet: HumanoidPuppet; way: Overboard; look: number; waits: { x: number; z: number } | null }

export class BoatCrew {
  private readonly helms = new Map<Boat, CrewBody>();
  private readonly afloat: Swimmer[] = [];

  constructor(private readonly o: BoatCrewOptions) {}
  /** The water where it has to be asked for, for a body to be drawn at its surface. */
  private readonly water = (x: number, z: number): number => this.o.water(x, z) - (this.o.sunk?.(x, z) ?? 0);

  /** How many are in the water. */
  get swimming(): number { return this.afloat.length; }
  at(boat: Boat): CrewBody | undefined { return this.helms.get(boat); }
  /** Where those in the water are. */
  *spots(): Iterable<THREE.Vector3> { for (const s of this.afloat) yield s.way.at; }

  /** Whoever steers `boat` goes over the side at this speed, m/s. */
  throw(boat: Boat, vx: number, vy: number, vz: number): void {
    const body = this.helms.get(boat) ?? this.sit(boat);
    this.helms.delete(boat);
    this.place(boat, body);
    body.riding = true;
    body.update(0.05, 0, false, Infinity, true);
    const s = this.swimmer(body, null);
    if (!s) return;
    s.puppet.read((n, m) => void body.boneMatrix(n, m), s.way.stance);
    // Not onto a pier or the sand: then they go the other way.
    const dry = this.o.depth(s.way.stance.hips.x + vx, s.way.stance.hips.z + vz) < 0.8 ? -1 : 1;
    s.way.throw(s.way.stance, vx * dry, vy, vz * dry);
  }

  /** Those who wait to be picked up, by where they are. */
  waiting(spots: readonly { x: number; z: number }[]): void {
    for (let i = this.afloat.length - 1; i >= 0; i--) if (this.afloat[i].waits && !spots.includes(this.afloat[i].waits!)) this.drop(i);
    for (const w of spots) {
      if (this.afloat.some((s) => s.waits === w)) continue;
      const s = this.swimmer(this.body(null), w);
      s?.way.swim(w.x, w.z, w.x * 1.7 + w.z);
    }
  }

  /** One drawn frame: `sailing` are the boats with somebody at the helm. */
  draw(dt: number, eye: THREE.Vector3Like, sailing: Iterable<Boat>): void {
    const { o } = this, on = new Set(sailing);
    for (const [boat, body] of this.helms) if (!on.has(boat)) {
      this.helms.delete(boat);
      this.gone(body);
    }
    for (const boat of on) {
      const body = this.helms.get(boat) ?? this.sit(boat), p = boat.hull.renderPosition, seen = Math.hypot(p.x - eye.x, p.z - eye.z) < o.range * 0.6;
      body.root.visible = seen;
      if (!seen) continue;
      this.place(boat, body);
      body.riding = true;
      body.update(dt, 0, false, Infinity, true);
    }
    for (let i = this.afloat.length - 1; i >= 0; i--) {
      const s = this.afloat[i], { way } = s, far = Math.hypot(way.at.x - eye.x, way.at.z - eye.z);
      if (!s.waits && (far > o.range * 0.6 || (way.swum > 45 && far > 40))) {
        this.drop(i);
        continue;
      }
      s.body.root.visible = far < o.range * 0.6;
      if (!s.body.root.visible) continue;
      if (!s.waits && way.wet && (s.look -= dt) <= 0) {
        s.look = 2;
        way.yaw = this.ashore(way.at.x, way.at.z, way.yaw);
      }
      if (way.update(dt, this.water, !s.waits && o.depth(way.at.x, way.at.z) > 1.1 ? 1.1 : 0, s.waits || way.swum < 6 ? 1 : 0)) o.splash?.(way.at.x, way.at.z);
      s.puppet.pose(way.stance, dt);
      s.puppet.rig.updateMatrixWorld(true);
      s.body.root.position.set(way.stance.hips.x, way.stance.hips.y - s.puppet.hipHeight, way.stance.hips.z);
      s.body.root.updateMatrixWorld(true);
      s.body.update(dt, 0, false, Infinity, true);
    }
  }

  /** Nobody aboard, nobody afloat: a place is entered anew. */
  clear(): void {
    for (const body of this.helms.values()) this.gone(body);
    this.helms.clear();
    for (let i = this.afloat.length - 1; i >= 0; i--) this.drop(i);
  }

  private body(kind: BoatKind | null): CrewBody {
    const body = this.o.make(kind);
    this.o.scene.add(body.root);
    return body;
  }
  private sit(boat: Boat): CrewBody {
    const body = this.body(boat.kind);
    this.helms.set(boat, body);
    return body;
  }
  private place(boat: Boat, body: CrewBody): void {
    const { hull } = boat, { helm } = boatModel(boat.kind);
    hull.toWorld(P.set(helm.x, helm.y - this.o.hip, helm.z), body.root.position);
    body.root.position.y -= this.o.sunk?.(body.root.position.x, body.root.position.z) ?? 0;
    body.root.quaternion.copy(hull.renderQuaternion);
    body.root.updateMatrixWorld(true);
  }
  private swimmer(body: CrewBody, waits: Swimmer['waits']): Swimmer | null {
    const rig = body.cloneRig();
    if (!rig) {
      // Their model isn't loaded yet.
      this.gone(body);
      return null;
    }
    while (this.afloat.length >= MOST) {
      const i = this.afloat.findIndex((s) => !s.waits);
      this.drop(i < 0 ? 0 : i);
    }
    const puppet = new HumanoidPuppet(rig), s: Swimmer = { body, puppet, way: new Overboard(puppet, this.afloat.length * 0.37), look: 0, waits };
    body.riding = false;
    body.root.quaternion.identity();
    body.followRig(rig);
    this.afloat.push(s);
    return s;
  }
  private drop(i: number): void {
    this.gone(this.afloat.splice(i, 1)[0].body);
  }
  private gone(body: CrewBody): void {
    body.followRig(null, 0);
    body.root.removeFromParent();
    body.dispose();
  }
  /** Which way it gets shallow soonest. */
  private ashore(x: number, z: number, yaw: number): number {
    let best = yaw, least = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const d of [15, 40, 90]) {
        const deep = this.o.depth(x + Math.sin(a) * d, z + Math.cos(a) * d), cost = Math.max(0, deep) + d * 0.05;
        if (cost < least) {
          least = cost;
          best = a;
        }
      }
    }
    return best;
  }
}
