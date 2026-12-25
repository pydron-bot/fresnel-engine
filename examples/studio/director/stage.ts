import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  buildHumanoid,
  buildHumanoidRig,
  mergeRigidParts,
  type HumanoidAsset,
} from '../../../src/assets/humanoid';
import { CURBSIDE_PEOPLE } from '../../curbside-city/peopleSpec';
import {
  sampleDirectorCamera,
  sampleDirectorActor,
  type DirectorActor,
  type DirectorSequence,
} from '../../../src/experimental/directorSequence';

type Pose = ReturnType<typeof sampleDirectorActor>;
interface Performer {
  root: T.Group;
  animate: (pose: Pose) => void;
}

/** Every gesture is sampled at the playhead, so reverse scrubbing matches forward play. */
function person(asset: HumanoidAsset, actor: DirectorActor): Performer {
  const root = new T.Group();
  const rig = buildHumanoidRig(asset.dims);
  root.add(rig.root);
  const materials = new Map<string, T.MeshStandardMaterial>();
  const style = costume(actor);
  for (const part of asset.parts) {
    if (part.lod || part.variant !== undefined) continue;
    if (!materials.has(part.slot)) {
      const [r, g, b] = style.palette[part.slot] ?? [245, 210, 130];
      const color = part.slot === 'shirt' ? actor.color : (r << 16) | (g << 8) | b;
      materials.set(part.slot, new T.MeshStandardMaterial({ name: part.slot, color, roughness: 0.79 }));
    }
    const mesh = new T.Mesh(part.geometry, materials.get(part.slot)!);
    mesh.castShadow = true;
    rig.bones[part.bone].add(mesh);
  }
  mergeRigidParts(root);
  const mixer = new T.AnimationMixer(rig.root);
  const clips = new Map(asset.clips.map((clip) => [clip.name, mixer.clipAction(clip)]));
  let playing: T.AnimationAction | undefined;
  let previous: T.AnimationAction | undefined;
  return {
    root,
    animate(pose) {
      const next = clips.get(pose.action)!;
      const from = pose.outgoing && clips.get(pose.outgoing.action);
      if (playing !== next || from !== previous) {
        mixer.stopAllAction();
        previous = from?.play();
        playing = next.play();
      }
      if (from && pose.outgoing) {
        from.time = pose.outgoing.phase % from.getClip().duration;
        from.setEffectiveWeight(pose.outgoing.weight);
      }
      next.time = pose.phase % next.getClip().duration;
      next.setEffectiveWeight(1 - (pose.outgoing?.weight ?? 0));
      mixer.update(0);
    },
  };
}

function costume(a: DirectorActor) {
  return CURBSIDE_PEOPLE[
    { Courier: 'ped_slim', Agent: 'player_f', Officer: 'cop', Mechanic: 'vex' }[a.costume ?? 'Courier']
  ];
}

