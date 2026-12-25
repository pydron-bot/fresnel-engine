/**
 * The character controller, the same over every backend: it only asks the world questions and moves its own capsule.
 * Each fixed step it walks (sliding along walls, up steps, never up what is too steep), falls or jumps, finds the
 * ground, pushes and presses on dynamic bodies, and is carried by whatever it stands on.
 */
import { Quaternion, Vector3 } from 'three';
import type { PhysicsWorldBase } from './base';
import { cos, toV3, type V3 } from './math';
import { shapeDef, type ShapeDef } from './shapes';
import type { PhysicsBodyId, PhysicsCharacterSpec, PhysicsCharacter, PhysicsFilter, PhysicsHit, PhysicsVector } from './types';

/** Kept between the capsule and everything else, m. */
const SKIN = 0.01;
/**
 * The body others collide with ends this far above the feet, m. What the character stands on is pressed by its weight
 * alone and may rise and tilt under it; a kinematic capsule touching it would hold it down with endless force.
 */
const FEET = 0.12;
const TURN: [number, number, number, number] = [0, 0, 0, 1];
const DOWN: V3 = [0, -1, 0];
const UP: V3 = [0, 1, 0];

interface Build {
  radius: number;
  height: number;
  slope: number;
  stepHeight: number;
  mass: number;
  push: number;
  gravityScale: number;
  layer: number;
  mask: number;
}

export interface CharacterRecord {
  id: number;
  body: PhysicsBodyId;
  build: Build;
  /** Feet, walk (x, z), fall speed, momentum taken into the air (x, z), last velocity, ground normal. */
  state: number[];
  ground: PhysicsBodyId | null;
  grounded: boolean;
}

export class Character implements PhysicsCharacter {
  readonly body: PhysicsBodyId;
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly groundNormal = new Vector3(0, 1, 0);
  grounded = false;
  ground: PhysicsBodyId | null = null;
  private readonly shape: ShapeDef;
  private readonly build: Build;
  private readonly filter: PhysicsFilter;
  private readonly noGround: PhysicsFilter;
  private wishX = 0;
  private wishZ = 0;
  private fall = 0;
  private driftX = 0;
  private driftZ = 0;
  private climbing = false;

  constructor(private readonly world: PhysicsWorldBase, readonly id: number, spec: PhysicsCharacterSpec, from?: CharacterRecord) {
    if (from) this.build = from.build;
    else {
      const b = (this.build = {
        radius: spec.radius ?? 0.3, height: spec.height ?? 1.8, slope: cos(((spec.maxSlope ?? 50) * Math.PI) / 180), stepHeight: spec.stepHeight ?? 0.35,
        mass: spec.mass ?? 75, push: spec.push ?? 400, gravityScale: spec.gravityScale ?? 1, layer: spec.layer ?? 0, mask: spec.mask ?? 0xffff,
      });
      if (!Object.values(b).every(Number.isFinite) || b.stepHeight < 0 || b.mass <= 0 || b.push < 0 || (spec.maxSlope ?? 50) < 0 || (spec.maxSlope ?? 50) >= 90) throw new RangeError('Invalid character');
    }
    const { radius, height, layer, mask } = this.build;
    const capsule = { kind: 'capsule', radius, height, offset: [0, height / 2, 0] } as const;
    this.shape = shapeDef(capsule);
    if (from) this.body = from.body;
    else {
      const feet = toV3(spec.position, 'position'), clear = height - FEET > radius * 2 ? FEET : 0;
      this.position.set(...feet);
      const solid = { kind: 'capsule', radius, height: height - clear, offset: [0, (height + clear) / 2, 0] } as const;
      this.body = world.addBody({ kind: 'kinematic', shape: solid, position: feet, layer, mask, friction: 0.4, ...(spec.tag === undefined ? {} : { tag: spec.tag }) });
    }
    const agrees = (id: PhysicsBodyId): boolean => id !== this.body && world.touches(id, layer);
    this.filter = { mask, test: agrees };
    this.noGround = { mask, test: (id) => agrees(id) && id !== this.ground };
  }

  static from(world: PhysicsWorldBase, rec: CharacterRecord): Character {
    return new Character(world, rec.id, { position: [0, 0, 0] }, rec).restore(rec);
  }

