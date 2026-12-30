/** Who the page shows: one person with bones of their own, and a crowd drawn in a few calls. */
import * as THREE from 'three/webgpu';
import { float, fract, min, mix, mx_noise_float, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { buildHumanoid, buildHumanoidRig, CharacterBodies, dropHeadParts, FACE_MOODS, FaceMotion, HAIR_STYLES, HUMANOID_BODY, LivelyFace, mergeRigidParts, someFace, type CharacterModel, type HumanoidSlot, type LivelyFaces } from 'fresnel-engine/characters';
import { AnimCharacter, Animator, speechLike } from 'fresnel-engine/experimental';
import { GRAPH, makeLibrary } from '../animation/visit';

const CLOTHES: Record<HumanoidSlot, number> = { skin: 0xc08a66, hair: 0x2b1c14, shirt: 0x39667d, pants: 0x32384a, shoes: 0x1d1b1a, badge: 0xe9e2d2, accent: 0xb5553a, lens: 0x111111 };

export class Somebody {
  readonly holder = new THREE.Group();
  readonly motion = new FaceMotion(7);
  readonly face: LivelyFace;
  readonly character: AnimCharacter;
  private readonly bones: THREE.Object3D[];
  private readonly head: THREE.Object3D;
  private readonly headRest: THREE.Matrix4;

  constructor(faces: LivelyFaces) {
    const asset = buildHumanoid('Somebody', { palette: {}, jacket: true, hair: 'default' }), rig = buildHumanoidRig(asset.dims);
    this.holder.add(rig.root);
    const material = new THREE.MeshLambertNodeMaterial({ vertexColors: true }), tint = new THREE.Color();
    for (const part of asset.parts) {
      // Lod 0 is the near body; a tagged part is one of several to choose from, except its own hair.
      if (part.lod !== 0 || (part.variant !== undefined && !part.name.endsWith('_hair'))) continue;
      const g = part.geometry.clone(), n = g.getAttribute('position').count, shade = g.getAttribute('color'), rgb = new Float32Array(n * 3);
      tint.setHex(CLOTHES[part.slot]);
      for (let i = 0; i < n; i++) {
        const k = shade ? shade.getX(i) : 1;
        rgb.set([tint.r * k, tint.g * k, tint.b * k], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      const mesh = new THREE.Mesh(g, material);
      mesh.name = part.name;
      rig.bones[part.bone].add(mesh);
    }
    dropHeadParts(this.holder, true);
    for (const m of mergeRigidParts(this.holder)) m.castShadow = m.receiveShadow = true;
    const library = makeLibrary(asset.dims, asset.ground);
    this.character = new AnimCharacter(new Animator(library, GRAPH), { body: HUMANOID_BODY });
    this.bones = library.skeleton.names.map((n) => rig.bones[n as 'root']);
    this.head = rig.bones.head;
    this.holder.updateMatrixWorld(true);
    this.headRest = this.head.matrixWorld.clone().invert();
    this.face = faces.add(new LivelyFace({ skin: CLOTHES.skin, hair: CLOTHES.hair, eyes: 0x5b3a20, hairStyle: 'parted' }, asset.dims));
    this.character.update(1 / 60);
    this.place();
  }

  /** Between the eyes. */
  eyes(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0.015, 0.095).applyMatrix4(this.face.matrix);
  }

  private place(): void {
    this.character.write(this.holder, this.bones);
    this.holder.updateMatrixWorld(true);
    this.face.place(this.head.matrixWorld, this.headRest);
  }

  update(dt: number, lively: boolean): void {
    // The eyes have it first; the head comes after them.
    this.character.look(this.motion.forHead);
    this.character.update(dt);
    this.place();
    if (lively) this.motion.update(dt, this.face, this.face.matrix);
    else {
      this.face.shapes.fill(0, 0, 12);
      this.face.lookX = this.face.lookY = this.face.cross = 0;
    }
  }
}

const KINDS = ['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat'] as const;
const SKINS = [0xe0ac84, 0xc68e66, 0x9a6644, 0x6e452c, 0xeec09c, 0xb07a55], HAIRS = [0x281c16, 0x5a3a20, 0x8c6a3c, 0x17130f, 0x77706a], SHIRTS = [0x3d6f8c, 0xa8483a, 0x6a7f4a, 0xd0b45a, 0x54506e, 0xb9b2a4, 0x2f3b4c];
const EYES = [0x5a3a22, 0x3c5a72, 0x4c6040, 0x3a2516];
const CUTS = HAIR_STYLES.slice(1);
export const CROWD = 40;

export class Crowd {
  readonly bodies: CharacterBodies;
  readonly people: { model: CharacterModel; talks: number }[] = [];

  constructor(scene: THREE.Scene, assets: string) {
    let state = 11;
    const chance = (): number => ((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)];
    this.bodies = new CharacterBodies(scene, assets, { bodies: KINDS, lod: { distance: 14, split: true, near: 10 }, faces: { count: 4, distance: 12 }, rng: chance, castShadows: true });
    for (let i = 0; i < CROWD; i++) {
      const row = Math.floor(i / 6), model = this.bodies.create(KINDS[(i * 3 + row) % KINDS.length], { skin: pick(SKINS), hair: pick(HAIRS), shirt: pick(SHIRTS), look: { hair: Math.floor(chance() * 5), hat: chance() < 0.15 ? 1 + Math.floor(chance() * 6) : 0, back: 0, pattern: Math.floor(chance() * 4) } });
      model.root.position.set(((i % 6) - 2.5) * 1.15 + (row % 2) * 0.55 + (chance() - 0.5) * 0.5, 0, -1.6 - row * 1.5 - chance() * 0.7);
      model.root.rotation.y = (chance() - 0.5) * 0.7;
const woman = model.bodyKind === 'player_f' || model.bodyKind === 'ped_coat', cut = woman ? pick(['long', 'tied', 'curly', 'locs', 'shaved', 'parted'] as const) : pick(CUTS), own = someFace(i + 5);
      model.faceLook = { ...own, eyes: pick(EYES), hairStyle: cut, soft: woman ? 1 : own.soft, jaw: woman ? 0 : own.jaw, stubble: woman ? 0 : chance() ** 3 };
      model.face.mood = FACE_MOODS[i % FACE_MOODS.length];
      scene.add(model.root);
      this.people.push({ model, talks: i % 3 === 0 ? i + 1 : 0 });
    }
  }

  async loaded(): Promise<void> {
    while (!this.bodies.batchList.every((b) => b.loaded)) await new Promise((done) => setTimeout(done, 20));
  }

  /** How many have a face that moves now, with the one in front. */
  lively(): number {
    return this.people.filter((p) => p.model.lively).length + 1;
  }

  update(dt: number, time: number, eye: THREE.Vector3, one: Somebody, lively: boolean): void {
    for (const { model, talks } of this.people) {
      model.face.look(eye);
      model.face.loudness = talks ? speechLike(time, talks) : 0;
      model.update(dt, 0);
    }
    one.face.visible = true;
    this.bodies.faceCount = lively ? 4 : 0;
    this.bodies.flushAll(undefined, undefined, eye, undefined, dt);
  }
}

/** Paving. */
export function square(): THREE.Mesh {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93 }), p = positionWorld.xz, tile = fract(p.div(0.6)), seam = min(min(tile.x, float(1).sub(tile.x)), min(tile.y, float(1).sub(tile.y)));
  const grain = mx_noise_float(positionWorld.mul(2.1)).mul(0.06).add(mx_noise_float(positionWorld.mul(19)).mul(0.04)).add(1);
  m.colorNode = mix(vec3(0.42, 0.39, 0.35).mul(mix(0.7, 1, smoothstep(0.004, 0.018, seam))).mul(grain), vec3(0.62, 0.6, 0.55), smoothstep(14, 42, p.length()));
  const g = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), m);
  g.receiveShadow = true;
  return g;
}
