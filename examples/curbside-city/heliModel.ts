/**
 * The police helicopter (`heli.glb`) in eight draws instead of twenty-four. Its parts come one mesh each; none moves
 * but the two rotors, and only the searchlight and the strobes need a material of their own (they glow). The rest is
 * plain paint, so what shines alike becomes one mesh with the paint in its vertices.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const GLOW = ['searchlight', 'siren_blue', 'siren_red'];
export const HELI_ROTORS = ['heli_rotor_main', 'heli_rotor_tail'] as const;

/** Repack `model` in place: its root, its rotors (by name, where they were) and what each looks like stay. */
export function packHelicopter(model: THREE.Object3D): void {
  model.updateMatrixWorld(true);
  const rotors = HELI_ROTORS.map((name) => model.getObjectByName(name)).filter((o) => o !== undefined);
  const parts = new Map<THREE.Object3D, Map<string, { geometries: THREE.BufferGeometry[]; material: THREE.MeshStandardMaterial }>>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let frame: THREE.Object3D = model;
    for (let p: THREE.Object3D | null = mesh; p && p !== model; p = p.parent) if (rotors.includes(p)) frame = p;
    const source = mesh.material as THREE.MeshStandardMaterial;
    const g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().copy(frame.matrixWorld).invert().multiply(mesh.matrixWorld));
    const glows = GLOW.includes(source.name), { r, g: green, b } = source.color;
    if (!glows) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).map((_, i) => [r, green, b][i % 3]), 3));
    const key = glows ? source.name : `${source.roughness} ${source.metalness}`;
    const alike = parts.get(frame) ?? parts.set(frame, new Map()).get(frame)!;
    let of = alike.get(key);
    if (!of) {
      const material = source.clone();
      if (!glows) {
        material.color.set(0xffffff);
        material.vertexColors = true;
      }
      alike.set(key, (of = { geometries: [], material }));
    }
    of.geometries.push(g);
  });
  // (A rotor of one part is a mesh itself: it becomes a frame like the others.)
  const frames = rotors.map((r) => {
    const f = new THREE.Group();
    f.name = r.name;
    new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(r.matrixWorld).decompose(f.position, f.quaternion, f.scale);
    return [r, f] as const;
  });
  model.clear();
  for (const [, f] of frames) model.add(f);
  for (const [frame, alike] of parts) {
    const into = frames.find(([r]) => r === frame)?.[1] ?? model;
    for (const { geometries, material } of alike.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
      mesh.name = `heli: ${material.name}`;
      into.add(mesh);
    }
  }
}