  /** Is it the one a snapshot tells of? After going back its number may belong to another. */
  is(rec: CharacterRecord): boolean {
    return rec.body === this.body && (Object.keys(this.build) as (keyof Build)[]).every((k) => rec.build[k] === this.build[k]);
  }

  /** Going back in time may have taken it out of the world, and given its body's ID to something else. */
  private here(): boolean {
    return this.world.characters().includes(this);
  }

  record(): CharacterRecord {
    const { position: p, velocity: v, groundNormal: n } = this;
    return {
      id: this.id, body: this.body, build: this.build, ground: this.ground, grounded: this.grounded,
      state: [p.x, p.y, p.z, this.wishX, this.wishZ, this.fall, this.driftX, this.driftZ, v.x, v.y, v.z, n.x, n.y, n.z],
    };
  }

  restore(rec: CharacterRecord): this {
    const s = rec.state;
    this.position.set(s[0], s[1], s[2]);
    [this.wishX, this.wishZ, this.fall, this.driftX, this.driftZ] = s.slice(3, 8);
    this.velocity.set(s[8], s[9], s[10]);
    this.groundNormal.set(s[11], s[12], s[13]);
    this.ground = rec.ground;
    this.grounded = rec.grounded;
    return this;
  }

  walk(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Invalid walking speed');
    this.wishX = x;
    this.wishZ = z;
  }

  jump(speed: number): boolean {
    if (!this.grounded || !(speed > 0) || !this.here()) return false;
    // What carries it goes with it: a jump from a moving platform keeps the platform's speed.
    if (this.ground !== null && this.world.hasBody(this.ground)) {
      const v = this.world.velocityAt(this.ground, this.position, new Vector3());
      this.driftX = v.x;
      this.driftZ = v.z;
      speed += Math.max(0, v.y);
    }
    this.fall = speed;
    this.grounded = false;
    this.ground = null;
    return true;
  }

  teleport(feet: PhysicsVector): void {
    if (!this.here()) throw new RangeError('This character is no longer in the world');
    this.position.set(...toV3(feet, 'position'));
    this.fall = this.driftX = this.driftZ = 0;
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.ground = null;
    this.world.teleport(this.body, this.position);
  }

  pose(out: Vector3): Vector3 {
    if (!this.here()) return out.copy(this.position);
    this.world.pose(this.body, out, SPIN);
    return out;
  }

  remove(): void {
    if (this.here()) this.world.removeBody(this.body);
  }

  /** What the last tick really did to the capsule: a character teleported by its body follows it. */
  settle(): void {
    this.world.position(this.body, this.position);
  }

  private cast(d: V3, far: number, filter = this.filter): PhysicsHit | null {
    const p = this.position;
    return this.world.castDef(this.shape, [p.x, p.y, p.z], TURN, d, far, filter);
  }

  /** One fixed step, before the solver's. */
  update(h: number): void {
    const p = this.position, w = this.world, b = this.build;
    if (this.ground !== null && !w.hasBody(this.ground)) {
      this.ground = null;
      this.grounded = false;
    }
    this.part();
    const x0 = p.x, y0 = p.y, z0 = p.z, was = this.grounded;
    if (was) {
      this.fall = this.driftX = this.driftZ = 0;
      const n = this.groundNormal, dx = this.wishX * h, dz = this.wishZ * h;
      // Along the ground, at the speed asked for across it.
      this.slide(dx, n.y > 0.2 ? -(n.x * dx + n.z * dz) / n.y : 0, dz, h);
    } else {
      this.fall = Math.max(-60, this.fall + w.gravity.y * b.gravityScale * h);
      this.slide((this.wishX + this.driftX) * h, this.fall * h, (this.wishZ + this.driftZ) * h, h);
    }
    const still = Math.abs(p.x - x0) + Math.abs(p.y - y0) + Math.abs(p.z - z0) < 1e-4;
    if (this.fall <= 0 || still) this.land(was ? b.stepHeight : 0, still);
    this.velocity.set((p.x - x0) / h, (p.y - y0) / h, (p.z - z0) / h);
    if (this.ground !== null) this.ride(this.ground, h);
    w.driveTo(this.body, p.x, p.y, p.z);
  }

