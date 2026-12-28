/** Models of somebody's own in a town: what Studio refuses, what the game leaves out, and what Check says about them. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Scene } from 'three/webgpu';
import { checkTown } from '../examples/studio/curbsideChecks';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { addActivity, jobStep } from '../examples/studio/curbsideTasks';
import { tooShort } from '../examples/studio/jobFields';
import { pictureSize } from '../examples/studio/modelPictures';
import { checkModels, modelCost, modelSize, placeModel, townModel, type ModelTown } from '../examples/studio/townModels';
import { scenery } from '../examples/studio/townScenery';
import type { MapContent } from '../examples/curbside-city/workshop/mapContent';

type Doc = Record<string, unknown>;
/** One flat triangle, `size` m wide, with whatever else `extra` says. */
function glb(extra: Doc = {}, picture = new Uint8Array(), size = 4) {
  const points = new Uint8Array(new Float32Array([0, 0, 0, size, 0, 0, 0, size, size]).buffer);
  const bin = new Uint8Array(Math.ceil((36 + picture.length) / 4) * 4);
  bin.set(points);
  bin.set(picture, 36);
  const doc: Doc = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      ...(picture.length ? [{ buffer: 0, byteOffset: 36, byteLength: picture.length }] : []),
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [size, size, size] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
    ...extra,
  };
  let text = JSON.stringify(doc);
  while (text.length % 4) text += ' ';
  const out = new Uint8Array(28 + text.length + bin.length);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((n, i) => v.setUint32(4 * i, n, true));
  out.set(new TextEncoder().encode(text), 20);
  v.setUint32(20 + text.length, bin.length, true);
  v.setUint32(24 + text.length, 0x004e4942, true);
  out.set(bin, 28 + text.length);
  return out.buffer;
}
/** The first bytes of a PNG: all that is read of it. */
function png(w: number, h: number) {
  const b = new Uint8Array(40),
    v = new DataView(b.buffer);
  v.setUint32(0, 0x89504e47);
  b.set(new TextEncoder().encode('IHDR'), 12);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b;
}
const pictured = (w: number, h: number) => glb({ images: [{ bufferView: 1, mimeType: 'image/png' }] }, png(w, h));
const town = (): ModelTown => newCurbsideTown('Quay', () => false);

it.each([
  ['KHR_draco_mesh_compression', 'Draco'],
  ['EXT_meshopt_compression', 'Meshopt'],
  ['KHR_texture_basisu', 'KTX2'],
  ['EXT_mesh_gpu_instancing', 'GPU instances'],
])('says no to %s, which the game cannot read', (name, word) => {
  expect(() => townModel('Crate', glb({ extensionsUsed: [name], extensionsRequired: [name] }))).toThrow(word);
});

it('reads the size of a picture from its first bytes, and says no to a large one', () => {
  expect(modelSize(townModel('Crate', pictured(1024, 512))).pictures).toBeCloseTo((1024 * 512 * 16) / 3);
  expect(() => townModel('Crate', pictured(8192, 16))).toThrow('8192 × 16');
  expect(() => townModel('Crate', glb({ images: [{ bufferView: 1 }] }, new Uint8Array(64)))).toThrow(/PNG/);
  const jpeg = readFileSync('examples/docs/pictures/make-town-plan.jpg');
  const [w, h] = pictureSize(jpeg)!;
  expect(w).toBeGreaterThan(300);
  expect(h).toBeGreaterThan(100);
  expect(w / h).toBeLessThan(5);
});

it('says no to a list that claims more points than the file could hold', () => {
  const accessors = [
    { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [4, 4, 4] },
    { componentType: 5126, count: 2e9, type: 'VEC3' },
  ];
  expect(() => townModel('Crate', glb({ accessors }))).toThrow(/million/);
});

it('takes the credit along that stands in the file, and Check asks for one that is missing', () => {
  const m = town();
  const known = townModel('Boat', glb({ asset: { version: '2.0', copyright: 'Ann, CC BY 4.0' } }));
  expect(known.credit).toBe('Ann, CC BY 4.0');
  placeModel(m, known, 20, 30);
  expect(checkTown(m)).toEqual([]);
  placeModel(m, townModel('Crate', glb({}, undefined, 3)), -20, 30);
  expect(checkTown(m).map((w) => w.text)).toEqual(['Crate · say who made it, and under which license']);
  m.modelSources![1].credit = 'My own work';
  expect(checkTown(m)).toEqual([]);
  m.modelSources![1].credit = 'x'.repeat(161);
  expect(() => checkModels(m)).toThrow(/160/);
});

