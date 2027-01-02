/** The rest of the living world: gulls (their flight is in `gulls.ts`), dolphins that race the bow, and the Nordlys going by. */
import * as THREE from 'three/webgpu';
import { attribute, cos, cross, Fn, mix, positionGeometry, sin, smoothstep, step, transformNormalToView, uniform, varying, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Boat } from './boat';
import { GULLS, GullSim, type Outside, type Pose } from './gulls';
import { assemble, instanced, uTime, type Kit } from './kit';
import { depthAt, shelterAt } from './layout';
import type { World } from './world';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Which part of a gull a corner belongs to, kept where a painted model keeps its roughness. */
const PARTS = ['gull_body', 'gull_wings', 'gull_legs'] as const;

/** All the gulls in one draw, each in its own pose. */
class GullFlock {
  readonly mesh: THREE.Mesh;
  /** Light of the sky, shining through white feathers from above and off the water from below. */
  private readonly uSky = uniform(new THREE.Color());
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(GULLS * 4), 4);
  private readonly turn = new THREE.InstancedBufferAttribute(new Float32Array(GULLS * 4), 4);
  private readonly wing = new THREE.InstancedBufferAttribute(new Float32Array(GULLS * 4), 4);
  private readonly legs = new THREE.InstancedBufferAttribute(new Float32Array(GULLS), 1);
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly q = new THREE.Quaternion();

  constructor(kit: Kit) {
    const merged = mergeGeometries(PARTS.map((name, part) => {
      const g = kit.get(name).paint!.clone(), color = g.getAttribute('color');
      for (let i = 0; i < color.count; i++) color.setW(i, part);
      return g;
    }), false);
    if (!merged) throw new Error('Couldn’t put the gull together');
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(merged.index);
    for (const key of ['position', 'normal', 'color']) g.setAttribute(key, merged.getAttribute(key));
    g.instanceCount = GULLS;
    for (const [name, a] of [['aAt', this.at], ['aTurn', this.turn], ['aWing', this.wing], ['aLegs', this.legs]] as const) {
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    }

    // Wing angles: at the shoulder, at the wrist, how far the hand is swept back, and 0 … 1 closed.
    const at: N = attribute('aAt', 'vec4'), turn: N = attribute('aTurn', 'vec4'), wing: N = attribute('aWing', 'vec4'), legs: N = attribute('aLegs', 'float');
    const paint: N = attribute('color', 'vec4'), isWing: N = step(0.5, paint.w).mul(step(paint.w, 1.5)), isLeg: N = step(1.5, paint.w);
    const rotate = (v: N): N => v.add(cross(turn.xyz, cross(turn.xyz, v).add(v.mul(turn.w))).mul(2));
    const ROOT = 0.06, WRIST = 0.38;
    const p: N = positionGeometry, n: N = attribute('normal', 'vec3'), side: N = p.x.sign();
    // Worked out for a wing on the left; the right one is its mirror image.
    const spread = p.x.abs(), along = spread.sub(ROOT).div(0.85), hand = smoothstep(WRIST - 0.02, WRIST + 0.02, spread);
    const bend = wing.x.add(wing.y.mul(hand)), nx = n.x.mul(side);
    const place = Fn(() => {
      const arm: N = spread.min(WRIST).sub(ROOT).mul(wing.z.mul(-0.3).add(1)), out: N = spread.sub(WRIST).max(0), far: N = out.mul(cos(wing.z));
      const open: N = vec3(
        arm.mul(cos(wing.x)).add(far.mul(cos(wing.x.add(wing.y)))).add(ROOT),
        p.y.add(arm.mul(sin(wing.x))).add(far.mul(sin(wing.x.add(wing.y)))),
        p.z.add(arm.mul(wing.z).mul(0.35)).sub(out.mul(sin(wing.z))),
      );
      // Closed, it lies along the flank: front edge down, grey side out, the tips crossed over the tail.
      const shut: N = vec3(along.mul(along).mul(-0.07).add(0.076), p.z.sub(mix(0.01, -0.12, along)).mul(-0.42).add(0.03).min(0.075), along.mul(-0.56).add(0.13));
      const w: N = mix(open, shut, wing.w).mul(vec3(side, 1, 1));
      const l: N = mix(vec3(p.x, -0.055, p.z.add(p.y).sub(0.02)), p, legs);
      return rotate(mix(mix(p, w, isWing), l, isLeg).mul(at.w)).add(at.xyz);
    });
    const face = Fn(() => {
      const open: N = vec3(nx.mul(cos(bend)).sub(n.y.mul(sin(bend))), nx.mul(sin(bend)).add(n.y.mul(cos(bend))), n.z);
      const shut: N = vec3(n.y, n.z.negate(), nx.negate());
      return rotate(mix(n, mix(open, shut, wing.w).mul(vec3(side, 1, 1)), isWing));
    });
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
    m.name = 'gull';
    m.positionNode = place();
    m.normalNode = transformNormalToView(varying(face(), 'vGullNormal')).normalize();
    m.colorNode = vec4(paint.rgb, 1) as N;
    m.emissiveNode = paint.rgb.mul(this.uSky) as N;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'gulls';
    this.mesh.frustumCulled = false;
  }

  set(i: number, pose: Pose, scale: number): void {
    this.q.setFromEuler(this.e.set(-pose.pitch, pose.yaw, -pose.bank));
    const swing = Math.sin(pose.beat), k = pose.effort, open = 1 - pose.fold;
    this.at.setXYZW(i, pose.x, pose.y - swing * k * 0.035 * open, pose.z, scale);
    this.turn.setXYZW(i, this.q.x, this.q.y, this.q.z, this.q.w);
    // Down with a straight wing; up with the hand trailing behind, drawn in. Gliding, a shallow M.
    const up = Math.max(0, Math.cos(pose.beat)), shut = Math.max(0, Math.min(1, (pose.fold - 0.3) / 0.7));
    this.wing.setXYZW(i,
      (0.17 + k * (0.06 + swing * 0.52)) * open,
      (-0.2 + k * (0.08 - 0.52 * up + 0.2 * Math.max(0, -Math.cos(pose.beat)))) * open,
      0.12 + k * up * 0.4 + Math.min(pose.fold, 0.4) * 1.7,
      shut * shut * (3 - 2 * shut),
    );
    this.legs.setX(i, pose.stand);
  }

  done(horizon: THREE.Color): void {
    this.uSky.value.copy(horizon).multiplyScalar(0.28);
    for (const a of [this.at, this.turn, this.wing, this.legs]) a.needsUpdate = true;
  }
}