  /** Get out of walls, moving things and the ground that came into it. Other dynamic bodies are the solver's to push away. */
  private part(): void {
    const p = this.position;
    for (let turn = 0; turn < 4; turn++) {
      let deep = 1e-4, nx = 0, ny = 0, nz = 0;
      for (const o of this.world.overlapDef(this.shape, [p.x, p.y, p.z], TURN, this.filter)) {
        if (o.depth <= deep || (o.body !== this.ground && this.world.bodyKind(o.body) === 'dynamic')) continue;
        deep = o.depth;
        nx = o.normal.x;
        ny = o.normal.y;
        nz = o.normal.z;
      }
      if (deep === 1e-4) return;
      p.x += nx * (deep + SKIN * 0.5);
      p.y += ny * (deep + SKIN * 0.5);
      p.z += nz * (deep + SKIN * 0.5);
    }
  }

  private walkable(ny: number): boolean {
    return ny >= this.build.slope;
  }

  /** Is what the capsule rests on fit to stand on? On the edge of a step the surface just inside it counts. */
  private stands(hit: PhysicsHit): boolean {
    if (this.walkable(hit.normal.y)) return true;
    if (hit.normal.y < 0.05) return false;
    const p = this.position, x = hit.point.x - p.x, z = hit.point.z - p.z, l = Math.sqrt(x * x + z * z);
    if (l < 1e-6 || l > this.build.radius * 0.95) return false;
    const over: V3 = [hit.point.x + (x / l) * 0.02, hit.point.y + 0.05, hit.point.z + (z / l) * 0.02];
    const top = this.world.raycast(over, DOWN, 0.1, this.filter);
    return !!top && top.distance > 0 && this.walkable(top.normal.y);
  }

  private slide(x: number, y: number, z: number, h: number): void {
    const p = this.position, walls: Vector3[] = [], ground = this.grounded;
    for (let turn = 0; turn < 5; turn++) {
      const len = Math.sqrt(x * x + y * y + z * z);
      if (len < 1e-7) return;
      const d: V3 = [x / len, y / len, z / len], hit = this.cast(d, len + SKIN);
      if (!hit) {
        p.set(p.x + x, p.y + y, p.z + z);
        return;
      }
      const go = Math.min(len, Math.max(0, hit.distance - SKIN));
      p.set(p.x + d[0] * go, p.y + d[1] * go, p.z + d[2] * go);
      const rest = 1 - go / len;
      x *= rest;
      y *= rest;
      z *= rest;
      const n = hit.normal.clone(), floor = this.walkable(n.y);
      if (!floor) this.push(hit, h);
      if (ground && !floor) {
        if (n.y > -0.2 && this.climb(x, z)) return;
        // On its feet a slope too steep to climb is a wall.
        n.y = 0;
        if (n.lengthSq() < 1e-6) return;
        n.normalize();
        y = 0;
      }
      if (!ground) this.bounce(n);
      const into = x * n.x + y * n.y + z * n.z;
      if (into < 0) {
        x -= n.x * into;
        y -= n.y * into;
        z -= n.z * into;
      }
      // In a corner, along the crease; in a corner of three, nowhere.
      for (const o of walls) {
        if (x * o.x + y * o.y + z * o.z >= -1e-9) continue;
        const c = new Vector3().crossVectors(o, n), cc = c.lengthSq(), s = cc > 1e-9 ? (x * c.x + y * c.y + z * c.z) / cc : 0;
        x = c.x * s;
        y = c.y * s;
        z = c.z * s;
        if (walls.some((q) => q !== o && x * q.x + y * q.y + z * q.z < -1e-9)) return;
      }
      walls.push(n);
    }
  }

  /** In the air, lose the speed that went into a wall, a ceiling or a slope too steep to stand on, and slide with the rest. */
  private bounce(n: Vector3): void {
    const into = this.driftX * n.x + this.fall * n.y + this.driftZ * n.z;
    if (into >= 0) return;
    this.driftX -= n.x * into;
    this.fall -= n.y * into;
    this.driftZ -= n.z * into;
  }