/** Paint and trim share a single draw. Wheels are separate meshes, sharing geometry and material. */
function coupe(color: string): Performer {
  const root = new T.Group();
  const pieces: T.BufferGeometry[] = [];
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.22 });
  function add(geo: T.BufferGeometry, tint: string, x: number, y: number, z: number) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    const c = new T.Color(tint);
    const colors = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', colors);
    pieces.push(g.translate(x, y, z));
  }
  function box(tint: string, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.015) {
    add(new RoundedBoxGeometry(w, h, d, 1, r), tint, x, y, z);
  }
  function combine() {
    const geometry = mergeGeometries(pieces);
    pieces.splice(0).forEach((g) => g.dispose());
    const mesh = new T.Mesh(geometry, paint);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  }
  const trim = '#182033',
    glass = '#294260',
    chrome = '#bdcddb';
  box(trim, 0, 0.35, 0, 1.81, 0.27, 4.14, 0.1);
  box(color, 0, 0.67, 0, 1.87, 0.63, 4.24, 0.14);
  const cabin = new RoundedBoxGeometry(1.72, 0.68, 2.77, 1, 0.15);
  const p = cabin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const h = (p.getY(i) + 0.34) / 0.68;
    p.setX(i, p.getX(i) * (1 - h * 0.19));
    p.setZ(i, p.getZ(i) * (1 - h * 0.44));
  }
  cabin.computeVertexNormals();
  add(cabin, glass, 0, 1.13, -0.25);
  box(color, 0, 1.46, -0.25, 1.34, 0.09, 1.5, 0.04);
  box(trim, 0, 0.57, 2.115, 0.9, 0.26, 0.035);
  box(trim, 0, 0.74, -2.115, 1.64, 0.18, 0.03);
  box(chrome, 0, 0.55, -2.125, 0.4, 0.14, 0.025);
  for (const s of [-1, 1]) {
    box('#fff6c5', s * 0.64, 0.77, 2.11, 0.43, 0.12, 0.045);
    box('#e33146', s * 0.59, 0.74, -2.13, 0.42, 0.11, 0.03);
    box(trim, s * 0.94, 1.02, 0.51, 0.25, 0.13, 0.19, 0.04);
    box(chrome, s * 0.935, 0.82, -0.38, 0.025, 0.05, 0.24);
    add(new T.BoxGeometry(0.055, 0.52, 0.11).rotateZ(0.24 * s), trim, 0.763 * s, 1.21, -0.52);
  }
  combine();
  const cylinder = (radius: number, width: number) =>
    new T.CylinderGeometry(radius, radius, width, 20).rotateZ(Math.PI / 2);
  add(cylinder(0.35, 0.23), '#161823', 0, 0, 0);
  add(cylinder(0.236, 0.241), '#56657a', 0, 0, 0);
  for (let i = 0; i < 3; i++) add(new T.BoxGeometry(0.25, 0.44, 0.05).rotateX((i * Math.PI) / 3), chrome, 0, 0, 0);
  add(cylinder(0.073, 0.26), trim, 0, 0, 0);
  const wheel = combine();
  const wheels = [wheel, wheel.clone(), wheel.clone(), wheel.clone()];
  wheels.forEach((m, i) => {
    m.position.set(i % 2 ? 0.856 : -0.856, 0.35, i < 2 ? 1.33 : -1.33);
    root.add(m);
  });
  return {
    root,
    animate({ travel }) {
      for (const tire of wheels) tire.rotation.x = travel / 0.35;
    },
  };
}

function release(root: T.Group) {
  root.removeFromParent();
  const resources = new Set<{ dispose(): void }>();
  root.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      (obj as unknown as T.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
      resources.add(obj.geometry);
      resources.add(obj.material);
      if (obj instanceof T.SkinnedMesh) resources.add(obj.skeleton);
    }
  });
  resources.forEach((resource) => resource.dispose());
}

/** Owns only the cast. The host owns the scene, lights, camera and its gameplay pose. */
export class DirectorStage {
  private cast: { id: string; performer: Performer }[] = [];
  private assets = new Map<DirectorActor['costume'], HumanoidAsset>();
  constructor(
    private scene: T.Scene,
    private camera: T.PerspectiveCamera,
  ) {}
  private create(actor: DirectorActor) {
    if (actor.kind === 'vehicle') return coupe(actor.color);
    const key = actor.costume ?? 'Courier';
    if (!this.assets.has(key)) this.assets.set(key, buildHumanoid(key, { ...costume(actor), variants: false }));
    return person(this.assets.get(key)!, actor);
  }
  show(
    sequence: DirectorSequence,
    seconds: number,
    ground: (x: number, z: number) => number,
    directCamera = true,
  ) {
    if (directCamera) {
      const k = sampleDirectorCamera(sequence, seconds);
      const camera = this.camera;
      camera.up.set(0, 1, 0);
      camera.position.set(k.x, ground(k.x, k.z) + k.y, k.z);
      camera.lookAt(k.targetX, ground(k.targetX, k.targetZ) + k.targetY, k.targetZ);
      camera.fov = k.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    while (this.cast.length > sequence.actors.length) release(this.cast.pop()!.performer.root);
    sequence.actors.forEach((a, i) => {
      const id = a.kind + a.color + (a.costume ?? '');
      if (this.cast[i]?.id !== id) {
        if (this.cast[i]) release(this.cast[i].performer.root);
        const performer = this.create(a);
        this.cast[i] = { id, performer };
        this.scene.add(performer.root);
      }
      const actor = this.cast[i].performer;
      const pose = sampleDirectorActor(a, seconds);
      actor.root.name = a.name;
      actor.root.position.set(pose.x, ground(pose.x, pose.z), pose.z);
      actor.root.rotation.y = T.MathUtils.degToRad(pose.yaw);
      actor.animate(pose);
    });
  }
  dispose() {
    this.cast.splice(0).forEach((a) => release(a.performer.root));
    this.assets.forEach((asset) => asset.parts.forEach((p) => p.geometry.dispose()));
    this.assets.clear();
  }
}
