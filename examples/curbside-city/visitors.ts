/**
 * Visitors on trial (`?visit=1`, Port Sterling, the web page only): models carved and turned by Bloodlathe from our own drawings,
 * walking about beside the quay so that they can be judged in the game's light. Nothing here is loaded without the switch.
 */
import { AnimationMixer, Group, LoopRepeat, MathUtils, Mesh, type AnimationAction, type AnimationClip, type BufferGeometry, type Object3D, type Scene } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { curbsideAssetUrl } from './curbsideRelease';

type Spot = { x: number; z: number };
type Height = (x: number, z: number) => number;

/** A model with its moves, and one of them playing. */
class Mover {
  readonly group = new Group();
  private readonly mixer: AnimationMixer;
  private readonly moves = new Map<string, AnimationAction>();
  private now = '';
  private mien = '';
  constructor(scene: Object3D, clips: AnimationClip[], readonly at: Spot, public yaw: number) {
    this.group.add(scene);
    this.mixer = new AnimationMixer(scene);
    for (const clip of clips) this.moves.set(clip.name, this.mixer.clipAction(clip).setLoop(LoopRepeat, Infinity));
  }
  play(name: string, rate = 1) {
    const next = this.moves.get(name);
    if (!next) return;
    next.timeScale = rate;
    if (name === this.now) return;
    const last = this.moves.get(this.now);
    next.reset().setEffectiveWeight(1).play();
    if (last) last.crossFadeTo(next, 0.35, false);
    this.now = name;
  }
  /** The face moves for itself, over whatever the body does. */
  look(name: string) {
    const next = this.moves.get(name);
    if (!next || name === this.mien) return;
    const last = this.moves.get(this.mien);
    next.reset().setEffectiveWeight(1).play();
    if (last) last.crossFadeTo(next, 0.25, false);
    this.mien = name;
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

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Ground speed of each walk in metres a second, measured at the foot that stands. */
const PACE = { man: 1.03, dog: 0.78, run: 3 };
/** The worker's round beside the quay, and where the cannon looks out to sea. */
const ROUND: Spot[] = [{ x: -243, z: -79.5 }, { x: -226, z: -79.5 }, { x: -226, z: -70 }, { x: -243, z: -70 }];
const CANNON = { x: -235, z: -62, yaw: 0 };

export async function inviteVisitors(scene: Scene, height: Height) {
  const loader = new GLTFLoader(), load = (name: string) => loader.loadAsync(curbsideAssetUrl(`visitors/${name}.glb`));
  const [man, dog, turned] = await Promise.all([load('dock-worker'), load('harbor-dog'), load('harbor-cannon')]);
  const cannon = inOnePiece(turned.scene);
  for (const model of [man.scene, dog.scene, cannon]) model.traverse((o) => { if (o instanceof Mesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  const worker = new Mover(man.scene, man.animations, { ...ROUND[0]! }, Math.PI / 2), pet = new Mover(dog.scene, dog.animations, { x: -240, z: -82 }, 0);
  cannon.position.set(CANNON.x, height(CANNON.x, CANNON.z), CANNON.z);
  cannon.rotation.y = CANNON.yaw;
  const all = new Group();
  all.name = 'visitors';
  all.add(worker.group, pet.group, cannon);
  scene.add(all);
  let goal = 1, pause = 0, dogMoves = false, rest = 0;
  return {
    worker, pet,
    /** `you`: where the player is, on foot or in a car. */
    update(dt: number, you: Spot, onFoot: boolean) {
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
      const friend = onFoot && far(you, pet.at) < 14 ? you : worker.at, gap = far(friend, pet.at);
      dogMoves = gap > (dogMoves ? 1.9 : 3);
      if (dogMoves) {
        const run = gap > 5.5, speed = run ? PACE.run : Math.min(1.5, 0.75 + gap * 0.18);
        if (pet.face(friend, run ? 4 : 3, dt) < 1.4) pet.forward(speed, dt);
        pet.play(run ? 'Gallop' : 'Walk', speed / (run ? PACE.run : PACE.dog));
        rest = 0;
      } else {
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