export class Life {
  readonly gulls = new GullSim();
  private readonly flock: GullFlock;
  private readonly pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0, effort: 0, beat: 0, fold: 0, stand: 0 };
  private readonly outside: Outside = { sea: 0, dusk: 0, rain: 0, water: (x, z) => this.world.sea.heightAt(x, z) };
  private readonly boatAt = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly dolphins: THREE.InstancedMesh[];
  private readonly ship: THREE.Group;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly none = new THREE.Vector3(0, 0, 0);
  private readonly sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  /** Seconds the dolphins have been alongside; negative when they are elsewhere. */
  private pod = -1;
  private readonly leaps = [0, 0, 0, 0].map((_, i) => ({ t: i * 0.48, x: 0, z: 0, yaw: 0, side: i % 2 ? 1 : -1, up: false, there: false, wakeT: 0 }));
  /** Seconds since the Nordlys left the southern horizon. */
  private voyage = 60;

  constructor(scene: THREE.Scene, kit: Kit, private readonly world: World, private readonly onLeap: (x: number, y: number, z: number) => void) {
    this.flock = new GullFlock(kit);
    this.dolphins = instanced(kit.get('dolphin'), world.skins, this.leaps.length, 'dolphins', false);
    this.ship = assemble(kit.get('coaster'), world.skins, 'nordlys', false);
    scene.add(this.flock.mesh, ...this.dolphins, this.ship);
    for (const mesh of this.dolphins) mesh.visible = false;
  }

  race(): void {
    this.pod = 0;
  }

  /** Exposed for automated checks: how many dolphins are currently leaping alongside. */
  get dolphinsActive(): number {
    return this.leaps.reduce((n, d) => n + (d.there ? 1 : 0), 0);
  }

  /** Nobody alongside: a new game, or back to the title. */
  settle(): void {
    this.pod = -1;
    for (const d of this.leaps) d.there = false;
  }

  /** Where the Nordlys is. */
  get nordlys(): THREE.Vector3 {
    return this.ship.position;
  }

  update(dt: number, boat: Boat): void {
    const h = boat.hull, now = this.world.now, o = this.outside, at = this.boatAt;
    o.sea = now.sea; o.rain = now.rain; o.dusk = this.world.dusk; o.gust = this.world.gustAt(h.renderPosition.x, h.renderPosition.z);
    at.x = h.renderPosition.x; at.z = h.renderPosition.z; at.vx = h.velocity.x; at.vz = h.velocity.z;
    this.gulls.update(dt, o, at);
    this.gulls.birds.forEach((b, i) => {
      this.flock.set(i, this.gulls.pose(i, this.pose), b.scale);
      if (!b.wet) return;
      b.wet = false;
      this.world.foam.splash(b.x, b.z, 0.55, 0.5);
    });
    this.flock.done(this.world.sky.skyHorizon);
    this.leap(dt, boat);
    this.sail(dt);
  }

  /** Four of them, arcing out of the bow wave in turn, for as long as you keep your speed up in open water. */
  private leap(dt: number, boat: Boat): void {
    if (this.pod >= 0) this.pod += dt;
    if (this.pod > 38) this.pod = -1;
    const on = this.pod >= 0 || this.leaps.some((d) => d.there);
    for (const mesh of this.dolphins) mesh.visible = on;
    if (!on) return;
    const h = boat.hull, s = Math.sin(h.renderYaw), c = Math.cos(h.renderYaw);
    const px = h.renderPosition.x, pz = h.renderPosition.z;
    // Dolphins stay away in the worst of the storm (`sea >= 0.65`).
    const join = this.pod >= 0 && h.speed > 4 && shelterAt(px, pz) > 0.7 && this.world.now.sea < 0.65;
    this.leaps.forEach((d, i) => {
      d.t += dt;
      const span = 2.15 + (i % 3) * 0.25;
      const airFrac = 0.76;
      if (d.t > span) {
        d.t -= span;
        const side = i % 2 ? 1 : -1, out = 4.6 + (i % 2) * 1.4 + (i >> 1) * 1.8, ahead = 5.0 + (i % 3) * 2.6;
        d.side = side;
        d.x = px + s * ahead + c * side * out;
        d.z = pz + c * ahead - s * side * out;
        d.yaw = h.renderYaw;
        d.up = false;
        d.wakeT = 0;
        // Whoever is mid-arc finishes the leap, then they are gone.
        d.there = join && depthAt(d.x, d.z) > 3;
      }
      const pace = Math.max(5.5, h.speed * 1.04), k = d.t / span;
      // Gently stay aligned with the bow wave as the boat turns.
      d.yaw += Math.atan2(Math.sin(h.renderYaw - d.yaw), Math.cos(h.renderYaw - d.yaw)) * Math.min(1, dt * 2.8);
      d.x += Math.sin(d.yaw) * pace * dt;
      d.z += Math.cos(d.yaw) * pace * dt;
      const water = this.world.sea.sample(d.x, d.z, this.sample).height;
      let y = water - 1.3;
      let pitch = 0;
      let roll = 0;
      if (k <= airFrac) {
        const u = k / airFrac;
        const arc = Math.sin(u * Math.PI);
        y = water - 0.56 + arc * 1.62;
        // Follow the real tangent of the leap arc so they curve smoothly up, crest flat, and dive head-first back in.
        const vy = ((1.62 * Math.PI) / (span * airFrac)) * Math.cos(u * Math.PI);
        pitch = Math.max(-0.56, Math.min(0.56, Math.atan2(-vy, pace)));
        roll = arc * 0.14 * d.side;
      }
      const out = d.there && k <= airFrac && y > water - 0.08;
      if (out !== d.up) {
        d.up = out;
        this.onLeap(d.x, water, d.z);
        this.world.foam.splash(d.x, d.z, 1.9, 1.0);
        this.world.foam.splash(d.x - Math.sin(d.yaw) * 0.7, d.z - Math.cos(d.yaw) * 0.7, 1.2, 0.75);
      } else if (d.there && k > airFrac && k < airFrac + 0.14) {
        d.wakeT -= dt;
        if (d.wakeT <= 0) {
          d.wakeT = 0.09;
          this.world.foam.splash(d.x, d.z, 1.0, 0.45);
        }
      }
      this.e.set(pitch, d.yaw, roll);
      this.m.compose(this.p.set(d.x, y, d.z), this.q.setFromEuler(this.e), d.there ? this.one : this.none);
      for (const mesh of this.dolphins) mesh.setMatrixAt(i, this.m);
    });
    for (const mesh of this.dolphins) mesh.instanceMatrix.needsUpdate = true;
  }

  /** The Nordlys keeps her own timetable, up the east side and away. */
  private sail(dt: number): void {
    this.voyage = (this.voyage + dt) % 420;
    const z = 900 - this.voyage * 4.6, x = 640 + Math.sin(this.voyage * 0.008) * 60;
    const s = this.world.sea.sample(x, z, this.sample);
    this.ship.position.set(x, s.height * 0.35, z);
    this.ship.rotation.set(Math.sin(uTime.value * 0.5) * 0.02 * (1 + this.world.now.sea * 2), Math.PI, Math.sin(uTime.value * 0.42) * 0.03 * (1 + this.world.now.sea * 2));
  }
}
