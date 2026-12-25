/**
 * Curbside's roads over the water, built from their plan (`causewayPlan.ts`): the deck and its edge, a concrete barrier
 * with a steel rail that holds a car until it is driven at it flat out, lamps with a gull on every other one, a lay-by
 * where people fish, and the two cable-stayed towers one sees from town.
 *
 * It is the resort's kit (`resort/mesher.ts`, `resort/material.ts`): one material, cut into stretches so that only what
 * is in view and in the fog's reach is drawn. The barrier is part of that; a length that is knocked out is taken from
 * the stretch's index, and its pieces come out of one small pool. In the collision world each length is a wall like any
 * other, so everybody on the bridge is held by it.
 */
import * as THREE from 'three/webgpu';
import { allAtOnce, type Steps } from '../../src/core/steps';
import type { CollisionWorld } from '../../src/physics/collision';
import type { WorldLift } from '../../src/world/worldLift';
import type { QualityTier } from '../../src/index';
import type { SoftEmit } from './curbsidePhase6';
import { BENT, BREAKS_AT, DECK_Y, RAIL, RAIL_HIGH, RAIL_OUT, TOWER, type Bridge, type CausewayPlan, type Edge } from './causewayPlan';
import { accent, hex, Mesher, shade, type Rgb } from './resort/mesher';
import { meshOf, resortMaterial } from './resort/material';

const CONCRETE = hex('#b9b8b2'), COPING = hex('#d3d1c9'), SOFFIT = shade(CONCRETE, 0.55), STEEL = hex('#76808a'), DARK = hex('#33383d'), LAMP: Rgb = [1, 0.8, 0.52], PYLON = hex('#dcdcd6'), STAY = hex('#c3ccd4'), TIMBER = hex('#7d5c3c');
/** Lengths of deck in one mesh. */
export const STRETCH = 28;
/** A short low bridge is drawn from here on, m. */
const LOW_FAR = 110;
/** Pieces of broken barrier at most, and those of one length: two halves in the air, two ends left standing. */
const PIECES = 24, EACH = 4;
/** A broken barrier is whole again once the player is this far off, m. */
const MENDED = 260;
/** Somebody fishes in a lay-by within this, m. */
const SEEN = 85;
/** A car reaches this far from its middle, m. */
const NOSE = 2.6;
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = new THREE.Vector3(1, 1, 1);

/** What this needs of a body of the game's crowd. */
export interface Angler { readonly root: THREE.Object3D; update(dt: number, groundSpeed: number, down?: boolean, downLeft?: number, visible?: boolean): void; dispose(): void }
export interface CausewaysOptions {
  scene: THREE.Scene;
  plan: CausewayPlan;
  tier: QualityTier;
  collision: CollisionWorld;
  lift: WorldLift | null;
}
/** What the frame is like. */
export interface CausewaysFrame {
  dt: number;
  time: number;
  night: number;
  /** 0..1. */
  storm: number;
  eye: THREE.Vector3Like;
  /** The end of what the air lets through, m. */
  far: number;
  /** The player's car, or they themselves. */
  x: number;
  z: number;
  speed: number;
  spray: SoftEmit | null;
  /** Something heavy falls into the water. */
  splash(x: number, z: number): void;
}
/** The car as `curbsidePhysics.ts` moves it. */
export interface CausewaysCar { x: number; z: number; vx: number; vz: number; airborne?: boolean }

interface Rail { id: string; x: number; z: number; rot: number; long: number; nx: number; nz: number; mesh: THREE.Mesh; at: number; index: number[]; pieces: number }
interface Piece { on: boolean; still: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; turn: number; wet: boolean }
interface Gull { x: number; z: number; rot: number; own: number; /** Seconds in the air; negative on its lamp. */ up: number; fx: number; fz: number }

export class CurbsideCauseways {
  readonly group = new THREE.Group();
  readonly plan: CausewayPlan;
  /** Barriers knocked out now. */
  get broken(): number { return this.rails.reduce((n, r) => n + (r.pieces >= 0 ? 1 : 0), 0); }
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly stretches: THREE.Mesh[] = [];
  /** Those of short low bridges: slabs under the road, nothing to see from afar. */
  private readonly low = new Set<THREE.Mesh>();
  private readonly rails: Rail[] = [];
  private readonly pieces: Piece[] = Array.from({ length: PIECES }, () => ({ on: false, still: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, turn: 0, wet: false }));
  private pieceMesh: THREE.InstancedMesh | null = null;
  private gullMesh: THREE.InstancedMesh | null = null;
  private readonly gulls: Gull[] = [];
  private readonly anglers: { body: Angler; x: number; z: number }[] = [];
  private next = 0;
  /** Going through a barrier, s: the rest of it gives way too. */
  private through = 0;
  private sprayIn = 0;
  private look = 0;

