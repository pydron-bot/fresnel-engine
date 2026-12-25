import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, BufferGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  buildModel, buildProjectModel, checkModelSetup, collisionShape, createPhysicsWorld, firstImport, importModel, materialOf, MemoryBuildCache, MemoryProjectBackend, modelExtras, modelLevels, modelParts, modelPoints,
  modelSetupKind, partOf, planReimport, ProjectKinds, projectRef, ProjectStore, ProjectUses, setMaterial, setPart, type LoadedGltf, type ModelSetup,
} from '../src/experimental/index';
import { box } from '../src/experimental/scene';
import { measure, openGlb, partsOf, sameShape, sameSurface } from '../src/experimental/imports/glbData';

// ---- A small modeller: enough of Blender to change a car the way people do.
type V3 = [number, number, number];
interface Shape { points: V3[]; faces: [number, number, number][] }
interface Part { name: string; at?: V3; turn?: [number, number, number, number]; scale?: V3; shape?: Shape; paint?: string; children?: Part[]; extras?: object }
interface Paint { color?: [number, number, number, number]; roughness?: number; metalness?: number; picture?: Uint8Array }

function ball(r: V3, rings = 10, around = 16): Shape {
  const points: V3[] = [], faces: Shape['faces'] = [];
  for (let i = 0; i <= rings; i++) for (let k = 0; k < around; k++) {
    const a = (i / rings) * Math.PI, b = (k / around) * 2 * Math.PI;
    points.push([r[0] * Math.sin(a) * Math.cos(b), r[1] * Math.cos(a), r[2] * Math.sin(a) * Math.sin(b)]);
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < around; k++) {
    const a = i * around + k, b = i * around + ((k + 1) % around), c = a + around, d = b + around;
    faces.push([a, b, c], [b, d, c]);
  }
  return { points, faces };
}
const block = (x: number, y: number, z: number): Shape => {
  const points: V3[] = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k): V3 => [(i * x) / 2, (j * y) / 2, (k * z) / 2])));
  return { points, faces: [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]] };
};
const moved = (s: Shape, by: V3, k = 1): Shape => ({ ...s, points: s.points.map((p) => p.map((v, i) => v * k + by[i]) as V3) });
const spun = (s: Shape, q: Quaternion): Shape => ({ ...s, points: s.points.map((p) => new Vector3(...p).applyQuaternion(q).toArray()) });
/** The same surface as another export may write it: other order, corners split. */
const reordered = (s: Shape): Shape => ({ points: s.faces.flatMap((f) => f.map((i) => s.points[i])).reverse(), faces: s.faces.map((_, i) => [i * 3 + 2, i * 3 + 1, i * 3].map((k) => k) as [number, number, number]) });

function glb(parts: Part[], paints: Record<string, Paint> = {}, change: (doc: any) => void = () => {}): ArrayBuffer { // eslint-disable-line @typescript-eslint/no-explicit-any
  const doc: any = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [] }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const chunks: Uint8Array[] = [];
  let length = 0;
  const view = (a: ArrayBufferView): number => {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4;
    doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: b.length });
    chunks.push(b, new Uint8Array(pad));
    length += b.length + pad;
    return doc.bufferViews.length - 1;
  };
  const names = Object.keys(paints);
  for (const name of names) {
    const p = paints[name], m: any = { name, pbrMetallicRoughness: { baseColorFactor: p.color ?? [1, 1, 1, 1], roughnessFactor: p.roughness ?? 0.5, metallicFactor: p.metalness ?? 0 } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (p.picture) {
      (doc.images ??= []).push({ name: `${name} picture`, mimeType: 'image/png', bufferView: view(p.picture) });
      (doc.textures ??= []).push({ source: doc.images.length - 1 });
      m.pbrMetallicRoughness.baseColorTexture = { index: doc.textures.length - 1 };
    }
    doc.materials.push(m);
  }
  const shapes = new Map<Shape, number>();
  const add = (p: Part): number => {
    const n: any = { name: p.name, ...(p.at && { translation: p.at }), ...(p.turn && { rotation: p.turn }), ...(p.scale && { scale: p.scale }), ...(p.extras && { extras: p.extras }) }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const index = doc.nodes.push(n) - 1;
    if (p.shape) {
      if (!shapes.has(p.shape)) {
        const normals = p.shape.points.map((q) => new Vector3(...q).normalize().toArray()), all = p.shape.points, uv = all.map((_, i) => [(i % 7) / 7, (i % 5) / 5]);
        const put = (a: ArrayBufferView, type: string, componentType: number, count: number, extra = {}): number => doc.accessors.push({ bufferView: view(a), type, componentType, count, ...extra }) - 1;
        const lo = [0, 1, 2].map((k) => Math.min(...all.map((q) => Math.fround(q[k])))), hi = [0, 1, 2].map((k) => Math.max(...all.map((q) => Math.fround(q[k]))));
        doc.meshes.push({ name: `${p.name} mesh`, primitives: [{
          attributes: { POSITION: put(Float32Array.from(all.flat()), 'VEC3', 5126, all.length, { min: lo, max: hi }), NORMAL: put(Float32Array.from(normals.flat()), 'VEC3', 5126, all.length), TEXCOORD_0: put(Float32Array.from(uv.flat()), 'VEC2', 5126, all.length) },
          indices: put(Uint16Array.from(p.shape.faces.flat()), 'SCALAR', 5123, p.shape.faces.length * 3), ...(p.paint && { material: names.indexOf(p.paint) }),
        }] });
        shapes.set(p.shape, doc.meshes.length - 1);
      }
      n.mesh = shapes.get(p.shape);
    }
    if (p.children) n.children = p.children.map(add);
    return index;
  };
  doc.scenes[0].nodes = parts.map(add);
  if (length) doc.buffers = [{ byteLength: length }];
  for (const k of ['materials', 'meshes', 'accessors', 'bufferViews']) if (!doc[k].length) delete doc[k];
  change(doc);
  const json = new TextEncoder().encode(JSON.stringify(doc)), jl = json.length + ((4 - (json.length % 4)) % 4), out = new Uint8Array(20 + jl + (length ? 8 + length : 0)), v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jl, 0x4e4f534a].forEach((x, i) => v.setUint32(i * 4, x, true));
  out.fill(32, 20, 20 + jl);
  out.set(json, 20);
  if (length) {
    v.setUint32(20 + jl, length, true);
    v.setUint32(24 + jl, 0x004e4942, true);
    let at = 28 + jl;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
  }
  return out.buffer;
}

