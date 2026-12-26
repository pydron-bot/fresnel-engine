import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { DesignedTree } from '../src/experimental/trees/grow';
import { grove, treeMaps, type Plant } from '../src/experimental/trees/grove';
import { cut, picture } from '../src/experimental/trees/raster';
import { inSteps } from '../src/core/steps';

type Forest = ReturnType<typeof grove>;
const upright = DesignedTree.kinds.filter((k) => !/bush|cactus|pear|trellis/.test(k));
const at = (x: number, z: number): Plant => ({ x, y: 0, z, yaw: 0, scale: 1 });
const look = (camera: T.PerspectiveCamera, x: number, y: number, z: number) => {
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
};
/** The pictures of a grove with one design. */
const cards = (forest: Forest) => forest.group.children.at(-1) as T.InstancedMesh;
const fades = (mesh: T.InstancedMesh) =>
  Array.from({ length: mesh.count }, (_, i) => mesh.geometry.getAttribute('aDesignFade').getX(i));

for (const designs of [10, 20, 40])
  it('keeps ' + designs + ' designs beside a phone walker as meshes, within a third of the draws', () => {
    const maps = treeMaps();
    const trees = Array.from({ length: designs }, (_, i) =>
      DesignedTree.build({ preset: upright[i % upright.length], seed: i + 1 }),
    );
    // 240 trees, 5 m apart, all kinds mixed.
    const total = 240;
    const groups = trees.map((tree, j) => ({
      tree,
      plants: Array.from({ length: total / designs }, (_, i) => {
        const n = i * designs + j,
          q = (n * 67) % total;
        return at(((q % 15) - 7.5) * 5 + Math.sin(n * 7) * 1.6, -Math.floor(q / 15) * 5 + Math.cos(n * 3) * 1.5);
      }),
    }));
    const forest = grove(groups, maps),
      camera = new T.PerspectiveCamera(65, 0.5, 0.04, 400);
    const eye = new T.Vector3(),
      point = new T.Vector3();
    let meshes = 0;
    for (let frame = 0; frame < 100; frame++) {
      camera.position.set(Math.sin(frame * 0.05) * 4, 1.65, 6 - frame * 0.15);
      camera.rotation.set(0, Math.sin(frame * 0.03) * 0.6, 0);
      const { draws, triangles, counts } = forest.update(camera, 1, 1, 1);
      expect(draws).toBeLessThanOrEqual(60);
      expect(triangles).toBeLessThanOrEqual(59996);
      expect(counts.reduce((a, b) => a + b)).toBe(total);
      meshes += total - counts[3];
      camera.getWorldPosition(eye);
      const spare = 59996 - triangles;
      for (const [j, { tree }] of groups.entries()) {
        const far = forest.group.children[j * 4 + 3] as T.InstancedMesh;
        for (let k = 0; k < far.count; k++) {
          const m = far.instanceMatrix.array;
          point.set(m[k * 16 + 12], 1.65, m[k * 16 + 14]);
          const tall = (0.5 * camera.projectionMatrix.elements[5] * tree.shape.height) / point.distanceTo(eye);
          const seen = point.clone().project(camera);
          if (seen.z < 1 && Math.abs(seen.x) < 1 && tall > 0.25)
            expect(spare, 'a picture ' + Math.round(tall * 100) + '% of the screen high').toBeLessThan(10000);
        }
      }
    }
    expect(meshes / 100).toBeGreaterThan(20);
    forest.dispose();
    maps.dispose();
    for (const t of trees) t.dispose();
  });

it('does nothing for a still camera, sends only what it uses and keeps meshes for trees in view', () => {
  const tree = DesignedTree.build({ height: 6 }),
    maps = treeMaps();
  // Half of them stand behind the camera.
  const plants = Array.from({ length: 200 }, (_, i) => at((i % 10) * 6 - 27, i < 100 ? -8 - i : i - 92));
  const forest = grove([{ tree, plants }], maps),
    camera = new T.PerspectiveCamera(60, 0.5, 0.05, 400);
  forest.update(camera, 1, 1, 1);
  const first = forest.update(camera, 1, 1, 1);
  const drawn = (forest.group.children as T.InstancedMesh[]).filter((m) => m.visible);
  const versions = () => drawn.map((m) => [m.instanceMatrix.version, m.count]);
  const before = versions();
  for (const mesh of drawn) {
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: mesh.count * 16 }]);
    expect(mesh.count).toBeLessThan(mesh.instanceMatrix.count);
  }
  for (const mesh of drawn.slice(0, -1))
    for (let i = 0; i < mesh.count; i++) expect(mesh.instanceMatrix.array[i * 16 + 14]).toBeLessThan(0);
  for (let i = 0; i < 5; i++) expect(forest.update(camera, 1 / 60, 1, 1)).toEqual(first);
  expect(versions()).toEqual(before);
  camera.position.x = 0.1;
  forest.update(camera, 1 / 60, 1, 1);
  expect(versions()).not.toEqual(before);
  // A turn finds meshes at once, with no fade.
  camera.rotation.y = Math.PI;
  expect(forest.update(camera, 1 / 60, 1, 1).counts[3]).toBeLessThan(200);
  for (const mesh of forest.group.children as T.InstancedMesh[]) for (const f of fades(mesh)) expect(f).toBe(1);
  forest.dispose();
  tree.dispose();
  maps.dispose();
});