  constructor(private readonly o: CausewaysOptions, prebuilt?: true) {
    const { plan, tier, scene } = o, phone = tier === 'phone' || tier === 'low';
    this.plan = plan;
    this.group.name = 'curbside-causeways';
    this.material = resortMaterial(phone);
    this.material.name = 'curbside-causeway';
    if (!prebuilt) {
      for (const b of plan.bridges) allAtOnce(this.buildSteps(b, !phone, Infinity));
      this.finish(phone, scene);
    }
  }

  /** Build causeways in small steps so long bridges never stall a frame during a crossing. */
  static *buildSteps(o: CausewaysOptions, sliceMs = 4): Steps<CurbsideCauseways> {
    const phone = o.tier === 'phone' || o.tier === 'low';
    const c = new CurbsideCauseways(o, true);
    for (const b of o.plan.bridges) yield* c.buildSteps(b, !phone, sliceMs);
    c.finish(phone, o.scene);
    return c;
  }

  private finish(phone: boolean, scene: THREE.Scene): void {
    const { plan } = this.o;
    if (this.rails.length) {
      const m = new Mesher();
      barrierPiece(m, RAIL / 2);
      this.pieceMesh = this.pool(m, 'pieces', PIECES);
    }
    if (!phone) for (const b of plan.bridges) for (const [k, l] of b.lamps.entries()) if (l.gull) this.gulls.push({ x: l.hx, z: l.hz, rot: k * 1.7, own: k * 2.399 + b.edge, up: -1, fx: 0, fz: 0 });
    if (this.gulls.length) this.gullMesh = this.pool(gull(), 'gulls', this.gulls.length);
    scene.add(this.group);
  }

