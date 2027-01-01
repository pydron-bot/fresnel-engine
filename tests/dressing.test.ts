import { describe, expect, it } from 'vitest';
import { Bone, BoxGeometry, Group, MathUtils, Object3D, Quaternion, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Float32BufferAttribute, Vector3 } from 'three';
import { Wardrobe } from '../src/kits/characters/dress';

/** A head `wide` m across on a neck, and a right hand with two fingers that can bend. */
function person(wide: number, fingers = true) {
  const model = new Group(), bones: Record<string, Bone> = {}, add = (name: string, at: number[], on?: string) => { const b = (bones[name] = new Bone()); b.name = name; b.position.fromArray(at); (on ? bones[on] : model).add(b); };
  add('hips', [0, 1, 0]); add('head', [0, 0.6, 0], 'hips'); add('face_jaw', [0, 0, 0], 'head'); add('handR', [-0.3, -0.2, 0], 'hips');
  const grip = new Object3D(); grip.name = 'gripR'; grip.rotation.x = Math.PI / 2; bones.handR.add(grip);
  if (fingers) { add('indexR', [0, -0.1, 0], 'handR'); add('indextipR', [0, -0.04, 0], 'indexR'); model.userData.hands = { L: {}, R: { index: { axis: [0, 0, 1], bent: [25, 50] } } }; }
  const shape = new BoxGeometry(wide, 0.25, 0.22, 2, 20, 2).translate(0, 1.7, 0), n = shape.attributes.position.count, list = Object.values(bones);
  // the lower half belongs to the jaw, and still counts as head
  shape.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: n }, (_, i) => [shape.attributes.position.getY(i) < 1.7 ? 2 : 1, 0, 0, 0]).flat(), 4));
  shape.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
  model.updateMatrixWorld(true);
  const skin = new SkinnedMesh(shape);
  model.add(skin); skin.bind(new Skeleton(list));
  return { model, bones };
}

describe('dressing people', () => {
  it('fits one hat to a narrow and a broad head, whatever pose they are in', () => {
    for (const wide of [0.16, 0.24]) {
      const { model, bones } = person(wide);
      bones.head.rotation.y = 1; model.position.x = 7; model.updateMatrixWorld(true);
      const hat = new Wardrobe(model).wear(new Object3D(), { place: 'crown', band: 0.2 });
      expect(hat.scale.x).toBeCloseTo(wide / 0.2, 2);
      expect(hat.parent).toBe(bones.head);
      expect(hat.position.y).toBeCloseTo(0.1 + 0.125 - 0.075, 3);
    }
  });

  it('closes the hand as far as the thing is thick, and opens it when it is taken away', () => {
    const { model, bones } = person(0.2), w = new Wardrobe(model), bend = () => MathUtils.radToDeg(2 * Math.asin(bones.indexR.quaternion.z)), thin = new Object3D(), thick = new Object3D();
    const held = (thing: Object3D, across: number) => { w.hold(thing, 'R', { thick: across }); w.update(5); return bend(); };
    const a = held(thin, 0.02), b = held(thick, 0.08);
    expect(a).toBeGreaterThan(b + 20);
    expect(thin.parent).toBeNull(); // one thing to a hand
    expect(w.held('R')).toBe(thick);
    w.takeOff(thick); w.update(5);
    expect(bend()).toBeCloseTo(0);
    expect(w.held('R')).toBeUndefined();
  });

  it('keeps a lantern upright however the arm turns, and leaves it in the world when put down', () => {
    const { model, bones } = person(0.2), world = new Scene(), w = new Wardrobe(model), lantern = new Object3D();
    world.add(model); model.rotation.y = 0.7;
    w.hold(lantern, 'R', { hangs: true });
    bones.handR.rotation.set(-1.1, 0.4, 0.3);
    w.update(1 / 60); world.updateMatrixWorld(true);
    expect(new Vector3(0, 1, 0).applyQuaternion(lantern.getWorldQuaternion(new Quaternion())).y).toBeCloseTo(1, 5);
    expect(new Vector3(0, 0, 1).applyQuaternion(lantern.getWorldQuaternion(new Quaternion())).x).toBeCloseTo(Math.sin(0.7), 5);
    const at = lantern.getWorldPosition(new Vector3());
    expect(w.takeOff(lantern, world)).toBe(true);
    expect(lantern.parent).toBe(world);
    expect(lantern.position.distanceTo(at)).toBeLessThan(1e-6);
  });

  it('works for people without fingers, and says what is missing', () => {
    const { model } = person(0.2, false), w = new Wardrobe(model);
    expect(w.hasFingers).toBe(false);
    w.hold(new Object3D()); w.update(0.1);
    expect(() => w.hold(new Object3D(), 'L')).toThrow('left hand');
    expect(() => w.wear(new Object3D(), { place: 'back' })).toThrow("no bone 'chest'");
  });
});