  /** Try to get over what is in the way: up, on, and down again. */
  private climb(x: number, z: number): boolean {
    const p = this.position, { stepHeight, radius } = this.build, len = Math.sqrt(x * x + z * z);
    if (len < 1e-6 || stepHeight <= 0) return false;
    const x0 = p.x, y0 = p.y, z0 = p.z, back = (): false => {
      p.set(x0, y0, z0);
      return false;
    };
    const roof = this.cast(UP, stepHeight + SKIN), rise = roof ? Math.max(0, roof.distance - SKIN) : stepHeight;
    if (rise < 0.01) return back();
    p.y += rise;
    // Far enough in that the round foot finds the step and not only its edge.
    const d: V3 = [x / len, 0, z / len], reach = Math.max(len, radius * 0.15), wall = this.cast(d, reach + SKIN);
    const on = wall ? Math.max(0, wall.distance - SKIN) : reach;
    if (on < 1e-4) return back();
    p.x += d[0] * Math.min(on, len);
    p.z += d[2] * Math.min(on, len);
    const probe = new Vector3(p.x, p.y, p.z);
    p.x = x0 + d[0] * on;
    p.z = z0 + d[2] * on;
    let floor = this.cast(DOWN, rise + SKIN);
    if (!floor || floor.point.y > y0 + stepHeight + SKIN || !this.stands(floor)) return back();
    p.copy(probe);
    floor = this.cast(DOWN, rise + SKIN);
    if (!floor) return back();
    p.y -= Math.max(0, floor.distance - SKIN);
    this.climbing = true;
    return true;
  }

  private land(reach: number, still: boolean): void {
    const p = this.position, floor = this.cast(DOWN, reach + SKIN * 2), stays = this.climbing || still;
    this.climbing = false;
    // Half way up a step, or wedged where it can't fall any further, it stands too.
    if (floor && (stays || this.stands(floor))) {
      p.y -= floor.distance - SKIN;
      this.grounded = true;
      this.ground = floor.body;
      this.fall = 0;
      // Over an edge the ground is as flat as the step it belongs to.
      if (this.walkable(floor.normal.y)) this.groundNormal.copy(floor.normal);
      else this.groundNormal.set(0, 1, 0);
      return;
    }
    if (this.grounded && this.ground !== null) {
      const v = this.world.velocityAt(this.ground, p, new Vector3());
      this.driftX = v.x;
      this.driftZ = v.z;
    }
    this.grounded = false;
    this.ground = null;
    this.groundNormal.set(0, 1, 0);
  }

  /** Press on the ground, and go where it goes. */
  private ride(ground: PhysicsBodyId, h: number): void {
    const p = this.position, w = this.world, kind = w.bodyKind(ground);
    if (kind === 'static') return;
    const to = w.carried(ground, p.x, p.y, p.z, new Vector3()).sub(p), len = to.length();
    if (kind === 'dynamic') w.applyImpulse(ground, [0, this.build.mass * w.gravity.y * this.build.gravityScale * h, 0], p);
    if (len < 1e-7) return;
    const d: V3 = [to.x / len, to.y / len, to.z / len], hit = this.cast(d, len + SKIN, this.noGround), go = hit ? Math.min(len, Math.max(0, hit.distance - SKIN)) : len;
    p.set(p.x + d[0] * go, p.y + d[1] * go, p.z + d[2] * go);
  }

  /** Shove a dynamic body it walked into, no harder than `push` and no faster than it walks. */
  private push(hit: PhysicsHit, h: number): void {
    const w = this.world, n = hit.normal;
    if (!this.build.push || w.bodyKind(hit.body) !== 'dynamic') return;
    const l = Math.sqrt(n.x * n.x + n.z * n.z);
    if (l < 0.2) return;
    const x = -n.x / l, z = -n.z / l, wish = this.wishX * x + this.wishZ * z, v = w.velocityAt(hit.body, hit.point, new Vector3());
    const more = wish - (v.x * x + v.z * z);
    if (more <= 0) return;
    const j = Math.min(this.build.push * h, more * w.mass(hit.body));
    // At the height of its middle where the capsule reaches that far, so crates slide more than they tip.
    const c = w.middle(hit.body), y = Math.min(Math.max(c, this.position.y), this.position.y + this.build.height);
    w.applyImpulse(hit.body, [x * j, 0, z * j], [hit.point.x, y, hit.point.z]);
  }
}

const SPIN = new Quaternion();