it('shows the good models of a town with a bad one in it, without the lamps inside them', async () => {
  const m = town();
  const lamp = townModel(
    'Lamp',
    glb({
      extensionsUsed: ['KHR_lights_punctual'],
      extensions: { KHR_lights_punctual: { lights: [{ type: 'point' }] } },
      cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }],
      nodes: [{ mesh: 0, extensions: { KHR_lights_punctual: { light: 0 } } }, { camera: 0 }],
      scenes: [{ nodes: [0, 1] }],
    }),
  );
  placeModel(m, lamp, 20, 30);
  placeModel(m, { id: 'glb-' + '0'.repeat(64), name: 'Broken', data: lamp.data }, 40, 30);
  expect(() => checkModels(m)).toThrow(/Damaged/);
  const lost: string[] = [],
    solid: string[] = [],
    scene = new Scene();
  const attach = await scenery(m, (name) => lost.push(name));
  attach({ scene, collision: { addOrientedBox: (id: string) => void solid.push(id) } } as never);
  expect(lost).toEqual(['Broken']);
  expect(solid).toEqual(['town-model-0']);
  let lights = 0,
    meshes = 0;
  scene.traverse((o) => {
    if ('isLight' in o || 'isCamera' in o) lights++;
    if ('isMesh' in o) meshes++;
  });
  expect([lights, meshes]).toEqual([0, 1]);
});

it('measures each of a full town of models once', () => {
  const m = town();
  for (let i = 0; i < 64; i++) placeModel(m, townModel('Crate ' + i, glb({}, undefined, 1 + i / 100)), i, 30);
  const first = m.modelSources!.map(modelSize);
  modelCost(m);
  expect(structuredClone(m.modelSources!).map(modelSize).every((size, i) => size === first[i])).toBe(true);
});

const texts = (m: ModelTown) => checkTown(m).map((w) => w.text);
it('Check finds what stands out at sea, what a model covers, and a deadline nobody can meet', () => {
  const m = town();
  addActivity(m, 'jobs', [60, 3]);
  const job = m.content.jobs[0];
  expect(checkTown(m)).toEqual([]);
  job.steps = [jobStep('destroy', [5000, 0]), jobStep('knockOut', [0, 5000], ['car1'])];
  expect(texts(m)).toEqual(['Coastal delivery step 1 · off land', 'Coastal delivery step 2 · off land']);
  job.steps = [{ ...jobStep('goto', [60, 3]), timer: 0.5 }];
  expect(texts(m)).toEqual([expect.stringMatching(/^Coastal delivery step 1 · The way takes at least \d seconds$/)]);
  job.steps = [{ ...jobStep('mayhem', [0, 3]), points: 1e12 }];
  expect(texts(m)).toEqual(['Coastal delivery step 1 · Over 100,000 points take very long']);
  job.steps = [jobStep('goto', [60, 3])];
  const crate = { ...townModel('Crate', glb()), credit: 'My own work' };
  const { x, z } = m.places.spawn;
  placeModel(m, crate, x, z, { id: '', x, z, heading: 0.3, scale: 4, solid: true });
  placeModel(m, crate, 60, 3, { id: '', x, z, heading: 0, scale: 4, solid: true });
  expect(texts(m).sort()).toEqual([
    'Coastal delivery step 1 · inside a solid model',
    'Crate · solid, and blocks ' + m.roads.edges[0].id,
    'Crate · solid, and blocks ' + m.roads.edges[0].id,
    'Start · inside a solid model',
    'phone1 · inside a solid model',
  ]);
  for (const p of m.townModels!) p.solid = false;
  expect(texts(m)).toEqual([]);
});

it('finds every deadline of the shipped jobs long enough', () => {
  for (const id of ['city', 'lowkey', 'northridge', 'sterling', 'testlake']) {
    const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
    const c: MapContent = map.content ?? { jobs: [] };
    const { x, z } = map.places.spawn;
    for (const job of c.jobs ?? [])
      job.steps.forEach((_, k) => expect(tooShort(c, job as never, k, [x, z]), job.id + ' ' + k).toEqual([]));
  }
});