it('keeps bare crowns as meshes for longer where there are triangles for it', () => {
  for (const [tier, preset, winter] of [
    ['high', 'oak_medium', 2],
    ['high', 'pine_medium', 3],
    ['phone', 'oak_medium', 3],
  ] as const) {
    const tree = DesignedTree.build({ preset }, tier),
      maps = treeMaps(tier === 'high'),
      camera = new T.PerspectiveCamera(60);
    // A tenth of the screen high.
    look(camera, 0, tree.shape.height / 2, (0.5 * camera.projectionMatrix.elements[5] * tree.shape.height) / 0.1);
    const forest = grove([{ tree, plants: [at(0, 0)] }], maps);
    expect(forest.update(camera, 1, 0, 1).counts[3]).toBe(1);
    forest.update(camera, 1, 0, 3);
    expect(forest.update(camera, 1, 0, 3).counts.indexOf(1)).toBe(winter);
    forest.dispose();
    maps.dispose();
    tree.dispose();
  }
});

async function painted(preset: DesignedTree['shape']['recipe']['preset']) {
  const tree = DesignedTree.build({ preset }),
    maps = treeMaps(),
    forest = grove([{ tree, plants: [at(0, 0)] }], maps);
  // Taking the pictures needs no graphics device. Only the drawing afterwards does.
  const renderer = { compileAsync: async () => {}, render() {} } as unknown as T.WebGPURenderer;
  await forest.warm(renderer, new T.Scene(), new T.PerspectiveCamera());
  return { tree, maps, forest };
}
it('turns a distant picture with a fade from every side and never shows a gap', async () => {
  const { tree, maps, forest } = await painted('oak_medium');
  const camera = new T.PerspectiveCamera(65, 0.5, 0.05, 400);
  const views = new Set<number>();
  let fading = 0;
  for (let degree = 0; degree < 360; degree++) {
    look(camera, 60 * Math.sin((degree * Math.PI) / 180), 1.65, 60 * Math.cos((degree * Math.PI) / 180));
    const { triangles } = forest.update(camera, 1 / 60, 0, 1, 3);
    const mesh = cards(forest),
      weights = fades(mesh);
    expect(triangles).toBe(2 * mesh.count);
    const cell = mesh.geometry.getAttribute('aDesignCell');
    views.add(cell.getX(mesh.count - 1));
    if (weights.length === 2) {
      fading++;
      // The old view leaves exactly the pixels that the new one takes.
      expect(weights[0]).toBeCloseTo(-weights[1]);
      const gap = Math.abs(cell.getX(0) - cell.getX(1));
      expect([1, 7]).toContain(gap);
    } else expect(weights).toEqual([1]);
  }
  expect(views.size).toBe(8);
  // Eight changes of ten frames each.
  expect(fading).toBeGreaterThan(60);
  expect(fading).toBeLessThan(100);
  forest.dispose();
  maps.dispose();
  tree.dispose();
});
it('keeps the height and the foot of a distant tree while the camera rises over it', async () => {
  for (const preset of [
    'oak_medium',
    'pine_medium',
    'coconut_palm',
    'date_palm',
    'fan_palm',
    'weeping_willow',
  ] as const) {
    const { tree, maps, forest } = await painted(preset);
    const camera = new T.PerspectiveCamera(20, 1, 0.05, 900);
    const { min, max } = tree.lod[0].boundingBox!,
      middle = (min.y + max.y) / 2;
    const matrix = new T.Matrix4(),
      foot = new T.Vector3(),
      top = new T.Vector3();
    // The painted part of both pictures seen from this side, as parts of the card.
    camera.position.z = 150;
    forest.update(camera, 1, 0, 1, 3);
    // A palm now has three portrait views and fits the width to each bearing.
    const palm = preset.endsWith('_palm');
    const scale = cards(forest).instanceMatrix.array;
    // The initial camera is below the centre, so take the entire rotated
    // depth column. Its Z component alone foreshortens the bake window.
    const extent = Math.hypot(scale[8], scale[9], scale[10]);
    const rings = palm ? [0, 0.46, 0.92] : [0, 0.92];
    const seen = new Set<number>();
    const spans = rings.map((pitch) => {
      const { cover } = picture(
        64,
        tree.lod[0],
        0,
        extent,
        middle,
        maps.get(tree.shape),
        pitch,
        palm ? (scale[0] * 64) / 42 : undefined,
      );
      const lines = Array.from(cover.keys())
        .filter((i) => cover[i] >= cut)
        .map((i) => Math.floor(i / 64));
      return [Math.min(...lines) / 64 - 0.5, (Math.max(...lines) + 1) / 64 - 0.5];
    });
    let last: number | undefined;
    for (let pitch = 0; pitch < 1.1; pitch += 0.02) {
      camera.position.set(0, middle + 150 * Math.sin(pitch), 150 * Math.cos(pitch));
      camera.lookAt(0, middle, 0);
      forest.update(camera, 1, 0, 1, 3);
      const mesh = cards(forest);
      mesh.getMatrixAt(0, matrix);
      const ring = mesh.geometry.getAttribute('aDesignCell').getY(0);
      seen.add(ring);
      const span = spans[ring];
      foot.set(0, span[0], 0).applyMatrix4(matrix).project(camera);
      top.set(0, span[1], 0).applyMatrix4(matrix).project(camera);
      const height = top.y - foot.y;
      if (last) expect(Math.abs(height / last - 1), preset + ' at ' + pitch.toFixed(2)).toBeLessThan(0.03);
      last = height;
    }
    expect(seen.size).toBe(rings.length);
    forest.dispose();
    maps.dispose();
    tree.dispose();
  }
});

