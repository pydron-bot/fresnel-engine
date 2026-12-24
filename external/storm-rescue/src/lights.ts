/** Light you can see in the air: the lighthouse's beam and the boat's searchlight. */
import * as THREE from 'three/webgpu';
import { cameraPosition, float, normalLocal, positionLocal, positionViewDirection, positionWorld, smoothstep, transformNormalToView, uniform, vec4 } from 'three/tsl';
import { NO_DEPTH } from 'fresnel-engine/webgpu';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A cone along +z from its tip, brightest along the middle and gone before it ends. `level` is a uniform. */
export function lightCone(length: number, tip: number, end: number, color: THREE.Color, level: { value: number }): THREE.Mesh {
  const g = new THREE.CylinderGeometry(end, tip, length, 20, 1, true);
  g.translate(0, length / 2, 0);
  g.rotateX(Math.PI / 2);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  m.name = 'light cone';
  m.lights = false;
  m.fog = false;
  const along: N = positionLocal.z.div(length);
  const facing: N = transformNormalToView(normalLocal).dot(positionViewDirection).abs();
  // Fade where the camera is inside it, so the cone's wall never fills the screen.
  const near: N = smoothstep(4, 50, positionWorld.distance(cameraPosition));
  const a: N = facing.pow(2.2).mul(float(1).sub(along).clamp(0, 1).pow(1.7)).mul(smoothstep(0, 0.012, along)).mul(level as N).mul(near);
  m.colorNode = vec4(uniform(color) as N, 1).mul(a) as N;
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'light cone';
  mesh.frustumCulled = false;
  mesh.layers.set(NO_DEPTH);
  return mesh;
}
