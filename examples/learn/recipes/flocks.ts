import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { gpu } from 'fresnel-engine';
import * as x from 'fresnel-engine/experimental';

/** Starlings over a roost, and a falcon that goes through them. */
export async function starlings() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const scene = new Scene(), camera = new PerspectiveCamera(50, 1, 0.1, 1000), falcon = new Vector3();
  camera.lookAt(0, 40, -120);
  const flock = new x.Flock({ renderer, count: 2000, home: { x: 0, y: 40, z: -120, r: 20 }, ground: () => 0 });
  scene.add(flock.mesh);
  await flock.warm(2);
  for (let i = 0; i < 30; i++) {
    flock.threat(0, falcon.set(30 - i * 2, 60 - i, -120), 20);
    flock.update(1 / 30);
    renderer.render(scene, camera);
  }
  const result = { birds: flock.count, onChip: flock.onChip };
  flock.dispose();
  renderer.dispose();
  return result;
}

/** They come down to a wire, a place for each of forty, and up again after a bang. */
export async function settleOnWire() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const wire = Float32Array.from({ length: 40 * 3 }, (_, i) => [(i / 3) * 0.2, 8, 0][i % 3]);
  const flock = new x.Flock({ renderer, count: 400, home: { x: 0, y: 20, z: 0, r: 8 }, ground: () => 0 });
  flock.settle(wire);
  await flock.warm(20);
  const settled = flock.settling;
  flock.flyUp();
  flock.scare({ x: 4, y: 8, z: 0 });
  await flock.warm(1);
  flock.dispose();
  renderer.dispose();
  return { settled, up: !flock.settling };
}
