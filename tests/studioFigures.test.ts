import { expect, it, vi } from 'vitest';
import {
  AnimationClip, Bone, BufferAttribute, Box3, BoxGeometry, Group, Mesh, Skeleton, SkinnedMesh, VectorKeyframeTrack,
} from 'three';
import { guardAt, saved } from '../examples/studio/shell/document';
import { checkFigure, suggestFigure } from '../examples/studio/guards/figure';
import { dressModel } from '../examples/studio/guards/model';

const model = 'ref:model:a-0123456789abcdef';
const clips = [
  new AnimationClip('Idle_Talking_Loop', 3, []),
  new AnimationClip('Idle_Loop', 2, []),
  new AnimationClip('Walk_Loop', 1, [
    new VectorKeyframeTrack('foot_l.position', [0, .5, .75, 1], [0, 0, .25, 0, 0, -.25, 0, .2, 0, 0, 0, .25]),
    new VectorKeyframeTrack('foot_r.position', [0, .25, .5, 1], [0, 0, -.25, 0, .2, 0, 0, 0, .25, 0, 0, -.25]),
    new VectorKeyframeTrack('root.position', [0, 1], [0, 0, 0, 0, 0, 2]),
  ]),
];
const figure = { ...suggestFigure(model, clips), height: 2 };

it('chooses the ordinary stand over the talking one and allows a manual pair', () => {
  expect(figure).toMatchObject({ stand: 1, walk: 2 });
  const unknown = ['Take B', 'Take A'].map(name => ({ name, duration: 1 }));
  const f = suggestFigure(model, unknown);
  expect(f.stand).not.toBe(f.walk);
  checkFigure({ ...f, walk: f.stand, stand: f.walk }, unknown);
  expect(() => suggestFigure(model, clips.slice(1, 2))).toThrow(/two animations/);
  expect(() => checkFigure(figure, unknown)).toThrow(/clips/);
});

it('keeps the old outfit for undo and checks the link, height, stride and motions', () => {
  const items = guardAt([0, -.5, 0]);
  const guard = items[0];
  guard.watchStyle = 'harbour';
  guard.figure = figure;
  const doc = { version: 1 as const, nodes: items };
  expect(saved(doc).nodes[0].guard?.uniform).toBeUndefined();
  for (const invalid of [{ height: 0 }, { height: 2.11 }, { stride: NaN }, { model: 'file' }, { walk: 1 }]) {
    guard.figure = { ...figure, ...invalid };
    expect(() => saved(doc)).toThrow();
  }
  delete guard.figure;
  expect(saved(doc).nodes[0].guard?.uniform).toBe('harbour');
});

function makeRig() {
  const group = new Group(), root = new Group();
  root.name = 'root';
  group.add(root);
  const body = new Mesh(new BoxGeometry(1, 2, 1));
  body.position.y = 1;
  root.add(body);
  for (const name of ['foot_l', 'foot_r']) {
    const foot = new Bone();
    foot.name = name;
    root.add(foot);
  }
  return group;
}

it('advances by actual distance, removes root drift and leaves the catalog clip alone', () => {
  const items = guardAt([0, 0, 0]);
  const g = items[0];
  const group = new Group(), part = new Group();
  const object = (id: string) => id === g.id ? group : part;
  const models = { clips: () => clips, instance: makeRig };
  expect(dressModel(g, items, object, models)).toBeUndefined();
  g.figure = figure;
  const run = dressModel(g, items, object, models)!;
  expect(run.stride).toBeCloseTo(1);
  expect(part.visible).toBe(false);
  expect(new Box3().setFromObject(group).max.y).toBeCloseTo(2);
  const foot = group.getObjectByName('foot_l')!;
  for (const speed of [.5, 1.5, 1, 2]) {
    const before = foot.position.z;
    run.step(speed, 0, .05);
    if (speed >= 2) expect(before - foot.position.z).toBeCloseTo(.1);
  }
  expect(group.getObjectByName('root')!.position.z).toBe(0);
  expect(clips[2].tracks[2].values[5]).toBe(2);
  run.step(0, 0, .25);
  expect(foot.position.z).toBe(0);
  run.dispose();
  expect(group.children).toHaveLength(0);
  expect(part.visible).toBe(true);
});

it('shares one palette across identically bound pieces but never across guards', () => {
  const items = guardAt([0, 0, 0]), g = items[0];
  g.figure = figure;
  const skins: SkinnedMesh[] = [];
  function instance() {
    const rig = makeRig(), bone = new Bone();
    rig.add(bone);
    for (let i = 0; i < 2; i++) {
      const geometry = new BoxGeometry(.25, .25, .25);
      const length = geometry.attributes.position.count * 4;
      geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(length), 4));
      geometry.setAttribute('skinWeight', new BufferAttribute(Float32Array.from({ length }, (_, k) => k % 4 === 0 ? 1 : 0), 4));
      const skin = new SkinnedMesh(geometry);
      skin.bind(new Skeleton([bone]));
      skins.push(skin);
      rig.add(skin);
    }
    return rig;
  }
  const actor = () => dressModel(g, items, () => new Group(), { clips: () => clips, instance })!;
  const first = actor(), second = actor();
  expect(skins[0].skeleton).toBe(skins[1].skeleton);
  expect(skins[0].skeleton).not.toBe(skins[2].skeleton);
  const release = vi.spyOn(skins[0].skeleton, 'dispose');
  second.dispose();
  expect(release).not.toHaveBeenCalled();
  first.dispose();
  expect(release).toHaveBeenCalledOnce();
});
