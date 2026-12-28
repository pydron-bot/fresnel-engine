import * as T from 'three/webgpu';
import type { Layout } from './document';

/** One sea mesh and a camera-local shower. Both stay out of picking and navigation. */
export function weather(scene: T.Scene, doc: Layout) {
  const wet = 'tiles' in doc && doc.sea === true,
    storm = 'tiles' in doc && doc.storm === true;
  const dusk = doc.evening === true;
  if (!wet && !storm && !dusk) return;
  const sky = scene.background,
    fog = scene.fog;
  const lights = scene.children
    .filter((o): o is T.Light => o instanceof T.Light)
    .map((o) => [o, o.intensity] as const);
  if (storm) {
    scene.background = new T.Color('#475a70');
    scene.fog = new T.FogExp2(0x516578, 0.026);
    for (const [o, i] of lights) o.intensity = i * (o instanceof T.DirectionalLight ? 0.44 : 0.86);
  }
  if (dusk) {
    scene.background = new T.Color(storm ? '#1a263e' : '#43537a');
    scene.fog = new T.FogExp2(storm ? 0x243550 : 0x536385, storm ? 0.026 : 0.0015);
    for (const [o, i] of lights) o.intensity = i * (o instanceof T.DirectionalLight ? 0.21 : 0.38);
  }
  const sea = wet
    ? new T.Mesh(
        new T.PlaneGeometry(220, 220, 100, 100).rotateX(-Math.PI / 2),
        new T.MeshStandardMaterial({ color: storm ? 0x28546a : 0x167f92, roughness: 0.38, flatShading: true }),
      )
    : undefined;
  const rain = storm
    ? new T.LineSegments(
        new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(new Float32Array(6 * 680), 3)),
        new T.LineBasicMaterial({ color: 0xc5e8ff, transparent: true, opacity: 0.42, depthWrite: false }),
      )
    : undefined;
  if (sea) scene.add(sea);
  if (rain) {
    rain.frustumCulled = false;
    scene.add(rain);
  }
  let last = -1;
  return {
    update(camera: T.Camera, time: number) {
      if (sea) {
        sea.position.set(Math.round(camera.position.x / 22) * 22, 0, Math.round(camera.position.z / 22) * 22);
        if (time !== last) {
          const p = sea.geometry.getAttribute('position');
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i) + sea.position.x,
              z = p.getZ(i) + sea.position.z;
            p.setY(
              i,
              (storm ? 0.14 : 0.045) *
                (Math.sin(x * 0.55 + z * 1.1 + time * 2.9) + 0.6 * Math.sin(x * 0.88 - time * 1.6)),
            );
          }
          p.needsUpdate = true;
        }
      }
      if (rain) {
        rain.position.copy(camera.position);
        const p = rain.geometry.getAttribute('position');
        for (let i = 0; i < p.count / 2; i++) {
          const x = ((i * 7.381 + time * 5) % 18) - 9,
            y = 6 - ((i * 1.713 + time * 14) % 12),
            z = ((i * 3.419) % 18) - 9;
          p.setXYZ(i * 2, x, y, z);
          p.setXYZ(i * 2 + 1, x + 0.08, y - 0.23, z);
        }
        p.needsUpdate = true;
      }
      last = time;
    },
    dispose() {
      for (const o of [rain, sea])
        if (o) {
          o.removeFromParent();
          o.geometry.dispose();
          o.material.dispose();
          (o as T.Object3D & { dispose?: () => void }).dispose?.();
        }
      for (const [o, i] of lights) o.intensity = i;
      scene.background = sky;
      scene.fog = fog;
    },
  };
}
