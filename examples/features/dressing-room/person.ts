/** Somebody in the dressing room: they walk where they are sent, and fall and get up. */
import * as THREE from 'three/webgpu';
import { Hands, mergeRigidParts, Wardrobe, type HandEvent } from 'fresnel-engine/characters';

/** One step of something that takes many frames. */
export type Steps = Generator<void, void, void>;
const WALK = 1.15, TURN = 3.2;
const turnTo = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Person {
  readonly wardrobe: Wardrobe;
  hands: Hands;
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips: Record<'Idle' | 'Walk' | 'Fall' | 'Down' | 'GetUp', THREE.AnimationAction>;
  private doing: 'stand' | 'Fall' | 'Down' | 'GetUp' = 'stand';
  private speed = 0;
  private turning = 0;
  /** How long this frame is, s: for the steps. */
  dt = 1 / 60;

  constructor(readonly name: string, readonly model: THREE.Object3D, animations: readonly THREE.AnimationClip[], private readonly ground: THREE.Object3D, private readonly tell: (who: Person, e: HandEvent) => void) {
    // The near body, without the hats and bags this model brings along for a crowd.
    const spare: THREE.Object3D[] = [];
    model.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      o.castShadow = o.receiveShadow = true;
      if (o.userData.lod === 1 || o.name.endsWith('_far') || (o.userData.variant !== undefined && !/_(hair|ponytail)$/.test(o.name))) spare.push(o);
    });
    for (const o of spare) o.removeFromParent();
    if (!model.getObjectByProperty('isSkinnedMesh', true)) for (const m of mergeRigidParts(model)) m.castShadow = m.receiveShadow = true;
    this.mixer = new THREE.AnimationMixer(model);
    const action = (name: string, once = false): THREE.AnimationAction => {
      const a = this.mixer.clipAction(animations.find((c) => c.name === name)!);
      if (once) a.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
      return a.play().setEffectiveWeight(0);
    };
    this.clips = { Idle: action('Idle'), Walk: action('Walk'), Fall: action('Fall', true), Down: action('Down'), GetUp: action('GetUp', true) };
    this.clips.Idle.setEffectiveWeight(1);
    this.wardrobe = new Wardrobe(model);
    this.hands = this.fresh();
  }

  private fresh(): Hands {
    return new Hands(this.wardrobe, { ground: this.ground, on: (e) => this.tell(this, e) });
  }

  /** Into the room, or out of it. What they held stays. */
  come(x: number, z: number, yaw: number): void {
    this.model.position.set(x, 0, z);
    this.model.rotation.y = yaw;
    this.ground.add(this.model);
    this.hands = this.fresh();
    this.speed = this.turning = 0;
  }
  leave(): void {
    this.hands.dispose();
    this.doing = 'stand';
    this.model.removeFromParent();
  }

  get stands(): boolean {
    return this.doing === 'stand';
  }

  *turn(yaw: number): Steps {
    for (let off = turnTo(this.model.rotation.y, yaw); Math.abs(off) > 0.01; off = turnTo(this.model.rotation.y, yaw)) {
      this.turning = Math.sign(off) * Math.min(TURN, Math.abs(off) * 7 + 0.05);
      yield;
    }
    this.turning = 0;
  }

  /** Walk there, and look that way at the end. */
  *go(x: number, z: number, yaw?: number): Steps {
    const at = this.model.position;
    for (;;) {
      const dx = x - at.x, dz = z - at.z, far = Math.hypot(dx, dz);
      if (far < 0.012) break;
      const off = turnTo(this.model.rotation.y, far < 0.12 ? this.model.rotation.y : Math.atan2(dx, dz));
      this.turning = THREE.MathUtils.clamp(off * 7, -TURN, TURN);
      // First round, then on; slower towards the end.
      const want = Math.min(WALK, far * 3 + 0.08) * Math.max(0, Math.cos(off)) ** 2;
      this.speed += THREE.MathUtils.clamp(want - this.speed, -3.6 * this.dt, 1.8 * this.dt);
      const step = Math.min(far, this.speed * this.dt);
      at.x += (dx / far) * step;
      at.z += (dz / far) * step;
      yield;
    }
    this.speed = this.turning = 0;
    if (yaw !== undefined) yield* this.turn(yaw);
  }

  *wait(seconds: number): Steps {
    for (let t = 0; t < seconds; t += this.dt) yield;
  }

  /** Down, and up again after a moment. */
  *fall(): Steps {
    this.speed = this.turning = 0;
    const play = (name: 'Fall' | 'Down' | 'GetUp'): number => {
      this.doing = name;
      this.clips[name].reset().play();
      return this.clips[name].getClip().duration;
    };
    const long = play('Fall');
    yield* this.wait(0.18);
    this.hands.fallen = true;
    yield* this.wait(long - 0.18);
    play('Down');
    yield* this.wait(0.9);
    yield* this.wait(play('GetUp'));
    this.doing = 'stand';
    this.hands.fallen = false;
    yield* this.wait(0.4);
  }

  update(dt: number): void {
    this.dt = dt;
    this.model.rotation.y += this.turning * dt;
    const step = Math.max(this.speed / WALK, Math.min(0.45, Math.abs(this.turning) * 0.25)), { Idle, Walk } = this.clips;
    for (const [name, clip] of Object.entries(this.clips)) {
      const want = this.doing === 'stand' ? (name === 'Walk' ? step : name === 'Idle' ? 1 - step : 0) : name === this.doing ? 1 : 0;
      clip.setEffectiveWeight(clip.getEffectiveWeight() + (want - clip.getEffectiveWeight()) * Math.min(1, dt * 11));
    }
    Walk.setEffectiveTimeScale(Math.max(0.55, this.speed / 1.6 / this.model.scale.x));
    Idle.setEffectiveTimeScale(1);
    this.mixer.update(dt);
    this.model.updateMatrixWorld(true);
  }
}
