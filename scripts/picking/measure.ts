import { pickIndex, EditorRaycaster } from '../../tools/editor/picking';
import * as T from 'three/webgpu';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { sampleWorld } from '../../tools/editor/worldSamples';
import { ModelCatalog } from '../../tools/editor/models';
import { WorldView } from '../../tools/editor/worldView';
import { placement } from '../../tools/editor/surfacePlacement';
import { snapSurface } from '../../tools/editor/surfaceSnap';
import { Ground } from '../../tools/editor/ground';
import { flatPatch, stamp } from '../../src/experimental/landscape';
import { box } from '../../src/experimental/scene';

// A relief imported as one GLB. 100 x 50, 250 x 200 or 500 x 500 quads.
async function relief(triangles: number) {
  const columns = triangles === 10_000 ? 100 : triangles === 100_000 ? 250 : 500;
  const g = new T.PlaneGeometry(28, 28, columns, triangles / (2 * columns)).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i);
    p.setY(i, 4 + 0.3 * Math.sin(x * 0.97) * Math.cos(z * 1.3) + 0.08 * Math.sin(x * 5 + z * 0.6));
  }
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, new T.MeshStandardMaterial());
  const binary = (await new GLTFExporter().parseAsync(mesh, { binary: true })) as ArrayBuffer;
  g.dispose();
  mesh.material.dispose();
  return binary;
}
const samples = 60;
function measureCalls(call: (i: number) => void) {
  const ms: number[] = [];
  let limits = 0;
  for (let i = -8; i < samples; i++) {
    const before = performance.now();
    try {
      call(i);
    } catch (e) {
      if (!String(e).includes('Surface search limit reached.')) throw e;
      if (i >= 0) limits++;
    }
    if (i >= 0) ms.push(performance.now() - before);
  }
  ms.sort((a, b) => a - b);
  return { median: +((ms[29] + ms[30]) / 2).toFixed(3), p95: +ms[56].toFixed(3), limits };
}
export async function measure(triangles: number) {
  const models = new ModelCatalog(),
    view = new WorldView(models);
  const { tiles } = sampleWorld();
  const home = tiles.find((t) => !t.x && !t.z)!;
  const marker = home.nodes.find((n) => n.id === 'marker-post')!;
  const aim = home.nodes.find((n) => n.prop)!;
  let bytes = 0;
  if (triangles) {
    const data = await relief(triangles);
    bytes = data.byteLength;
    await models.add('relief', { name: 'relief.glb', data });
    const n = box('relief');
    n.model = 'relief';
    home.nodes.push(n);
    marker.position = [0, 4.75, 0]; // its foot starts on the centre of the imported relief
  }
  for (const t of tiles) view.show(t);
  view.root.updateMatrixWorld(true);
  const ray = new EditorRaycaster();
  function aimRay(i: number) {
    const x = triangles ? 10 * Math.sin(i * 0.4) : aim.position[0] + Math.sin(i) * 0.08;
    const z = triangles ? 9 * Math.cos(i * 0.31) : aim.position[2] + Math.cos(i) * 0.08;
    ray.set(new T.Vector3(x, 15, z), new T.Vector3(0, -1, 0));
  }
  const click = (i: number) => {
    aimRay(i);
    const hit = view.pick(ray);
    if (!hit || (triangles && hit !== 'relief')) throw Error('Unexpected click ' + hit);
  };
  const drag = (i: number) => {
    const { index, bodies } = placement(view.surfaceItems(), view.terrainMeshes(), ['marker-post']);
    // First solved position of a Lean drag, including the initial support check.
    aimRay(i);
    const { poses } = snapSurface(index, { bodies, ray: ray.ray, lean: true });
    if (!poses.length || (triangles && poses[0].support !== 'relief')) throw Error('Unexpected support');
  };
  const ground = new Ground(new T.Scene()),
    patch = flatPatch();
  ground.sync(patch);
  const brush = (i: number) => {
    // Four dabs in a short straight stroke. The brush deliberately targets only terrain.
    for (let j = 0; j < 4; j++) {
      ray.set(new T.Vector3(j * 0.3, 15, Math.sin(i) * 5), new T.Vector3(0, -1, 0));
      const p = ray.intersectObject(ground.terrain.mesh, false)[0]!.point;
      stamp(patch, 'raise', p.x, p.z, 2, 0.1);
      ground.sync(patch);
    }
  };
  const first = performance.now();
  click(0);
  const firstClick = performance.now() - first;
  const start = performance.now();
  let tick = performance.now(),
    pause = 0;
  const probe = setInterval(() => {
    const t = performance.now();
    pause = Math.max(pause, t - tick);
    tick = t;
  }, 4);
  await pickIndex().ready();
  clearInterval(probe);
  pause = Math.max(pause, performance.now() - tick);
  if (triangles) {
    const item = view.object('relief')!;
    let built = 0;
    item.traverse((o) => {
      if ((o as T.Mesh).isMesh && pickIndex().get((o as T.Mesh).geometry)) built++;
    });
    if (built !== 1) throw Error('No worker index for the imported GLB.');
  }
  const result = {
    backgroundMs: Math.round(performance.now() - start),
    maxInterval: +pause.toFixed(2),
    triangles,
    bytes,
    samples,
    firstClick,
    click: measureCalls(click),
    drag: measureCalls(drag),
    brush: measureCalls(brush),
  };
  if (result.drag.limits) throw Error('Surface refused the indexed relief.');
  view.dispose();
  ground.dispose();
  models.dispose();
  return result;
}