const WHEEL = ball([0.12, 0.34, 0.34]), BODY = ball([0.9, 0.55, 2.1], 14, 24), HOOD = block(1.4, 0.06, 1.1), PICTURE = Uint8Array.from({ length: 200 }, (_, i) => i);
const PAINTS: Record<string, Paint> = { Paint: { color: [0.6, 0.05, 0.03, 1], roughness: 0.4, picture: PICTURE }, Rubber: { color: [0.02, 0.02, 0.02, 1], roughness: 0.9 } };
const corners: [string, V3][] = [['wheel_FL', [0.8, 0.34, 1.3]], ['wheel_FR', [-0.8, 0.34, 1.3]], ['wheel_RL', [0.8, 0.34, -1.3]], ['wheel_RR', [-0.8, 0.34, -1.3]]];
const car = (edit: { wheels?: (name: string, at: V3) => Partial<Part>; body?: Partial<Part>; hood?: Partial<Part> | null; more?: Part[] } = {}): Part[] => [{
  name: 'Car', shape: BODY, paint: 'Paint', at: [0, 0.7, 0], ...edit.body,
  children: [
    ...corners.map(([name, at]): Part => ({ name, at: [at[0], at[1] - 0.7, at[2]], shape: WHEEL, paint: 'Rubber', ...edit.wheels?.(name, [at[0], at[1] - 0.7, at[2]]) })),
    ...(edit.hood === null ? [] : [{ name: 'hood', at: [0, 0.35, 1.2] as V3, shape: HOOD, paint: 'Paint', ...edit.hood }]),
    ...(edit.more ?? []),
  ],
}];
const REF = projectRef('model', 'a-abcdefghijkmnpqr');
/** A car somebody has set up by hand. */
function tuned(): ModelSetup {
  let s = firstImport(glb(car(), PAINTS), REF, 'Car.glb');
  for (const [i, [name]] of corners.entries()) s = setPart(s, partOf(s, name), { pivot: [0.01, 0, 0], points: { spring: { at: [i % 2 ? 0.1 : -0.1, 0.3, 0], turn: [0, 0, 0, 1] } }, damage: `wheel ${i}`, collision: 'sphere', data: { grip: 1 + i / 10, driven: i > 1 } });
  s = setPart(s, partOf(s, 'hood'), { pivot: [0, 0, -0.55], damage: 'hood', data: { breaksAt: 12000 } });
  s = setMaterial(s, materialOf(s, 'Paint'), { roughness: 0.15, color: [0.1, 0.2, 0.7] });
  return { ...s, set: { ...s.set, data: { topSpeed: 52 } } };
}
/** Where a part's pivot and spring are in the model. */
function spots(s: ModelSetup, id: string): { pivot: V3; spring?: V3 } {
  const m = s.parts[id].at, put = (p: V3): V3 => [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]) as V3, mine = s.set.parts[id];
  return { pivot: put(mine.pivot!), ...(mine.points?.spring && { spring: put(mine.points.spring.at) }) };
}
const close = (a: readonly number[], b: readonly number[], by = 1e-4): void => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} and ${b}`).toBeLessThan(by));
const load = async (data: ArrayBuffer): Promise<LoadedGltf> => {
  // Without a browser there is nothing to draw pictures with, and nothing here looks at them.
  const loader = new GLTFLoader();
  loader.register((p) => ({ name: 'no pictures', loadTexture: async () => null, afterRoot: async () => void p }) as never);
  return (await loader.parseAsync(data, '')) as unknown as LoadedGltf;
};

describe('telling surfaces apart', () => {
  it('knows a surface again whatever the export did with its corners', () => {
    const of = (s: Shape): NonNullable<ReturnType<typeof measure>> => measure(openGlb(glb([{ name: 'x', shape: s }])), 0)!;
    const s = moved(ball([1, 0.4, 0.2]), [0.3, 0, 0]);
    expect(sameSurface(of(s), of(reordered(s)))).toBe(true);
    expect(sameSurface(of(s), of(moved(s, [0.05, 0, 0])))).toBe(false);
    expect(sameShape(of(s), of(moved(s, [3, 1, 2], 2.5)))).toBeCloseTo(2.5, 4);
    expect(sameShape(of(s), of(ball([1, 0.42, 0.2])))).toBe(0);
    expect(of(block(2, 1, 3)).area).toBeCloseTo(22, 5);
  });
  it('refuses files that lie about their corners', () => {
    const wrong = glb([{ name: 'x', shape: block(1, 1, 1) }], {}, (d) => { d.accessors[0].count = 2; });
    expect(() => firstImport(wrong, REF, 'x.glb')).toThrow(/corner that isn’t there/);
    expect(() => firstImport(new ArrayBuffer(40), REF, 'x.glb')).toThrow();
    expect(() => firstImport(glb([]), REF, 'x.glb')).toThrow(/no parts/);
  });
});

describe('a changed car that comes in again', () => {
  it('is the same when nothing changed, also after another export', () => {
    const s = tuned();
    expect(planReimport(s, glb(car(), PAINTS)).same).toBe(true);
    const plan = planReimport(s, glb(car({ body: { shape: reordered(BODY) }, wheels: () => ({ shape: WHEEL }) }), PAINTS));
    expect(plan.parts).toEqual([]);
    expect(plan.carried).toEqual([]);
    expect(plan.setup.set).toEqual(s.set);
  });

  it('keeps pivots, suspension, damage, materials and game settings when the shape and the paint change', () => {
    const s = tuned(), body = { ...BODY, points: BODY.points.map(([x, y, z]): V3 => [x * (1 + 0.1 * Math.sin(z)), y * 1.08, z]) };
    const plan = planReimport(s, glb(car({ body: { shape: body } }), { ...PAINTS, Paint: { ...PAINTS.Paint, color: [0.9, 0.9, 0.1, 1], roughness: 0.6 } }), { file: 'Car v2.glb' });
    expect(plan.setup.set).toEqual(s.set);
    expect(plan.parts).toEqual([{ id: partOf(s, 'Car'), name: 'Car', what: 'reshaped' }]);
    expect(plan.materials).toMatchObject([{ name: 'Paint', what: 'changed' }]);
    // What nobody set follows the file, and what somebody set doesn't.
    expect(plan.setup.materials[materialOf(s, 'Paint')].look.color).toEqual([0.9, 0.9, 0.1]);
    expect(plan.setup.set.materials[materialOf(s, 'Paint')]).toEqual({ roughness: 0.15, color: [0.1, 0.2, 0.7] });
    expect(plan.setup.file).toBe('Car v2.glb');
  });

  it('moves them along with a wheel, and keeps them on the spot when only its origin or axes change', () => {
    const s = tuned(), id = partOf(s, 'wheel_FL'), before = spots(s, id);
    const further = planReimport(s, glb(car({ wheels: (n, at) => (n === 'wheel_FL' ? { at: [at[0] + 0.1, at[1], at[2] + 0.2] } : {}) }), PAINTS));
    close(spots(further.setup, id).pivot, [before.pivot[0] + 0.1, before.pivot[1], before.pivot[2] + 0.2]);
    expect(further.parts).toEqual([{ id, name: 'wheel_FL', what: 'moved' }]);
    // “Set origin to world”: the shape's numbers move, the wheel doesn't.
    const origin = planReimport(s, glb(car({ wheels: (n, at) => (n === 'wheel_FL' ? { at: [0, 0, 0], shape: moved(WHEEL, at) } : {}) }), PAINTS));
    close(spots(origin.setup, id).pivot, before.pivot);
    close(spots(origin.setup, id).spring!, before.spring!);
    expect(origin.carried.map((c) => [c.setting, c.why])).toEqual([['pivot', 'origin'], ['points.spring', 'origin']]);
    expect(origin.parts).toEqual([]);
    // “Apply rotation”, with a turned wheel to begin with.
    const q = new Quaternion().setFromAxisAngle(new Vector3(0.3, 1, 0.2).normalize(), 0.8), turn = q.toArray() as [number, number, number, number];
    const turnedCar = (applied: boolean): ArrayBuffer => glb(car({ wheels: (n) => (n === 'wheel_FL' ? (applied ? { shape: spun(WHEEL, q) } : { turn }) : {}) }), PAINTS);
    let t = firstImport(turnedCar(false), REF, 'Car.glb');
    t = setPart(t, id, { pivot: [0.01, 0.02, 0.03], points: { spring: { at: [0, 0.3, 0.1], turn: [0, 0, 0, 1] } } });
    const applied = planReimport(t, turnedCar(true));
    close(spots(applied.setup, id).pivot, spots(t, id).pivot);
    close(spots(applied.setup, id).spring!, spots(t, id).spring!);
    close(applied.setup.set.parts[id].points!.spring.turn!, turn, 1e-3);
  });

  it('scales them with a part, and follows a whole car that changed its unit', () => {
    const s = tuned(), id = partOf(s, 'wheel_FL');
    const bigger = planReimport(s, glb(car({ wheels: (n) => (n === 'wheel_FL' ? { shape: moved(WHEEL, [0, 0, 0], 1.25) } : {}) }), PAINTS));
    close(bigger.setup.set.parts[id].points!.spring.at, [-0.125, 0.375, 0]);
    expect(bigger.carried.every((c) => c.why === 'scale')).toBe(true);
    const cm = (p: Part): Part => ({ ...p, at: p.at?.map((v) => v * 100) as V3, shape: p.shape && (inCm.get(p.shape) ?? inCm.set(p.shape, moved(p.shape, [0, 0, 0], 100)).get(p.shape)), children: p.children?.map(cm) }), inCm = new Map<Shape, Shape>();
    const plan = planReimport(s, glb(car().map(cm), PAINTS));
    expect(plan.questions).toEqual([]);
    close(plan.setup.set.parts[id].pivot!, [1, 0, 0], 1e-2);
    close(spots(plan.setup, id).pivot, spots(s, id).pivot.map((v) => v * 100), 1e-2);
  });

  it('finds parts that were renamed, moved under another, or both', () => {
    const s = tuned(), ids = corners.map(([n]) => partOf(s, n)), names: Record<string, string> = { wheel_FL: 'Rad.vorne.links', wheel_FR: 'Rad.vorne.rechts', wheel_RL: 'Rad.hinten.links', wheel_RR: 'Rad.hinten.rechts' };
    const renamed = planReimport(s, glb(car({ wheels: (n) => ({ name: names[n] }), hood: { name: 'Haube' } }), PAINTS));
    expect(renamed.questions).toEqual([]);
    corners.forEach(([n], i) => {
      expect(renamed.setup.parts[ids[i]].name).toBe(names[n]);
      expect(renamed.setup.set.parts[ids[i]]).toEqual(s.set.parts[ids[i]]);
    });
    expect(renamed.parts.every((p) => p.what === 'renamed')).toBe(true);
    // All wheels under a new empty.
    const [body] = car(), wheels = body.children!.filter((c) => c.name.startsWith('wheel')), rest = body.children!.filter((c) => !c.name.startsWith('wheel'));
    const under = planReimport(s, glb([{ ...body, children: [...rest, { name: 'Wheels', children: wheels }] }], PAINTS));
    expect(ids.map((id) => under.setup.parts[id].path)).toEqual(corners.map(([n]) => `Car/Wheels/${n}`));
    expect(under.setup.set.parts).toEqual(s.set.parts);
    expect(under.parts.map((p) => p.what)).toEqual(['added']);
  });

  it('is not fooled by numbers Blender hands on', () => {
    const bolts = (list: [string, number][]): Part[] => list.map(([name, x]) => ({ name, at: [x, 0.5, 0], shape: ball([0.05 + x / 20, 0.05, 0.05]) }));
    let s = firstImport(glb([{ name: 'Car', shape: BODY, children: bolts([['Bolt', 0.1], ['Bolt.001', 0.3], ['Bolt.002', 0.5]]) }]), REF, 'b.glb');
    const last = partOf(s, 'Bolt.002'), middle = partOf(s, 'Bolt.001');
    s = setPart(s, last, { data: { torque: 90 } });
    s = setPart(s, middle, { data: { torque: 50 } });
    // The middle one is deleted, and the last one is Bolt.001 now.
    const plan = planReimport(s, glb([{ name: 'Car', shape: BODY, children: bolts([['Bolt', 0.1], ['Bolt.001', 0.5]]) }]));
    expect(plan.setup.parts[last]).toMatchObject({ name: 'Bolt.001' });
    expect(plan.setup.set.parts[last].data).toEqual({ torque: 90 });
    expect(plan.setup.parts[middle]).toMatchObject({ name: 'Bolt.001', gone: true });
  });

  it('keeps the settings of a part that is gone until it comes back', () => {
    const s = tuned(), hood = partOf(s, 'hood'), without = planReimport(s, glb(car({ hood: null }), PAINTS));
    expect(without.parts).toEqual([{ id: hood, name: 'hood', what: 'gone' }]);
    expect(without.setup.parts[hood].gone).toBe(true);
    expect(() => partOf(without.setup, 'hood')).toThrow(/no part/);
    const again = planReimport(without.setup, glb(car(), PAINTS));
    expect(again.parts).toEqual([{ id: hood, name: 'hood', what: 'back', by: 'path' }]);
    expect(again.setup).toEqual(s);
    // Nobody misses what nobody set.
    const plain = firstImport(glb(car(), PAINTS), REF, 'Car.glb'), id = partOf(plain, 'hood');
    expect(planReimport(plain, glb(car({ hood: null }), PAINTS)).setup.parts[id]).toBeUndefined();
  });

  it('asks when it can’t tell, keeps everything meanwhile, and takes the answer', () => {
    const bolt = ball([0.05, 0.05, 0.05]), two = (a: string, b: string, y = 0.5): ArrayBuffer => glb([{ name: 'Car', shape: BODY, children: [{ name: a, at: [0.3, y, 0], shape: bolt }, { name: b, at: [-0.3, y, 0], shape: bolt }] }]);
    let s = firstImport(two('left', 'right'), REF, 'b.glb');
    const left = partOf(s, 'left');
    s = setPart(s, left, { data: { fuse: 1 } });
    const file = two('A', 'B', -0.9), plan = planReimport(s, file);
    expect(plan.questions).toEqual([{ id: left, name: 'left', path: 'Car/left', candidates: ['Car/A', 'Car/B'] }]);
    expect(plan.setup.set.parts[left]).toEqual({ data: { fuse: 1 } });
    for (const from of [s, plan.setup]) {
      const done = planReimport(from, file, { answers: { [left]: 'Car/B' } });
      expect(done.questions).toEqual([]);
      expect(done.setup.parts[left]).toMatchObject({ name: 'B' });
      expect(done.setup.parts[left].gone).toBeUndefined();
      expect(Object.keys(done.setup.parts)).toHaveLength(3);
    }
    expect(planReimport(s, file, { answers: { [left]: null } }).setup.parts[left].gone).toBe(true);
    expect(() => planReimport(s, file, { answers: { [left]: 'Car/C' } })).toThrow(/no part/);
  });

  it('follows an ID written into the file through anything', () => {
    const tag = (n: string): object => ({ fresnel_id: n }), first = glb([{ name: 'a', shape: BODY, extras: tag('hull') }, { name: 'b', at: [3, 0, 0], shape: WHEEL, extras: tag('wheel') }]);
    let s = firstImport(first, REF, 'b.glb');
    const wheel = partOf(s, 'b');
    s = setPart(s, wheel, { damage: 'w' });
    const plan = planReimport(s, glb([{ name: 'b', at: [9, 0, 0], shape: HOOD, extras: tag('hull') }, { name: 'x', at: [0, 5, 0], shape: ball([2, 1, 1]), extras: tag('wheel') }]));
    expect(plan.setup.parts[wheel].name).toBe('x');
    // Copied objects copy the ID; then it says nothing and the other signs count.
    const twice = planReimport(s, glb([{ name: 'a', shape: BODY, extras: tag('hull') }, { name: 'b', at: [3, 0, 0], shape: WHEEL, extras: tag('wheel') }, { name: 'b.001', at: [5, 0, 0], shape: WHEEL, extras: tag('wheel') }]));
    expect(twice.setup.parts[wheel].path).toBe('b');
  });

  it('knows a renamed material by its look or by what it is on', () => {
    const s = tuned(), id = materialOf(s, 'Paint'), { Paint, ...rest } = PAINTS;
    const swap = (parts: Part[]): Part[] => parts.map((p) => ({ ...p, paint: p.paint === 'Paint' ? 'Lack' : p.paint, children: p.children && swap(p.children) }));
    for (const look of [Paint, { ...Paint, roughness: 0.7, color: [0, 1, 0, 1] as [number, number, number, number] }]) {
      const plan = planReimport(s, glb(swap(car()), { Lack: look, ...rest }));
      expect(plan.setup.materials[id].name).toBe('Lack');
      expect(plan.setup.set.materials[id]).toEqual(s.set.materials[id]);
      expect(plan.parts).toEqual([]);
    }
  });

  it('survives any series of edits: nothing set is lost, and going back gives the first setup back', () => {
    let seed = 9;
    const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647, first = tuned(), set = Object.keys(first.set.parts).length;
    for (let round = 0; round < 25; round++) {
      let s = first;
      for (let k = 0; k < 6; k++) {
        const drop = r() < 0.3, shift = (r() - 0.5) * 0.3, lift = r() < 0.5 ? 0.1 * r() : 0;
        s = planReimport(s, glb(car({
          hood: drop ? null : { at: [0, 0.35 + lift, 1.2] }, body: { at: [shift, 0.7, 0] }, more: r() < 0.5 ? [{ name: `spoiler ${k}`, at: [0, 0.4, -1.9], shape: block(1.2, 0.05, 0.3) }] : [],
          wheels: (n, at) => (r() < 0.3 ? { at: [0, 0, 0], shape: moved(WHEEL, at) } : r() < 0.2 ? { name: `${n}_new` } : {}),
        }), PAINTS)).setup;
        checkModelSetup(s);
        expect(Object.keys(s.set.parts)).toHaveLength(set);
      }
      const back = planReimport(s, glb(car(), PAINTS));
      expect(back.questions).toEqual([]);
      for (const [id, mine] of Object.entries(first.set.parts)) {
        const now = back.setup.set.parts[id];
        close(now.pivot!, mine.pivot!, 2e-3);
        expect({ ...now, pivot: 0, points: 0 }).toEqual({ ...mine, pivot: 0, points: 0 });
        expect(back.setup.parts[id].path).toBe(first.parts[id].path);
      }
    }
  });
});

describe('building the file a game loads', () => {
  it('has the pivots, points, settings, materials and shapes, and looks the same', async () => {
    const bytes = glb(car(), PAINTS), s = tuned(), built = await buildModel(bytes, s, { cache: new MemoryBuildCache() }), old = await load(bytes), gltf = await load(built.glb);
    expect(built.issues).toEqual([]);
    const lean = await buildModel(bytes, { ...s, build: { quantize: true } }, { cache: new MemoryBuildCache() });
    expect(openGlb(lean.glb).bin.byteLength).toBeLessThan(openGlb(bytes).bin.byteLength * 0.65);
    const parts = modelParts(gltf), extras = modelExtras(gltf)!;
    expect(modelExtras(old)).toBeNull();
    expect(extras.data).toEqual({ topSpeed: 52 });
    old.scene.updateMatrixWorld(true);
    gltf.scene.updateMatrixWorld(true);
    for (const [name] of corners) {
      const id = partOf(s, name), part = parts.get(id)!, want = spots(s, id);
      close(part.getWorldPosition(new Vector3()).toArray(), want.pivot);
      close(modelPoints(gltf).get(id)!.get('spring')!.getWorldPosition(new Vector3()).toArray(), want.spring!);
      expect(extras.parts[id]).toMatchObject({ name, damage: s.set.parts[id].damage, data: s.set.parts[id].data });
      expect(extras.collision.find((c) => c.part === id)!.shape.kind).toBe('sphere');
    }
    // Every part's surface is where it was, to a tenth of a millimetre or so.
    const boxes = (o: Object3D): Box3[] => {
      const out: Box3[] = [];
      o.traverse((m) => { if ((m as Mesh).isMesh) {
        // Alone: in the first file the wheels hang on the body's own mesh.
        const box = new Box3(), pos = (m as Mesh).geometry.getAttribute('position'), v = new Vector3();
        for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos as never, i).applyMatrix4(m.matrixWorld));
        out.push(box);
      } });
      const key = (v: Box3): number => Math.round(v.min.x * 100) * 1e6 + Math.round(v.min.z * 100) * 1e3 + Math.round(v.min.y * 100);
      return out.sort((a, b) => key(a) - key(b));
    };
    const a = boxes(old.scene), b = boxes(gltf.scene);
    expect(b).toHaveLength(a.length);
    a.forEach((x, i) => {
      close(b[i].min.toArray(), x.min.toArray(), 2e-4);
      close(b[i].max.toArray(), x.max.toArray(), 2e-4);
    });
    const { json } = gltf.parser, paint = json.materials.find((m: { name: string }) => m.name === 'Paint').pbrMetallicRoughness;
    expect(paint).toMatchObject({ roughnessFactor: 0.15, baseColorFactor: [0.1, 0.2, 0.7, 1] });
    // Turning a wheel turns it about its pivot.
    const wheel = parts.get(partOf(s, 'wheel_FL'))!, at = wheel.getWorldPosition(new Vector3());
    wheel.rotateX(1);
    wheel.updateMatrixWorld(true);
    expect(wheel.getWorldPosition(new Vector3()).distanceTo(at)).toBe(0);
  });

  it('gives the physics shapes it can use', async () => {
    const s = tuned(), built = await buildModel(glb(car(), PAINTS), s, { cache: new MemoryBuildCache() }), world = createPhysicsWorld();
    world.addBody({ kind: 'static', shape: { kind: 'box', size: [20, 1, 20] }, position: [0, -0.5, 0] });
    for (const { shape } of built.extras.collision) {
      const body = world.addBody({ shape, position: [Math.random(), 3, 0] });
      for (let i = 0; i < 30; i++) world.step(1 / 60);
      expect(world.hasBody(body)).toBe(true);
    }
    const tall = Float32Array.from(ball([0.2, 1, 0.2]).points.flat());
    expect(collisionShape('capsule', tall, new Uint32Array())).toMatchObject({ kind: 'capsule', height: 2 });
    expect((collisionShape('capsule', tall, new Uint32Array()) as { radius: number }).radius).toBeCloseTo(0.2, 3);
    // A flat pane has no hull.
    expect(collisionShape('hull', new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]), new Uint32Array([0, 1, 2]))).toMatchObject({ kind: 'box', size: [1, 1, 0.01] });
  });

  it('makes coarser levels that share corners, stay near the surface and load with three.js', async () => {
    const s = tuned(), built = await buildModel(glb(car(), PAINTS), s, { cache: new MemoryBuildCache() }), gltf = await load(built.glb), found = await modelLevels(gltf);
    expect(built.triangles).toHaveLength(3);
    expect(built.triangles[1]).toBeLessThan(built.triangles[0] * 0.6);
    expect(built.triangles[2]).toBeLessThan(built.triangles[1]);
    expect(found).toHaveLength(5);
    for (const { mesh, levels } of found) {
      expect(levels).toHaveLength(3);
      expect(levels[0]).toBe(mesh.geometry);
      const size = (g: BufferGeometry): Vector3 => {
        // Only corners in use count: the levels share them all.
        const box = new Box3(), v = new Vector3(), pos = g.getAttribute('position');
        for (let i = 0; i < g.index!.count; i++) box.expandByPoint(v.fromBufferAttribute(pos as never, g.index!.getX(i)));
        return box.getSize(new Vector3()).multiplyScalar(mesh.scale.x);
      };
      const full = size(levels[0]);
      expect(size(levels[1]).distanceTo(full)).toBeLessThan(0.08);
      expect(size(levels[2]).distanceTo(full)).toBeLessThan(0.32);
      expect(levels[1].getAttribute('position').array.length).toBe(levels[0].getAttribute('position').array.length);
    }
  });

  it('makes them for parts with hard edges too, facing the right way', async () => {
    // Every triangle has corners of its own, as with flat shading.
    const flat = (s: Shape): Shape => ({ points: s.faces.flatMap((f) => f.map((i) => s.points[i])), faces: s.faces.map((_, i) => [i * 3, i * 3 + 1, i * 3 + 2]) });
    const bytes = glb([{ name: 'rock', shape: flat(ball([1, 1, 1], 32, 48)) }]), built = await buildModel(bytes, firstImport(bytes, REF, 'x.glb'), { cache: new MemoryBuildCache() });
    expect(built.triangles[1]).toBeLessThan(built.triangles[0] * 0.55);
    const [{ levels }] = await modelLevels(await load(built.glb)), g = levels[1], pos = g.getAttribute('position'), nor = g.getAttribute('normal'), v = [new Vector3(), new Vector3(), new Vector3()], n = new Vector3();
    let fit = 0;
    for (let i = 0; i < g.index!.count; i += 3) {
      v.forEach((p, k) => p.fromBufferAttribute(pos as never, g.index!.getX(i + k)));
      const face = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
      for (let k = 0; k < 3; k++) {
        const d = n.fromBufferAttribute(nor as never, g.index!.getX(i + k)).dot(face);
        expect(d).toBeGreaterThan(0);
        fit += d / g.index!.count;
      }
    }
    expect(fit).toBeGreaterThan(0.95);
  });

  it('does again only what changed', async () => {
    const cache = new MemoryBuildCache(), s = tuned(), first = await buildModel(glb(car(), PAINTS), s, { cache });
    expect(first.made).toEqual({ model: 1, collision: 3, lod: 4 }); // Two meshes with two levels; the hood is too simple.
    const again = await buildModel(glb(car(), PAINTS), s, { cache });
    expect(again.made).toEqual({});
    expect(again.kept).toEqual({ model: 1 });
    expect(new Uint8Array(again.glb)).toEqual(new Uint8Array(first.glb));
    expect(again.extras).toEqual(first.extras);
    // Only the hood is another one.
    const file = glb(car({ hood: { shape: block(1.3, 0.05, 1) } }), PAINTS), hood = await buildModel(file, planReimport(s, file).setup, { cache });
    expect(hood.made).toEqual({ model: 1, collision: 1 });
    expect(hood.kept).toEqual({ collision: 5, lod: 4 }); // The four wheels ask for the same shape.
    // A colour touches no surface, a pivot only the shape it moves.
    expect((await buildModel(glb(car(), PAINTS), setMaterial(s, materialOf(s, 'Rubber'), { roughness: 1 }), { cache })).made).toEqual({ model: 1 });
    expect((await buildModel(glb(car(), PAINTS), setPart(s, partOf(s, 'hood'), { pivot: [0, 0, 0.5] }), { cache })).made).toEqual({ model: 1, collision: 1 });
    // A file under another name is no change at all.
    expect((await buildModel(glb(car(), PAINTS), { ...s, file: 'other.glb' }, { cache })).made).toEqual({});
  });

  it('gives the same bytes from an empty cache, a full one and a damaged one', async () => {
    const s = tuned(), bytes = glb(car(), PAINTS), cache = new MemoryBuildCache(), a = await buildModel(bytes, s, { cache });
    for (const [k, v] of cache.data) cache.data.set(k, v.slice(0, v.byteLength - 3));
    const b = await buildModel(bytes, s, { cache });
    expect(new Uint8Array(b.glb)).toEqual(new Uint8Array(a.glb));
    expect(b.made).toEqual(a.made);
    const broken = { get: async () => { throw Error('gone'); }, put: async () => { throw Error('full'); } };
    expect(new Uint8Array((await buildModel(bytes, s, { cache: broken })).glb)).toEqual(new Uint8Array(a.glb));
  });

  it('packs pictures and buffers with what the program brings, once each, and says so when it can’t', async () => {
    let packed = 0;
    const s: ModelSetup = { ...tuned(), build: { textures: { format: 'webp', size: 512 }, quantize: true, meshopt: true } }, cache = new MemoryBuildCache(), bytes = glb(car(), PAINTS);
    const textures = { id: 'test 1', pack: async (p: Uint8Array, o: { color: boolean; normal: boolean; size?: number }) => {
      packed++;
      expect(o).toMatchObject({ color: true, normal: false, size: 512 });
      return p.slice(0, 50);
    } };
    const none = await buildModel(bytes, s, { cache });
    expect(none.issues).toHaveLength(2);
    const one = await buildModel(bytes, s, { cache, textures }), doc = openGlb(one.glb).doc;
    expect(doc.images[0]).toMatchObject({ mimeType: 'image/webp' });
    expect(doc.textures[0]).toEqual({ extensions: { EXT_texture_webp: { source: 0 } } });
    expect(doc.extensionsRequired).toContain('EXT_texture_webp');
    await buildModel(bytes, setMaterial(s, materialOf(s, 'Rubber'), { roughness: 1 }), { cache, textures });
    expect(packed).toBe(1);
    const fails = await buildModel(bytes, s, { cache: new MemoryBuildCache(), textures: { id: 'x', pack: async () => { throw Error('no memory'); } } });
    expect(fails.issues.join()).toMatch(/stays as it is: no memory/);
    expect(openGlb(fails.glb).doc.images[0].mimeType).toBe('image/png');
  });

  it('leaves alone what it doesn’t understand', async () => {
    const strange = glb(car(), PAINTS, (d) => {
      d.extensionsUsed = ['VENDOR_hair'];
      d.nodes[0].extensions = { VENDOR_hair: { accessor: 0 } };
    });
    const s = firstImport(strange, REF, 'x.glb'), built = await buildModel(strange, setPart(s, partOf(s, 'hood'), { pivot: [0, 0, -0.5], data: { a: 1 } }), { cache: new MemoryBuildCache() }), g = openGlb(built.glb);
    expect(built.issues.join()).toMatch(/VENDOR_hair/);
    expect(g.bin).toEqual(openGlb(strange).bin);
    expect(built.extras.parts).toMatchObject({ [partOf(s, 'hood')]: { data: { a: 1 } } });
    // A pivot under a part that slides in an animation would make it slide elsewhere.
    const slides = glb(car(), PAINTS, (d) => {
      const time = d.accessors.push({ ...d.accessors[0], type: 'SCALAR', count: 2, min: undefined, max: undefined }) - 1, to = d.accessors.push({ ...d.accessors[0], count: 2, min: undefined, max: undefined }) - 1;
      d.animations = [{ samplers: [{ input: time, output: to }], channels: [{ sampler: 0, target: { node: 5, path: 'translation' } }] }];
    });
    const t = firstImport(slides, REF, 'x.glb'), kept = await buildModel(slides, setPart(t, partOf(t, 'hood'), { pivot: [0, 0, -0.5] }), { cache: new MemoryBuildCache() });
    expect(kept.issues.join()).toMatch(/slides in an animation/);
    expect(openGlb(kept.glb).doc.animations).toHaveLength(1);
  });

  it('carries a part that is drawn many times through, with its places', async () => {
    const many = glb(car(), PAINTS, (d) => {
      const at = d.accessors[d.meshes[d.nodes[5].mesh].primitives[0].attributes.POSITION];
      d.extensionsUsed = ['EXT_mesh_gpu_instancing'];
      // The first three corners of the hood as places.
      d.nodes[5].extensions = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: d.accessors.push({ ...at, count: 3 }) - 1 } } };
    });
    const s = firstImport(many, REF, 'x.glb'), built = await buildModel(many, { ...setPart(s, partOf(s, 'hood'), { points: { latch: { at: [0, 0, 0.5] } } }), build: { quantize: true, collision: 'box', textures: { size: 256 } } }, { cache: new MemoryBuildCache() });
    expect(built.issues).toHaveLength(2);
    expect(built.issues.join()).toMatch(/“hood” is drawn many times.*Pictures keep their size/);
    const plain = await buildModel(glb(car(), PAINTS), { ...firstImport(glb(car(), PAINTS), REF, 'x.glb'), build: {} }, { cache: new MemoryBuildCache() });
    expect(built.triangles[0]).toBe(plain.triangles[0] + 2 * HOOD.faces.length);
    expect(built.glb.byteLength).toBeLessThan(many.byteLength * 0.8);
    const loaded = await load(built.glb), hoods: InstancedMesh[] = [], place = new Matrix4();
    loaded.scene.traverse((o) => { if ((o as InstancedMesh).isInstancedMesh) hoods.push(o as InstancedMesh); });
    expect(hoods.map((h) => h.count)).toEqual([3]);
    hoods[0].getMatrixAt(1, place);
    close(new Vector3().setFromMatrixPosition(place).toArray(), HOOD.points[1]);
    expect(modelPoints(loaded).get(partOf(s, 'hood'))?.has('latch')).toBe(true);
  });

  it.each(['studio-samples/rally.glb', 'studio-samples/trail-windmill.glb', 'assets/tethered/frame_union.glb', 'assets/tethered/vm_pulse_carbine.glb'])('takes the real %s through', async (path) => {
    const url = new URL(`../examples/public/${path}`, import.meta.url);
    if (!existsSync(url)) throw Error(`${path} is gone`);
    const file = readFileSync(url), bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, s = firstImport(bytes, REF, 'x.glb');
    expect(planReimport(s, bytes)).toMatchObject({ same: true, parts: [], questions: [] });
    const some = partsOf(openGlb(bytes)).filter((p) => p.own).slice(0, 3).map((p) => partOf(s, p.path));
    let mine = s;
    for (const id of some) mine = setPart(mine, id, { pivot: [0.1, 0.05, -0.1], points: { tip: { at: [0, 0.2, 0] } } });
    const built = await buildModel(bytes, mine, { cache: new MemoryBuildCache() }), a = await load(bytes), b = await load(built.glb);
    for (const g of [a, b]) g.scene.updateMatrixWorld(true);
    const box = (g: LoadedGltf): Box3 => new Box3().setFromObject(g.scene, true), x = box(a), y = box(b), size = x.getSize(new Vector3()).length();
    close(y.min.toArray(), x.min.toArray(), size * 1e-3);
    close(y.max.toArray(), x.max.toArray(), size * 1e-3);
    expect(built.glb.byteLength).toBeLessThan(bytes.byteLength * 1.1);
    expect(modelParts(b).size).toBe(some.length);
  });
});

describe('in a project', () => {
  const fresh = async () => {
    const store = new ProjectStore(new MemoryProjectBackend(), { kinds: new ProjectKinds().with(modelSetupKind) });
    return store.create('Harbour');
  };
  it('keeps the file’s ID, saves file and setup in one step, and undoes both', async () => {
    const project = await fresh(), one = await importModel(project, 'art/Car.glb', glb(car(), PAINTS));
    const ref = (await project.read<ModelSetup>(one.id)).source, asset = ref.split(':')[2];
    let scene = '';
    await project.commit('A scene and settings', async (d) => {
      scene = await d.add('scene', 'Quay', { version: 1, nodes: [{ ...box('c'), model: ref }] });
      const s = await d.read(one.id) as ModelSetup;
      await d.write(one.id, setPart(s, partOf(s, 'hood'), { damage: 'hood' }));
    });
    const uses = await ProjectUses.of(project);
    expect(uses.affectedBy(asset).sort()).toEqual([one.id, scene].sort());
    expect(uses.needs(scene)).toEqual([asset]);

    const same = await importModel(project, 'Car.glb', glb(car(), PAINTS));
    expect(same).toMatchObject({ id: one.id, saved: false });
    const before = project.manifest, two = await importModel(project, 'Car.glb', glb(car({ hood: { name: 'Haube' } }), PAINTS));
    expect(two).toMatchObject({ id: one.id, saved: true });
    expect(two.plan!.parts).toMatchObject([{ name: 'Haube', what: 'renamed', was: 'hood' }]);
    expect(Object.keys(project.manifest.assets)).toEqual([asset]);
    expect(project.manifest.assets[asset].hash).not.toBe(before.assets[asset].hash);
    const now = await project.read<ModelSetup>(one.id);
    expect(now.set.parts[partOf(now, 'Haube')]).toEqual({ damage: 'hood' });
    expect((await project.references()).every((r) => r.state === 'ok')).toBe(true);
    expect((await buildProjectModel(project, one.id, { cache: new MemoryBuildCache() })).extras.parts).toMatchObject({ [partOf(now, 'Haube')]: { damage: 'hood' } });
    await project.undo();
    expect(project.manifest.assets).toEqual(before.assets);
    expect(project.manifest.documents).toEqual(before.documents);
  });

  it('saves nothing while it has a question, and works from what another tab saved', async () => {
    const project = await fresh(), bolt = ball([0.05, 0.05, 0.05]), two = (a: string, b: string, y: number): ArrayBuffer => glb([{ name: 'Car', shape: BODY, children: [{ name: a, at: [0.3, y, 0], shape: bolt }, { name: b, at: [-0.3, y, 0], shape: bolt }] }]);
    const { id } = await importModel(project, 'b.glb', two('left', 'right', 0.5)), other = (await project.store.open(project.id)).project;
    // Set in the other tab, which this one hasn't heard of.
    await other.commit('Fuse', async (d) => {
      const s = await d.read(id) as ModelSetup;
      await d.write(id, setPart(s, partOf(s, 'left'), { data: { fuse: 1 } }));
    });
    await project.refresh();
    const before = project.commitId, asks = await importModel(project, 'b.glb', two('A', 'B', -0.9));
    expect(asks.saved).toBe(false);
    expect(asks.plan!.questions).toHaveLength(1);
    expect(project.commitId).toBe(before);
    const q = asks.plan!.questions[0], done = await importModel(project, 'b.glb', two('A', 'B', -0.9), { answers: { [q.id]: 'Car/A' } });
    expect(done.saved).toBe(true);
    expect((await project.read<ModelSetup>(id)).set.parts[q.id]).toEqual({ data: { fuse: 1 } });
  });

  it('refuses a damaged setup or file and leaves the project as it was', async () => {
    const project = await fresh(), { id } = await importModel(project, 'Car.glb', glb(car(), PAINTS)), before = project.commitId;
    await expect(importModel(project, 'Car.glb', new ArrayBuffer(99))).rejects.toThrow();
    const s = await project.read<ModelSetup>(id);
    for (const wrong of [{ ...s, build: { lods: [{ share: 2, error: 1 }] } }, { ...s, set: { ...s.set, parts: { 'n-000000000000': {} } } }, { ...s, format: 'fresnel-model-setup-v2' }, { ...s, extra: 1 }])
      await expect(project.commit('x', (d) => d.write(id, wrong))).rejects.toThrow();
    expect(project.commitId).toBe(before);
  });
});

describe('what goes wrong in real files', () => {
  const S2 = Math.SQRT1_2, spin: [number, number, number, number] = [S2, 0, 0, S2];
  it('keeps a spot on a round or square part whose rotation was applied', () => {
    // A wheel that is the same all round, turned about its axle, and a block turned half round.
    const turned = (applied: boolean): Part[] => [{ name: 'Car', shape: BODY, children: [
      { name: 'wheel', at: [1, 0, 0], shape: WHEEL, ...(applied ? {} : { turn: spin }) },
      { name: 'box', at: [-1, 0, 0], shape: HOOD, ...(applied ? {} : { turn: [0, 1, 0, 0] as [number, number, number, number] }) },
    ] }];
    let s = firstImport(glb(turned(false)), REF, 'x.glb');
    for (const name of ['wheel', 'box']) s = setPart(s, partOf(s, name), { pivot: [0.1, 0, 0], points: { spring: { at: [0, 0.3, 0.1], turn: [0, 0, 0, 1] } } });
    const plan = planReimport(s, glb(turned(true)));
    for (const name of ['wheel', 'box']) {
      const id = partOf(s, name), a = spots(s, id), b = spots(plan.setup, id);
      close(b.pivot, a.pivot);
      close(b.spring!, a.spring!);
      expect(plan.carried.some((c) => c.id === id && c.setting === 'points.spring' && c.why === 'origin')).toBe(true);
    }
    // Turned by hand and not applied: its points go round with it, and the import says that it moved.
    const back = planReimport(plan.setup, glb(turned(false)));
    expect(back.setup.set.parts).toEqual(plan.setup.set.parts);
    expect(back.parts.map((p) => [p.name, p.what])).toEqual([['wheel', 'moved'], ['box', 'moved']]);
  });

  it('keeps a spot when an origin moves by a few millimetres on a large part', () => {
    let s = tuned();
    s = setPart(s, partOf(s, 'Car'), { pivot: [0, 0, 1], points: { hook: { at: [0, 0, -2] } } });
    const id = partOf(s, 'Car'), by: V3 = [0.004, 0, 0.004], at: V3 = [0.004, 0.7, 0.004], kids = car()[0].children!.map((c) => ({ ...c, at: c.at!.map((v, i) => v - by[i]) as V3 }));
    const plan = planReimport(s, glb([{ ...car()[0], at, shape: moved(BODY, by.map((v) => -v) as V3), children: kids }], PAINTS));
    close(spots(plan.setup, id).pivot, spots(s, id).pivot);
    expect(plan.carried.find((c) => c.id === id)).toMatchObject({ setting: 'pivot', why: 'origin' });
    // Moved by as little, with its origin: the numbers stay.
    expect(planReimport(s, glb(car({ body: { at } }), PAINTS)).setup.set.parts[id]).toEqual(s.set.parts[id]);
  });

  it('carries a point’s direction over an applied mirror as a turn that is one', () => {
    const horn: Shape = { points: [[0, 0, 0], [0.5, 0, 0], [0, 0.3, 0], [0, 0, 0.2]], faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] };
    let s = firstImport(glb([{ name: 'horn', scale: [-1, 1, 1], shape: horn }]), REF, 'x.glb');
    const id = partOf(s, 'horn');
    s = setPart(s, id, { points: { sound: { at: [0.5, 0, 0], turn: [0, 0, 0, 1] } } });
    const { setup, carried } = planReimport(s, glb([{ name: 'horn', shape: { ...horn, points: horn.points.map(([x, y, z]) => [-x, y, z] as V3) } }])), p = setup.set.parts[id].points!.sound;
    close(p.at, [-0.5, 0, 0]);
    // Up and forward are what they were.
    close(new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...p.turn!)).toArray(), [0, 1, 0]);
    close(new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...p.turn!)).toArray(), [0, 0, 1]);
    expect(carried).toMatchObject([{ setting: 'points.sound', why: 'guess' }]);
  });

  it('keeps two materials of one name apart', async () => {
    const two = (): ArrayBuffer => glb([{ name: 'a', shape: BODY, paint: 'Red' }, { name: 'b', shape: HOOD, paint: 'Blue' }], { Red: { color: [1, 0, 0, 1] }, Blue: { color: [0, 0, 1, 1] } }, (d) => d.materials.forEach((m: { name: string }) => { m.name = 'Paint'; }));
    let s = firstImport(two(), REF, 'x.glb');
    s = setMaterial(s, materialOf(s, 'Paint'), { roughness: 0.1 });
    s = setMaterial(s, materialOf(s, 'Paint (2)'), { roughness: 0.9 });
    expect(planReimport(s, two())).toMatchObject({ same: true, materials: [] });
    const { doc } = openGlb((await buildModel(two(), s, { cache: new MemoryBuildCache() })).glb);
    expect(doc.materials.map((m: { pbrMetallicRoughness: object }) => m.pbrMetallicRoughness)).toMatchObject([{ baseColorFactor: [1, 0, 0, 1], roughnessFactor: 0.1 }, { baseColorFactor: [0, 0, 1, 1], roughnessFactor: 0.9 }]);
  });

  it('gives a mirrored part a mirrored collision shape', async () => {
    const wedge: Shape = { points: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] };
    for (const kind of ['hull', 'mesh', 'box'] as const) {
      const file = glb([{ name: 'w', scale: [-2, 1, 1], shape: wedge }]), s = { ...firstImport(file, REF, 'x.glb'), build: { collision: kind } }, built = await buildModel(file, s, { cache: new MemoryBuildCache() });
      const g = await load(built.glb), w = createPhysicsWorld(), part = g.scene.getObjectByName('w')!, turn = new Quaternion(), at = new Vector3();
      g.scene.updateMatrixWorld(true);
      part.matrixWorld.decompose(at, turn, new Vector3());
      w.addBody({ kind: 'static', shape: built.extras.collision[0].shape, position: at.toArray(), rotation: turn.toArray() as [number, number, number, number] });
      w.step(1 / 60);
      expect(w.raycast([-0.4, 5, 0.1], [0, -1, 0], 10), kind).not.toBeNull();
      expect(w.raycast([0.4, 5, 0.1], [0, -1, 0], 10), kind).toBeNull();
    }
  });

  it('keeps faces moving and lamps shining from their place on a part with a pivot', async () => {
    const file = glb([{ name: 'face', shape: WHEEL }, { name: 'lamp', at: [1, 0, 0], shape: HOOD }], {}, (d) => {
      d.meshes[0].primitives[0].targets = [{ POSITION: d.meshes[0].primitives[0].attributes.POSITION }];
      d.meshes[0].weights = [0];
      const time = d.accessors.push({ ...d.accessors[0], type: 'SCALAR', count: 2, min: undefined, max: undefined }) - 1;
      d.animations = [{ samplers: [{ input: time, output: time }], channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }] }];
      d.extensionsUsed = ['KHR_lights_punctual'];
      d.extensions = { KHR_lights_punctual: { lights: [{ type: 'point' }] } };
      d.nodes[1].extensions = { KHR_lights_punctual: { light: 0 } };
    });
    let s = firstImport(file, REF, 'x.glb');
    for (const name of ['face', 'lamp']) s = setPart(s, partOf(s, name), { pivot: [0, 0.2, 0] });
    const { doc } = openGlb((await buildModel(file, s, { cache: new MemoryBuildCache() })).glb), shows = doc.nodes[doc.animations[0].channels[0].target.node];
    expect(shows.mesh).toBe(0);
    const g = await load((await buildModel(file, s, { cache: new MemoryBuildCache() })).glb), light: Object3D[] = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if ((o as { isLight?: boolean }).isLight) light.push(o); });
    close(light[0].getWorldPosition(new Vector3()).toArray(), [1, 0, 0]);
  });

  it('refuses a file made to choke it, soon and in words', () => {
    const big = (d: { nodes: object[]; scenes: { nodes: number[] }[] }): void => { for (let i = 1; i <= 20_000; i++) d.scenes[0].nodes.push(d.nodes.push({ mesh: 0 }) - 1); };
    const files: [string, ArrayBuffer][] = [
      ['many parts', glb([{ name: 'x', shape: BODY }], {}, big)],
      ['a chain', glb([{ name: 'x', shape: BODY }], {}, (d) => { for (let i = 1; i < 30_000; i++) { d.nodes.push({}); d.nodes[i - 1].children = [i]; } })],
      ['no stride', glb([{ name: 'x', shape: BODY }], {}, (d) => { d.bufferViews[0].byteStride = 0; d.accessors[0].count = 4e9; })],
      ['a stride back', glb([{ name: 'x', shape: BODY }], {}, (d) => { d.bufferViews[0].byteStride = -12; })],
      ['past its view', glb([{ name: 'x', shape: BODY }], {}, (d) => { d.accessors[0].count += 1; })],
      ['no surface list', glb([{ name: 'x', shape: BODY }], {}, (d) => { delete d.meshes[0].primitives; })],
      ['no attributes', glb([{ name: 'x', shape: BODY }], {}, (d) => { delete d.meshes[0].primitives[0].attributes; })],
      ['a colour that is none', glb([{ name: 'x', shape: BODY, paint: 'P' }], { P: {} }, (d) => { d.materials[0].pbrMetallicRoughness.baseColorFactor = {}; })],
    ];
    for (const [what, file] of files) {
      const start = performance.now();
      let said: unknown;
      try { firstImport(file, REF, 'x.glb'); } catch (e) { said = e; }
      expect(said, what).toBeInstanceOf(Error);
      expect(said, `${what}: ${String(said)}`).not.toBeInstanceOf(TypeError);
      expect(said, `${what}: ${String(said)}`).not.toBeInstanceOf(RangeError);
      expect(performance.now() - start, what).toBeLessThan(2000);
    }
  });

  it('finds thousands of like parts again without running out of memory', () => {
    const bolt = block(0.01, 0.01, 0.01), many = (parent: string): ArrayBuffer => glb([{ name: parent, children: Array.from({ length: 4900 }, (_, i): Part => ({ name: `bolt_${i}`, at: [i % 70, 0, Math.floor(i / 70)], shape: bolt })) }]);
    let s = firstImport(many('Deck'), REF, 'x.glb');
    for (let i = 0; i < 4900; i += 100) s = setPart(s, partOf(s, `bolt_${i}`), { data: { i } });
    for (const parent of ['Deck', 'Floor']) {
      const start = performance.now(), plan = planReimport(s, many(parent));
      expect(plan.questions).toEqual([]);
      // The empty the bolts hang under holds nothing to know it by.
      expect(plan.parts.map((p) => p.what)).toEqual(parent === 'Deck' ? [] : ['added', 'gone']);
      for (const [id, set] of Object.entries(plan.setup.set.parts)) expect(plan.setup.parts[id].name).toBe(`bolt_${(set.data as { i: number }).i}`);
      expect(performance.now() - start).toBeLessThan(8000);
    }
    // All of them renamed and moved as well, and something set for each: questions, and nothing lost.
    for (const id of Object.keys(s.parts)) s.set.parts[id] = { data: { id } };
    const start = performance.now(), plan = planReimport(s, glb([{ name: 'Deck', children: Array.from({ length: 4900 }, (_, i): Part => ({ name: `nut_${i}`, at: [(i * 31) % 70, 3, Math.floor(i / 70)], shape: bolt })) }]));
    expect(performance.now() - start).toBeLessThan(20_000);
    expect(plan.setup.set).toEqual(s.set);
    const told = new Set([...plan.questions, ...plan.parts].map((q) => q.id));
    for (const [id, p] of Object.entries(plan.setup.parts)) if (p.gone) expect(told.has(id)).toBe(true);
  }, 60_000);

  it('starts from what another tab saved, and asks again when that raises a question', async () => {
    const project = await new ProjectStore(new MemoryProjectBackend(), { kinds: new ProjectKinds().with(modelSetupKind) }).create('Harbour'), bolt = ball([0.05, 0.05, 0.05]);
    const two = (a: string, b: string, y: number): ArrayBuffer => glb([{ name: 'Car', shape: BODY, children: [{ name: a, at: [0.3, y, 0], shape: bolt }, { name: b, at: [-0.3, y, 0], shape: bolt }] }]);
    const { id } = await importModel(project, 'b.glb', two('left', 'right', 0.5)), fuse = async (p: typeof project): Promise<unknown> => p.commit('Fuse', async (d) => {
      const s = await d.read(id) as ModelSetup;
      await d.write(id, setPart(s, partOf(s, 'left'), { data: { fuse: 1 } }));
    });
    // This page was never told. What the other set must not end up in a copy.
    await fuse((await project.store.open(project.id)).project);
    expect(await importModel(project, 'b.glb', two('A', 'B', -0.9))).toMatchObject({ saved: false, conflicts: [], plan: { questions: [{ name: 'left' }] } });
    await project.undo();
    const [asks] = await Promise.all([importModel(project, 'b.glb', two('A', 'B', -0.9)), fuse(project)]);
    // Whichever came first, what was set is there or asked about.
    const now = await project.read<ModelSetup>(id);
    expect(Object.values(now.set.parts)).toEqual([{ data: { fuse: 1 } }]);
    expect(asks.saved || asks.plan!.questions.length > 0).toBe(true);
    expect(Object.keys(project.manifest.documents)).toEqual([id]);
  });
});
