import * as T from 'three/webgpu';
import { DirectorStage } from './stage';
import type { DirectorSequence } from '../../../src/experimental/directorSequence';
import type { MapFile } from '../../curbside-city/workshop/mapFile';

/** Flat street and lot blocking pass. One draw for all streets and buildings. */
export async function createPreview(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
  });
  await renderer.init();
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(45, 1, 0.08, 450);
  const stage = new DirectorStage(scene, camera);
  scene.background = new T.Color(0xaecfe2);
  scene.fog = new T.FogExp2(0xaecfe2, 0.013);
  const sun = new T.DirectionalLight(0xffe6ba, 2.4);
  sun.position.set(-6, 9, 5);
  scene.add(sun, new T.HemisphereLight(0xe8f7ff, 0xdfc3b7, 1.8));
  const cube = new T.BoxGeometry(),
    concrete = new T.MeshStandardMaterial({ roughness: 1 });
  let previous: MapFile | undefined, blocks: T.InstancedMesh | undefined;
  function build(map: MapFile) {
    if (blocks) {
      scene.remove(blocks);
      blocks.dispose();
    }
    const count = map.lots.length + 1 + map.roads.edges.reduce((a, e) => a + 1 + (e.via?.length ?? 0), 0);
    const b = (blocks = new T.InstancedMesh(cube, concrete, count));
    let i = 0;
    const add = (x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, color: number) => {
      const temp = new T.Object3D();
      temp.position.set(x, y, z);
      temp.scale.set(w, h, d);
      temp.rotation.y = yaw;
      temp.updateMatrix();
      b.setMatrixAt(i, temp.matrix);
      b.setColorAt(i++, new T.Color(color));
    };
    add(0, -0.53, 0, 5000, 1, 5000, 0, 0x789c84);
    const nodes = new Map(map.roads.nodes.map((n) => [n.id, n]));
    for (const edge of map.roads.edges) {
      let a = nodes.get(edge.a)!;
      for (const p of [...(edge.via ?? []).map(([x, z]) => ({ x, z })), nodes.get(edge.b)!]) {
        const dx = p.x - a.x,
          dz = p.z - a.z;
        add(
          (p.x + a.x) / 2,
          -0.05,
          (p.z + a.z) / 2,
          edge.width,
          0.1,
          Math.hypot(dx, dz) + 0.1,
          Math.atan2(dx, dz),
          0x535f71,
        );
        a = { ...a, x: p.x, z: p.z };
      }
    }
    for (const l of map.lots)
      add(l.x, l.h / 2, l.z, l.w, l.h, l.d, l.rot, l.kind === 'shop' ? 0xcf927e : 0x9caec1);
    scene.add(b);
    previous = map;
  }
  return (map: MapFile, sequence: DirectorSequence, seconds: number) => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    if (previous !== map) build(map);
    const ratio = Math.min(devicePixelRatio, 1.5);
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false);
    camera.aspect = w / h;
    stage.show(sequence, seconds, () => 0);
    renderer.render(scene, camera);
  };
}
