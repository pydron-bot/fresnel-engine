/**
 * Visitors on trial (`?visit=1`, Port Sterling, the web page only): models carved and turned by Bloodlathe from our own drawings,
 * walking about beside the quay so that they can be judged in the game's light. Nothing here is loaded without the switch.
 * `&me=worker`: the worker is the player instead. He has our own bones and moves (`scripts/lathe/ours.py`, `moves.ts`).
 */
import { AnimationMixer, Box3, Group, LoopRepeat, MathUtils, Mesh, type AnimationAction, type AnimationClip, type BufferGeometry, type Material, type Object3D, type Scene } from 'three';
import { Wardrobe } from '../../src/kits/characters/dress';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldSkylight } from '../../src/world/skylight';
import { toNodeMaterial } from '../../src/webgpu/materials/toNodeMaterial';
import { CURBSIDE_SKYLIGHT } from './curbsideLook';
import { curbsideAssetUrl } from './curbsideRelease';

type Spot = { x: number; z: number };
type Height = (x: number, z: number) => number;

/** A model with its moves, and one of them playing. */
export class Mover {
  readonly group = new Group();
  private readonly mixer: AnimationMixer;
  private readonly moves = new Map<string, AnimationAction>();
  private now = '';
  private mien = '';
  /** How long each of them has been the one: a fade that began is finished first, or the pose would jump. */
  private since = 1;
  private sinceLook = 1;
  constructor(scene: Object3D, clips: AnimationClip[], readonly at: Spot, public yaw: number) {
    this.group.add(scene);
    this.mixer = new AnimationMixer(scene);
    for (const clip of clips) this.moves.set(clip.name, this.mixer.clipAction(clip).setLoop(LoopRepeat, Infinity));
  }
  play(name: string, rate = 1) {
    const next = this.moves.get(name);
    if (!next) return;
    next.timeScale = rate;
    if (name === this.now || this.since < 0.35) return;
    const last = this.moves.get(this.now);
    next.reset().setEffectiveWeight(1).play();
    if (last) last.crossFadeTo(next, 0.35, false);
    this.now = name;
    this.since = 0;
  }
  /** The face moves for itself, over whatever the body does. */
  look(name: string) {
    const next = this.moves.get(name);
    if (!next || name === this.mien || this.sinceLook < 0.25) return;
    const last = this.moves.get(this.mien);
    next.reset().setEffectiveWeight(1).play();
    if (last) last.crossFadeTo(next, 0.25, false);
    this.mien = name;
    this.sinceLook = 0;
  }
  /** Turns toward a place, at most `rate` radians a second. Returns how far is left to turn. */
  face(to: Spot, rate: number, dt: number) {
    const want = Math.atan2(to.x - this.at.x, to.z - this.at.z), off = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += MathUtils.clamp(off, -rate * dt, rate * dt);
    return Math.abs(off);
  }
  forward(speed: number, dt: number) {
    this.at.x += Math.sin(this.yaw) * speed * dt;
    this.at.z += Math.cos(this.yaw) * speed * dt;
  }
  update(dt: number, height: Height) {
    this.group.position.set(this.at.x, height(this.at.x, this.at.z), this.at.z);
    this.group.rotation.y = this.yaw;
    this.since += dt;
    this.sinceLook += dt;
    this.mixer.update(dt);
  }
}

/** A turned thing comes in a piece for each plank and bolt, all with the same pictures: one mesh draws them all. */
export function inOnePiece(model: Object3D): Mesh {
  const parts: BufferGeometry[] = [];
  let first: Mesh | undefined;
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    first ??= o;
    parts.push((o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld));
  });
  const whole = first && mergeGeometries(parts);
  if (!whole) throw new Error('The pieces do not fit together');
  return new Mesh(whole, first!.material);
}

/** Somebody to play as: new copies of the body, or of its bones alone, with the moves that fit it. */
export class Figure {
  private face?: Mover;
  private things?: Wardrobe;
  private hurt = 0;
  private health = 1;
  constructor(private readonly scene: Object3D, readonly clips: AnimationClip[]) {}
  body(): Object3D {
    const body = clone(this.scene);
    // the mover turns only its own, empty group: the body belongs to the game
    this.face = new Mover(body, this.clips.filter((c) => c.name.startsWith('Face_')), { x: 0, z: 0 }, 0);
    body.removeFromParent();
    this.face.look('Face_Idle');
    this.things = new Wardrobe(body);
    return body;
  }
  bones(): Object3D {
    const bones = clone(this.scene), drawn: Object3D[] = [];
    bones.traverse((o) => { if (o instanceof Mesh) drawn.push(o); });
    for (const o of drawn) o.removeFromParent();
    return bones;
  }
  /** `health`: 0 to 1. Every hit frightens him for a while, and below a third he stays frightened. */
  update(dt: number, health = 1, aiming = false) {
    if (health < this.health - 0.01) this.hurt = 1.6;
    this.health = health;
    this.hurt = Math.max(0, this.hurt - dt);
    this.face?.look(this.hurt || health < 0.34 ? 'Face_Scared' : aiming ? 'Face_Angry' : 'Face_Idle');
    this.face?.update(dt, () => 0);
    for (const side of ['L', 'R'] as const) this.things?.hand(side, aiming ? 'hold' : 'relaxed');
    this.things?.update(dt);
  }
}

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Whether the dog runs to catch up: it begins far off and ends close by, or it would change its mind with every step. */
export const runs = (gap: number, running: boolean) => gap > (running ? 3.5 : 5.5);