  private pool(m: Mesher, name: string, most: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(meshOf(m, this.material, '').geometry, this.material, most);
    mesh.name = `curbside-causeway-${name}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return mesh;
  }

  private *buildSteps(b: Bridge, detail: boolean, sliceMs: number): Steps<void> {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
    let since = now();
    const { lift } = this.o, over = (x: number, z: number) => (lift ? lift.height(x, z) - lift.ground(x, z) : 0);
    // Bucket bridge features once by nearest length instead of rescanning every length per feature.
    const bucket = <T,>(items: readonly T[], pos: (item: T) => readonly [number, number], checkNear: boolean): T[][] => {
      const out: T[][] = Array.from({ length: b.lengths.length }, () => []);
      for (const item of items) {
        const [x, z] = pos(item);
        const idx = nearest(b, x, z);
        if (!checkNear) {
          out[idx].push(item);
          continue;
        }
        const l = b.lengths[idx];
        if (Math.hypot(x - (l.a.x + l.b.x) / 2, z - (l.a.z + l.b.z) / 2) < b.width) out[idx].push(item);
      }
      return out;
    };
    const jointsAt = bucket(b.joints, (j) => [j.x, j.z], true);
    const lampsAt = bucket(b.lamps, (p) => [p.hx, p.hz], true);
    const feetAt = bucket(b.feet, (f) => [f.x, f.z], false);
    const towersAt = bucket(b.towers, (t) => [t.x, t.z], true);
    const laybysAt = bucket(b.laybys, (y) => middleOf(y), true);
    let m = new Mesher(), made: { seg: Omit<Rail, 'mesh' | 'at' | 'index' | 'pieces'>; from: number; to: number }[] = [];
    const close = (): void => {
      if (!m.triangles) return;
      const mesh = meshOf(m, this.material, 'curbside-causeway');
      mesh.castShadow = detail;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.stretches.push(mesh);
      if (b.plain) this.low.add(mesh);
      for (const { seg, from, to } of made) this.rails.push({ ...seg, mesh, at: from, index: m.index.slice(from, to), pieces: -1 });
      m = new Mesher();
      made = [];
    };
    for (let i = 0; i < b.lengths.length; i++) {
      const l = b.lengths[i];
      if (i % STRETCH === 0) {
        close();
        if (i > 0 && now() - since >= sliceMs) { yield 'distant lights: causeways'; since = now(); }
      }
      // The road's own top, for the paving to lie on (painted on lifted land it writes no depth, and the sea would show),
      // and what one sees from a boat.
      const lip = (e: Edge, y: number, out = 0): [number, number, number] => [e.x + e.nx * out, y, e.z + e.nz * out];
      flat(m, [lip(l.left[0], DECK_Y - 0.09), lip(l.right[0], DECK_Y - 0.09), lip(l.right[1], DECK_Y - 0.09), lip(l.left[1], DECK_Y - 0.09)], 1, DARK, 'plaster');
      flat(m, [lip(l.left[0], -0.62, 0.7), lip(l.right[0], -0.62, 0.7), lip(l.right[1], -0.62, 0.7), lip(l.left[1], -0.62, 0.7)], -1, SOFFIT, 'plaster');
      [l.left, l.right].forEach(([p, q], k) => {
        // The Skyway's own edge is `resort/shore.ts`'s.
        if (!b.plain && !l.rail[k]) return;
        const o = 0.78;
        ribbon(m, p, q, [[0, DECK_Y - 0.05], [p.out || q.out ? -1 : 0.12, DECK_Y - 0.05]], CONCRETE);
        if (p.out || q.out) flat(m, [lip(p, DECK_Y), lip(p, DECK_Y, p.out + RAIL_OUT), lip(q, DECK_Y, q.out + RAIL_OUT), lip(q, DECK_Y)], 1, shade(CONCRETE, 0.8), 'stone');
        ribbon(m, p, q, [[RAIL_OUT, DECK_Y - 0.02], [o, DECK_Y - 0.02], [o, -0.66]], b.plain ? COPING : CONCRETE);
        if (!l.rail[k]) return;
        const from = m.index.length, ax = p.x + p.nx * (p.out + RAIL_OUT), az = p.z + p.nz * (p.out + RAIL_OUT), bx = q.x + q.nx * (q.out + RAIL_OUT), bz = q.z + q.nz * (q.out + RAIL_OUT);
        barrier(m, p, q, detail);
        const nx = bz - az, nz = ax - bx, n = Math.hypot(nx, nz), way = nx * p.nx + nz * p.nz < 0 ? -1 : 1;
        made.push({ seg: { id: `causeway-${b.edge}-${i}-${k}`, x: (ax + bx) / 2, z: (az + bz) / 2, rot: Math.atan2(bx - ax, bz - az), long: n, nx: (nx / n) * way, nz: (nz / n) * way }, from, to: m.index.length });
      });
      for (const j of jointsAt[i]) joint(m, j, b.width / 2);
      for (const p of lampsAt[i]) {
        const tall = 8.6;
        m.post(p.x, -0.5, p.z, 1, 0.24, CONCRETE, 'plaster', detail ? 7 : 5, 0.2);
        m.post(p.x, 1, p.z, tall, 0.13, STEEL, 'metal', detail ? 7 : 4, 0.075);
        m.bar([p.x, tall, p.z], [p.hx, tall + 0.45, p.hz], 0.1, STEEL);
        m.box(p.hx, tall + 0.32, p.hz, 0.36, 0.12, 0.95, DARK, 'metal', Math.atan2(p.hx - p.x, p.hz - p.z));
        flat(m, [[-0.15, -0.42], [0.15, -0.42], [0.15, 0.42], [-0.15, 0.42]].map(([u, v]) => { const a = Math.atan2(p.hx - p.x, p.hz - p.z), s = Math.sin(a), c = Math.cos(a); return [p.hx + u * c + v * s, tall + 0.3, p.hz - u * s + v * c] as [number, number, number]; }), -1, LAMP, 'lamp');
      }
      // The feet's noses, out from under the deck.
      for (const f of feetAt[i]) m.box(f.x, -2.2, f.z, 1.5, 2.36, 2, shade(CONCRETE, 0.82), 'stone', Math.atan2(l.b.x - l.a.x, l.b.z - l.a.z));
      for (const t of towersAt[i]) this.tower(m, t, b.width / 2, detail, over);
      for (const y of laybysAt[i]) for (const r of y.rods) {
        // A rod against the rail, its line out over the water, and a crate beside it.
        const s = Math.sin(r.rot), c = Math.cos(r.rot);
        m.bar([r.x + 0.5 * c - s * 0.45, DECK_Y, r.z - 0.5 * s - c * 0.45], [r.x + 0.5 * c + s * 1.15, 2.7, r.z - 0.5 * s + c * 1.15], 0.035, DARK);
        m.bar([r.x + 0.5 * c + s * 1.15, 2.7, r.z - 0.5 * s + c * 1.15], [r.x + 0.5 * c + s * 3.4, -0.4, r.z - 0.5 * s + c * 3.4], 0.012, COPING);
        m.box(r.x - 0.9 * c - s * 0.5, DECK_Y, r.z + 0.9 * s - c * 0.5, 0.5, 0.34, 0.36, r.x > r.z ? hex('#3d7f8f') : TIMBER, 'plank', r.rot + 0.3);
      }
    }
    close();
    for (let i = 0; i < this.rails.length; i++) {
      const r = this.rails[i];
      if (r.id.startsWith(`causeway-${b.edge}-`)) this.wall(r);
      if ((i & 31) === 31 && now() - since >= sliceMs) { yield 'distant lights: causeways'; since = now(); }
    }
  }

  private wall(r: Rail): void {
    this.o.collision.addOrientedBox(r.id, r.x, r.z, 0.5, r.long + 0.3, r.rot, 'solid', RAIL_HIGH);
  }

  /** One pair of legs, leaning in, tied twice, a fan of cables each way and a red light on top. */
  private tower(m: Mesher, t: { x: number; z: number; tx: number; tz: number }, half: number, detail: boolean, over: (x: number, z: number) => number): void {
    const { high, reach, out } = TOWER, nx = -t.tz, nz = t.tx, turn = Math.atan2(t.tx, t.tz), foot = half + out;
    const leg = (s: number, y: number): [number, number, number] => { const o = foot * (1 - 0.48 * Math.max(0, y / high)) * s; return [t.x + nx * o, y, t.z + nz * o]; };
    for (const s of [-1, 1]) {
      const [x, , z] = leg(s, 0), down = over(x, z);
      m.box(x, -down - 2, z, 3.8, 3.1, 6, shade(CONCRETE, 0.8), 'stone', turn);
      m.bar(leg(s, -down), leg(s, high * 0.4), 2.7, PYLON, 'plaster');
      m.bar(leg(s, high * 0.4), leg(s, high), 2, PYLON, 'plaster');
      const top = leg(s, high);
      m.box(top[0], high, top[2], 1.5, 0.5, 1.5, COPING, 'plaster', turn);
      m.box(top[0], high + 0.5, top[2], 0.55, 0.7, 0.55, accent(0), 'neon', turn);
      const n = detail ? 6 : 4;
      for (let k = 1; k <= n; k++) for (const way of [-1, 1]) {
        const a = leg(s, high * (0.42 + 0.54 * (k / n))), r = reach * (0.2 + 0.8 * (k / n)) * way, e = half + RAIL_OUT + 0.3;
        m.bar(a, [t.x + nx * e * s + t.tx * r, 0.3, t.z + nz * e * s + t.tz * r], detail ? 0.15 : 0.3, STAY);
      }
    }
    for (const [y, tall] of [[high * 0.38, 1.7], [high * 0.84, 2.3]] as const) {
      const [ax, , az] = leg(-1, y), [bx, , bz] = leg(1, y);
      m.box((ax + bx) / 2, y, (az + bz) / 2, 1.9, tall, Math.hypot(bx - ax, bz - az), PYLON, 'plaster', Math.atan2(bx - ax, bz - az), true);
      // Light up under the crossbeam.
      m.box((ax + bx) / 2, y - 0.14, (az + bz) / 2, 0.3, 0.14, Math.hypot(bx - ax, bz - az) * 0.86, LAMP, 'lamp', Math.atan2(bx - ax, bz - az), true);
    }
  }

  /**
   * Before the walls stop the car: does it go through the barrier it is at? Says how hard it went, m/s, or 0. The
   * barrier is no wall any more then, and `hit` is where.
   */
  crash(car: CausewaysCar, dt: number, hit: { x: number; z: number }): number {
    this.through = Math.max(0, this.through - dt);
    const v = Math.hypot(car.vx, car.vz);
    if (car.airborne || (v < BREAKS_AT.speed && !this.through)) return 0;
    let most = 0;
    for (const r of this.rails) {
      const dx = car.x - r.x, dz = car.z - r.z;
      if (r.pieces >= 0 || dx * dx + dz * dz > 40) continue;
      const across = car.vx * r.nx + car.vz * r.nz, off = dx * r.nx + dz * r.nz, along = dx * Math.sin(r.rot) + dz * Math.cos(r.rot);
      if (across < (this.through ? 1 : BREAKS_AT.across) || off > 0.6 || off + across * dt < -NOSE || Math.abs(along) > r.long / 2 + (this.through ? NOSE : 1.4)) continue;
      this.knockOut(r, car.vx, car.vz);
      if (!this.through) {
        car.vx *= 0.86;
        car.vz *= 0.86;
      }
      this.through = 0.35;
      most = Math.max(most, v);
      hit.x = r.x;
      hit.z = r.z;
    }
    return most;
  }

  private knockOut(r: Rail, vx: number, vz: number): void {
    const index = r.mesh.geometry.index!, a = index.array;
    for (let k = 0; k < r.index.length; k++) a[r.at + k] = r.index[0];
    index.needsUpdate = true;
    this.o.collision.remove(r.id);
    // Those whose pieces these were stay open; the pieces have long sunk.
    r.pieces = this.next;
    const s = Math.sin(r.rot), c = Math.cos(r.rot);
    for (let k = 0; k < EACH; k++) {
      const p = this.pieces[(this.next + k) % PIECES], half = k % 2 ? 1 : -1, still = k > 1, u = still ? (r.long / 2 - 0.12) * half : (r.long / 4) * half;
      Object.assign(p, { on: true, still, x: r.x + s * u, y: DECK_Y, z: r.z + c * u, rx: 0, ry: r.rot, rz: 0, wet: false, turn: still ? 0 : (0.8 + (k + this.next) % 3) * half });
      p.vx = vx * 0.55 + s * half * 2;
      p.vz = vz * 0.55 + c * half * 2;
      p.vy = 3.4 + k;
    }
    this.next = (this.next + EACH) % PIECES;
  }

  private mend(r: Rail): void {
    const index = r.mesh.geometry.index!;
    index.array.set(r.index, r.at);
    index.needsUpdate = true;
    for (let k = 0; k < EACH; k++) this.pieces[(r.pieces + k) % PIECES].on = false;
    r.pieces = -1;
    this.wall(r);
  }

  /** The axles over a joint between two steps: 0 to 2, for the ear and the hand. */
  thumps(car: CausewaysCar, fromX: number, fromZ: number): number {
    let n = 0;
    for (const b of this.plan.bridges) for (const j of b.joints) {
      const dx = car.x - j.x, dz = car.z - j.z;
      if (Math.abs(dx) + Math.abs(dz) > BENT || Math.abs(dz * j.tx - dx * j.tz) > b.width / 2) continue;
      const now = dx * j.tx + dz * j.tz, was = (fromX - j.x) * j.tx + (fromZ - j.z) * j.tz;
      for (const axle of [-1.3, 1.3]) if ((now + axle) * (was + axle) <= 0 && now !== was) n++;
    }
    return n;
  }

  /** Whoever fishes in the lay-bys: made when somebody comes near, by day and in fair weather. */
  private fish(f: CausewaysFrame, make: (() => Angler) | null): void {
    for (const b of this.plan.bridges) for (const y of b.laybys) {
      const [cx, cz] = middleOf(y), near = Math.hypot(cx - f.x, cz - f.z) < SEEN, mine = this.anglers.filter((a) => y.rods.some((r) => r.x === a.x && r.z === a.z));
      if (!mine.length && near && make && f.night < 0.55 && f.storm < 0.4) for (const r of y.rods) {
        const body = make();
        body.root.position.set(r.x - Math.sin(r.rot) * 0.35, DECK_Y, r.z - Math.cos(r.rot) * 0.35);
        body.root.rotation.y = r.rot;
        this.group.add(body.root);
        this.anglers.push({ body, x: r.x, z: r.z });
      } else if (mine.length && Math.hypot(cx - f.x, cz - f.z) > SEEN * 1.2) for (const a of mine) this.leave(a);
    }
  }
  private leave(a: { body: Angler }): void {
    this.anglers.splice(this.anglers.indexOf(a as never), 1);
    a.body.root.removeFromParent();
    a.body.dispose();
  }

  /** One drawn frame. `angler`: a body of the crowd for somebody who fishes. */
  update(f: CausewaysFrame, angler: (() => Angler) | null = null): void {
    for (const m of this.stretches) {
      const { center, radius } = m.geometry.boundingSphere!;
      m.visible = Math.hypot(center.x - f.eye.x, center.z - f.eye.z) - radius < Math.min(f.far, this.low.has(m) ? LOW_FAR : Infinity);
    }
    if ((this.look -= f.dt) <= 0) {
      this.look = 0.5;
      this.fish(f, angler);
      for (const r of this.rails) if (r.pieces >= 0 && Math.hypot(r.x - f.x, r.z - f.z) > MENDED) this.mend(r);
    }
    for (const a of this.anglers) a.body.update(f.dt, 0, false, Infinity, true);
    if (this.pieceMesh) this.fall(f, this.pieceMesh);
    if (this.gullMesh) this.fly(f, this.gullMesh);
    if (f.spray && f.storm > 0.32 && (this.sprayIn -= f.dt) <= 0) {
      this.sprayIn = 0.08 + (1 - f.storm) * 0.22;
      this.burst(f, f.spray);
    }
  }

  private fall(f: CausewaysFrame, mesh: THREE.InstancedMesh): void {
    let n = 0;
    for (const p of this.pieces) {
      if (!p.on) continue;
      if (!p.still) {
        p.vy -= 9.8 * f.dt;
        p.x += p.vx * f.dt;
        p.y += p.vy * f.dt;
        p.z += p.vz * f.dt;
        p.rx += p.turn * 1.7 * f.dt;
        p.rz += p.turn * f.dt;
        if (!p.wet && p.y < 0) {
          p.wet = true;
          p.vx *= 0.2;
          p.vz *= 0.2;
          p.vy = -1.3;
          f.splash(p.x, p.z);
        }
        if (p.y < -4) { p.on = false; continue; }
      }
      // What is left standing is a short end of it.
      mesh.setMatrixAt(n++, M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.rx, p.ry, p.rz)), S.set(1, p.still ? 0.86 : 1, p.still ? 0.16 : 1)));
    }
    S.set(1, 1, 1);
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  private fly(f: CausewaysFrame, mesh: THREE.InstancedMesh): void {
    let n = 0;
    for (const g of this.gulls) {
      const away = Math.hypot(g.x - f.eye.x, g.z - f.eye.z);
      if (away > Math.min(f.far, 170)) { g.up = -1; continue; }
      if (g.up < 0 && f.speed > 14 && Math.hypot(g.x - f.x, g.z - f.z) < 22) {
        // Off, away from what is coming, and round.
        g.up = 0;
        const a = Math.atan2(g.x - f.x, g.z - f.z) + Math.sin(g.own * 7) * 0.7;
        g.fx = Math.sin(a) * 8;
        g.fz = Math.cos(a) * 8;
      }
      if (g.up >= 0) {
        g.up += f.dt;
        if (g.up > 14 && away > 60) g.up = -1;
        const t = g.up, beat = Math.sin(t * 17) * Math.max(0.25, 1 - t * 0.12);
        // Wings out: the folded ones drawn wide.
        P.set(g.x + g.fx * t, 9.2 + Math.min(16, t * 3.2) + beat * 0.08, g.z + g.fz * t);
        M.compose(P, Q.setFromEuler(E.set(-0.15, Math.atan2(g.fx, g.fz), beat * 0.35)), S.set(3.4, 0.8 + beat * 0.3, 1.1));
      } else M.compose(P.set(g.x, 9.06, g.z), Q.setFromEuler(E.set(0, g.rot + Math.sin(f.time * 0.4 + g.own) * 0.5, 0)), S.set(1, 1, 1));
      mesh.setMatrixAt(n++, M);
    }
    S.set(1, 1, 1);
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  /** A sea that breaks on the bridge throws some of itself over the windward rail. */
  private burst(f: CausewaysFrame, to: SoftEmit): void {
    let left = 2;
    for (let k = 0, i = Math.floor(Math.random() * this.rails.length); k < 60 && left && this.rails.length; k++, i = (i + 37) % this.rails.length) {
      const r = this.rails[i];
      if (r.nx * 0.85 + r.nz * 0.53 < 0.3 || Math.hypot(r.x - f.x, r.z - f.z) > 90) continue;
      left--;
      const hard = 0.55 + f.storm * 0.85, dark = 1 - f.night * 0.72;
      to.emit({
        x: r.x + r.nx * 0.8, y: 0.3, z: r.z + r.nz * 0.8, vx: -r.nx * (3 + Math.random() * 4) * hard, vy: (4 + Math.random() * 3.4) * hard, vz: -r.nz * (3 + Math.random() * 4) * hard,
        gravity: -9.8, drag: 0.65, life: 0.8 + Math.random() * 0.4, sizeStart: 0.7, sizeEnd: 2.6, rgb: { r: 0.78 * dark, g: 0.85 * dark, b: 0.91 * dark }, alpha: 0.34 * f.storm,
      });
    }
  }

  /** Shows one of everything once, so that nothing compiles later. `update` puts it right. */
  showAll(): void {
    for (const m of this.stretches) m.visible = true;
    for (const m of [this.pieceMesh, this.gullMesh]) if (m) { m.count = 1; m.visible = true; }
  }

  dispose(): void {
    for (const a of [...this.anglers]) this.leave(a);
    this.group.removeFromParent();
    for (const m of [...this.stretches, this.pieceMesh, this.gullMesh]) {
      m?.geometry.dispose();
      if (m instanceof THREE.InstancedMesh) m.dispose();
    }
    this.material.dispose();
  }
}

const middleOf = (y: { x: number; z: number; rot: number; length: number }): [number, number] => [y.x + (Math.sin(y.rot) * y.length) / 2, y.z + (Math.cos(y.rot) * y.length) / 2];
/** The length of `b` nearest to (x, z). */
function nearest(b: Bridge, x: number, z: number): number {
  let best = 0, least = Infinity;
  b.lengths.forEach((l, i) => { const d = Math.hypot((l.a.x + l.b.x) / 2 - x, (l.a.z + l.b.z) / 2 - z); if (d < least) { least = d; best = i; } });
  return best;
}
/** A flat piece facing up (1) or down (-1). */
function flat(m: Mesher, p: readonly (readonly [number, number, number])[], up: 1 | -1, c: Rgb, finish: Parameters<Mesher['vertex']>[7]): void {
  const v = p.map((q) => m.vertex(q[0], q[1], q[2], 0, up, 0, c, finish));
  m.quad(v[0], v[1], v[2], v[3]);
}
/** A band from station to station along the deck's edge, its outline given as [out from the edge, height], inside first. */
function ribbon(m: Mesher, p: Edge, q: Edge, line: readonly (readonly [number, number])[], c: Rgb | readonly Rgb[], finish: Parameters<Mesher['vertex']>[7] = 'plaster'): void {
  for (let i = 0; i + 1 < line.length; i++) {
    const [o0, y0] = line[i], [o1, y1] = line[i + 1], l = Math.hypot(o1 - o0, y1 - y0) || 1, no = -(y1 - y0) / l, ny = (o1 - o0) / l, col = Array.isArray(c[0]) ? (c as readonly Rgb[])[i] : (c as Rgb);
    const at = (e: Edge, o: number, y: number) => m.vertex(e.x + e.nx * (e.out + o), y, e.z + e.nz * (e.out + o), e.nx * no, ny, e.nz * no, col, finish);
    const [a, b, d, f] = [at(p, o0, y0), at(p, o1, y1), at(q, o1, y1), at(q, o0, y0)];
    m.quad(a, b, d, f);
  }
}
/** One length of barrier: concrete, narrower at the top, and a steel rail over it. */
function barrier(m: Mesher, p: Edge, q: Edge, detail: boolean): void {
  const inside = RAIL_OUT - 0.26, top = RAIL_HIGH - 0.25;
  ribbon(m, p, q, detail ? [[inside, DECK_Y - 0.02], [inside + 0.05, 0.2], [RAIL_OUT - 0.1, 0.42], [RAIL_OUT - 0.08, top], [RAIL_OUT + 0.12, top], [RAIL_OUT + 0.26, DECK_Y - 0.02]] : [[inside, DECK_Y - 0.02], [RAIL_OUT - 0.09, top], [RAIL_OUT + 0.12, top], [RAIL_OUT + 0.26, DECK_Y - 0.02]],
    detail ? [shade(CONCRETE, 0.78), CONCRETE, CONCRETE, COPING, CONCRETE] : [CONCRETE, COPING, CONCRETE]);
  const line = (e: Edge, y: number): [number, number, number] => [e.x + e.nx * (e.out + RAIL_OUT + 0.02), y, e.z + e.nz * (e.out + RAIL_OUT + 0.02)];
  if (detail) {
    m.bar(line(p, RAIL_HIGH), line(q, RAIL_HIGH), 0.09, STEEL);
    for (const k of [0.25, 0.75]) {
      const [a, b] = [line(p, top), line(q, top)];
      m.box(a[0] + (b[0] - a[0]) * k, top, a[2] + (b[2] - a[2]) * k, 0.07, RAIL_HIGH - top, 0.07, STEEL, 'metal');
    }
  } else ribbon(m, p, q, [[RAIL_OUT - 0.04, RAIL_HIGH - 0.07], [RAIL_OUT, RAIL_HIGH + 0.03], [RAIL_OUT + 0.08, RAIL_HIGH - 0.07]], STEEL, 'metal');
}
/** A piece of the same, along z, closed at its ends. */
function barrierPiece(m: Mesher, long: number): void {
  const at = (z: number): Edge => ({ x: -RAIL_OUT, z, nx: 1, nz: 0, out: 0 });
  barrier(m, at(-long / 2), at(long / 2), true);
  for (const s of [-1, 1]) {
    const p: [number, number, number][] = [[-0.26, 0.03, (s * long) / 2], [0.26, 0.03, (s * long) / 2], [0.12, 0.7, (s * long) / 2], [-0.09, 0.7, (s * long) / 2]];
    m.poly(s > 0 ? p : p.reverse(), shade(CONCRETE, 0.62), 'stone');
  }
}
/** Two steel edges and the dark gap between them, across the road. */
function joint(m: Mesher, j: { x: number; z: number; tx: number; tz: number }, half: number): void {
  for (const [a, b, c] of [[-0.17, -0.06, STEEL], [-0.06, 0.06, DARK], [0.06, 0.17, STEEL]] as const) {
    const at = (u: number, s: number): [number, number, number] => [j.x + j.tx * u - j.tz * half * s, DECK_Y + 0.02, j.z + j.tz * u + j.tx * half * s];
    flat(m, [at(a, -1), at(a, 1), at(b, 1), at(b, -1)], 1, c, 'metal');
  }
}
/** A gull on a lamp, looking along z: a body, a head, a bill, folded wings and a tail. */
function gull(): Mesher {
  const m = new Mesher(), white: Rgb = [0.95, 0.96, 0.96], grey: Rgb = [0.6, 0.66, 0.72];
  const ring = (z: number, y: number, r: number): [number, number, number][] => Array.from({ length: 6 }, (_, k) => [Math.cos((k / 6) * Math.PI * 2) * r, y + Math.sin((k / 6) * Math.PI * 2) * r * 0.9, z]);
  const hull = [ring(-0.24, 0.16, 0.02), ring(-0.1, 0.16, 0.085), ring(0.06, 0.18, 0.1), ring(0.15, 0.24, 0.06), ring(0.2, 0.31, 0.062), ring(0.27, 0.31, 0.012)];
  for (let i = 0; i + 1 < hull.length; i++) for (let k = 0; k < 6; k++) {
    const n = (k + 1) % 6, v = ([x, y, z]: [number, number, number], c: number) => { const l = Math.hypot(x, y - c) || 1; return m.vertex(x, y, z, x / l, (y - c) / l, 0, white, 'plaster'); };
    m.quad(v(hull[i][k], hull[i][0][1]), v(hull[i][n], hull[i][0][1]), v(hull[i + 1][n], hull[i + 1][0][1]), v(hull[i + 1][k], hull[i + 1][0][1]));
  }
  m.bar([0, 0.305, 0.25], [0, 0.29, 0.35], 0.028, [0.95, 0.66, 0.16], 'plaster');
  for (const s of [-1, 1]) {
    m.bar([0.08 * s, 0.2, 0.08], [0.06 * s, 0.18, -0.3], 0.05, grey, 'plaster');
    m.bar([0.035 * s, 0.1, 0], [0.035 * s, 0, 0], 0.014, [0.9, 0.6, 0.2], 'plaster');
  }
  return m;
}
