import * as THREE from 'three/webgpu';
import type { NightCircuit } from './nightCircuit';

/** One draw, no collision body or traffic slot. */
export function nightGhost(scene: THREE.Scene, heightAt: (x: number, z: number) => number) {
  const geometry: number[] = [];
  const sections = [
    [-2.25, 0.93, 0.23, 0.81],
    [-1.85, 0.97, 0.19, 0.89],
    [-1.26, 0.98, 0.19, 0.87],
    [-0.68, 0.78, 0.19, 1.26],
    [0.35, 0.75, 0.19, 1.22],
    [1.19, 0.94, 0.2, 0.78],
    [2.12, 0.91, 0.29, 0.61],
  ];
  for (const [i, [z, w, floor, top]] of sections.entries()) {
    for (const s of [-1, 1]) {
      if (i) {
        const [pz, pw, pfloor, ptop] = sections[i - 1];
        geometry.push(s * pw, ptop, pz, s * w, top, z);
        geometry.push(s * 0.94, pfloor, pz, s * 0.94, floor, z);
        geometry.push(s * 0.98, 0.62, pz, s * 0.98, 0.62, z);
      }
      if (i === 0 || i === sections.length - 1 || i === 3 || i === 4)
        geometry.push(s * 0.94, floor, z, s * w, top, z);
    }
    geometry.push(-w, top, z, w, top, z);
    if (i === 0 || i === sections.length - 1) geometry.push(-0.94, floor, z, 0.94, floor, z);
  }
  for (const x of [-0.95, 0.95])
    for (const z of [-1.4, 1.4]) {
      for (let i = 0; i < 12; i++)
        for (const j of [i, i + 1]) {
          const a = (j * Math.PI) / 6;
          geometry.push(x, 0.35 + Math.sin(a) * 0.34, z + Math.cos(a) * 0.34);
        }
    }
  const mesh = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(geometry, 3)),
    new THREE.LineBasicMaterial({
      color: 0x79faff,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  mesh.visible = false;
  mesh.name = 'After Hours · personal best';
  scene.add(mesh);
  const pose = { x: 0, z: 0, yaw: 0 };
  return (run: NightCircuit, x: number, z: number) => {
    mesh.visible = run.phase === 'drive' && run.best.sample(run.elapsed, pose);
    if (!mesh.visible) return;
    const separation = Math.hypot(x - pose.x, z - pose.z);
    mesh.visible = separation > 3 && separation < 160;
    if (!mesh.visible) return;
    mesh.material.opacity = Math.min(0.84, (separation - 3) * 0.33);
    mesh.position.set(pose.x, heightAt(pose.x, pose.z) + 0.07, pose.z);
    mesh.rotation.y = pose.yaw;
  };
}