it('gives everything back only after compiling, when it is stopped while it warms', async () => {
  const tree = DesignedTree.build({}),
    maps = treeMaps(),
    forest = grove([{ tree, plants: [at(0, 0)] }], maps),
    scene = new T.Scene();
  scene.add(forest.group);
  const freed: string[] = [];
  const watch = (name: string, o: T.EventDispatcher<{ dispose: object }>) =>
    o.addEventListener('dispose', () => freed.push(name));
  const meshes = [...forest.group.children] as T.InstancedMesh[];
  for (const mesh of meshes) {
    watch('geometry', mesh.geometry as never);
    watch('material', mesh.material as never);
  }
  const { leaves } = maps.get(tree.shape);
  watch('leaves', leaves as never);
  let compiled!: () => void;
  const compiling = new Promise<void>((done) => (compiled = done));
  let drawn = 0;
  const renderer = { compileAsync: () => compiling, render: () => drawn++ } as unknown as T.WebGPURenderer;
  const warm = forest.warm(renderer, scene, new T.PerspectiveCamera());
  await new Promise((done) => setTimeout(done, 400));
  forest.dispose();
  tree.dispose();
  maps.dispose();
  expect(scene.children).toEqual([]);
  expect(freed).toEqual(['leaves']);
  // As WebGPU does: whatever is compiled is uploaded again.
  compiled();
  await warm;
  expect(drawn).toBe(0);
  expect(freed.filter((n) => n === 'geometry')).toHaveLength(4);
  expect(freed.filter((n) => n === 'material')).toHaveLength(4);
  expect(freed.filter((n) => n === 'leaves')).toHaveLength(2);
  forest.dispose();
  expect(freed).toHaveLength(10);
  await forest.warm(renderer, scene, new T.PerspectiveCamera());
  expect(drawn).toBe(0);
});

it('paints the same textures in steps as at once, and only once', async () => {
  const tree = DesignedTree.build({ preset: 'saguaro' }),
    stepped = treeMaps(),
    whole = treeMaps();
  let rests = 0;
  const a = await inSteps(stepped.steps(tree.shape), () => void rests++);
  const b = whole.get(tree.shape);
  expect(rests).toBeGreaterThan(20);
  for (const key of ['wood', 'normal', 'leaves'] as const)
    expect(Buffer.compare(Buffer.from(a[key].image.data!.buffer), Buffer.from(b[key].image.data!.buffer))).toBe(0);
  expect(stepped.get(tree.shape)).toBe(a);
  stepped.dispose();
  whole.dispose();
  tree.dispose();
});