/** Ground speed of each walk in metres a second, measured at the foot that stands. */
const PACE = { man: 1.03, dog: 0.78, run: 3 };
/** The worker's round beside the quay, and where the cannon looks out to sea. */
const ROUND: Spot[] = [{ x: -243, z: -79.5 }, { x: -226, z: -79.5 }, { x: -226, z: -70 }, { x: -243, z: -70 }];
const CANNON = { x: -235, z: -62, yaw: 0 };

/** `me`: who the player is, if it is one of them. */
export async function inviteVisitors(scene: Scene, height: Height, me?: string | null) {
  const loader = new GLTFLoader(), load = (name: string) => loader.loadAsync(curbsideAssetUrl(`visitors/${name}.glb`));
  const [man, dog, turned] = await Promise.all([load('dock-worker'), load('harbor-dog'), load('harbor-cannon')]);
  const cannon = inOnePiece(turned.scene);
  for (const model of [man.scene, dog.scene, cannon]) model.traverse((o) => { if (o instanceof Mesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  // the town's street lamps light node materials only: one twin for each material that came with the models
  const twins = new Map<Material, Material>();
  for (const model of [man.scene, dog.scene, cannon]) model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const was = o.material as Material;
    if (!twins.has(was)) twins.set(was, toNodeMaterial(was));
    o.material = twins.get(was)!;
  });
  // the town's fill light does most of the sky's work: with the whole sky on top, black iron and dark hair turn pale by day
  for (const model of [man.scene, dog.scene, cannon]) worldSkylight(model as unknown as Parameters<typeof worldSkylight>[0], scene.environment, CURBSIDE_SKYLIGHT);
  const worker = new Mover(man.scene, man.animations, { ...ROUND[0]! }, Math.PI / 2), pet = new Mover(dog.scene, dog.animations, { x: -240, z: -82 }, 0);
  cannon.position.set(CANNON.x, height(CANNON.x, CANNON.z), CANNON.z);
  cannon.rotation.y = CANNON.yaw;
  const all = new Group();
  all.name = 'visitors';
  const figure = me === 'worker' ? new Figure(man.scene, man.animations) : undefined;
  all.add(pet.group, cannon);
  // nobody meets himself: the dog keeps to the player then
  if (!figure) all.add(worker.group);
  scene.add(all);
  const stands = new Box3().setFromObject(cannon);
  let goal = 1, pause = 0, dogMoves = false, running = false, rest = 0;
  return {
    worker, pet, figure,
    /** Where the cannon stands in the way. */
    cannon: { x: (stands.min.x + stands.max.x) / 2, z: (stands.min.z + stands.max.z) / 2, wide: stands.max.x - stands.min.x, deep: stands.max.z - stands.min.z, tall: stands.max.y - stands.min.y },
    /** `you`: where the player is. `onFoot`: on dry land, so that one can be walked up to. `health` (0 to 1) and `aiming` show in the player's face. */
    update(dt: number, you: Spot, onFoot: boolean, health: number, aiming: boolean) {
      figure?.update(dt, health, aiming);
      all.visible = far(you, ROUND[0]!) < 160;
      if (!all.visible) return;
      // the worker walks his round, and stops for a word with whoever comes up to him
      const near = onFoot && far(you, worker.at) < 3.2;
      if (near) {
        worker.face(you, 3, dt);
        worker.play('Idle_Talking_Loop');
        pause = 1.2;
      } else if (pause > 0) {
        pause -= dt;
        worker.play('Idle_Loop');
      } else {
        const to = ROUND[goal]!, off = worker.face(to, 2.2, dt), pace = PACE.man * (off > 0.8 ? 0.45 : 1);
        worker.forward(pace, dt);
        worker.play('Walk_Loop', pace / PACE.man);
        if (far(worker.at, to) < 0.5) { goal = (goal + 1) % ROUND.length; if (goal % 2) pause = 2.5; }
      }
      // the dog keeps to the player when there is one about, otherwise to the worker
      const friend = figure || (onFoot && far(you, pet.at) < 14) ? you : worker.at, gap = far(friend, pet.at);
      dogMoves = gap > (dogMoves ? 1.9 : 3);
      if (dogMoves) {
        running = runs(gap, running);
        const speed = running ? PACE.run : Math.min(1.5, 0.75 + gap * 0.18);
        if (pet.face(friend, running ? 4 : 3, dt) < 1.4) pet.forward(speed, dt);
        pet.play(running ? 'Gallop' : 'Walk', speed / (running ? PACE.run : PACE.dog));
        rest = 0;
      } else {
        running = false;
        rest += dt;
        if (rest < 0.6) pet.face(friend, 2.5, dt);
        pet.play(rest > 9 && rest % 14 > 9 ? 'Idle_2' : 'Idle');
      }
      worker.look(near ? 'Face_Talk' : 'Face_Idle');
      worker.update(dt, height);
      pet.update(dt, height);
    },
  };
}
