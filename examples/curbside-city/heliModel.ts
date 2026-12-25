/**
 * The police helicopter (`heli.glb`) in three draws instead of twenty-four: its parts come one mesh each, and none
 * moves but the two rotors. One material for all of it: paint and shine in the vertices, and for its lamps, which
 * lamp it is.
 */
import * as THREE from 'three/webgpu';
import { attribute, select, uniform } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** By their materials' names, in the order of {@link HelicopterLamps}. */
const LAMPS: readonly { material: string; glow: number }[] = [
  { material: 'searchlight', glow: 0xe0f2fe },
  { material: 'siren_blue', glow: 0x2563eb },
  { material: 'siren_red', glow: 0xef4444 },
];
export const HELI_ROTORS = ['heli_rotor_main', 'heli_rotor_tail'] as const;

/** How bright each lamp is: x the searchlight, y the blue strobe, z the red. */
export type HelicopterLamps = THREE.Vector3;

/** Repack `model` in place: its root and its rotors (by name, where they were) stay. */
export function packHelicopter(model: THREE.Object3D): HelicopterLamps {
  model.updateMatrixWorld(true);
  const rotors = HELI_ROTORS.map((name) => model.getObjectByName(name)).filter((o) => o !== undefined);
  const parts = new Map<THREE.Object3D, THREE.BufferGeometry[]>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let frame: THREE.Object3D = model;
    for (let p: THREE.Object3D | null = mesh; p && p !== model; p = p.parent) if (rotors.includes(p)) frame = p;
    const { name, color, roughness } = mesh.material as THREE.MeshStandardMaterial;
    const lamp = LAMPS.findIndex((l) => l.material === name);
    const glow = lamp < 0 ? new THREE.Color(0, 0, 0) : new THREE.Color(LAMPS[lamp].glow);
    const g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().copy(frame.matrixWorld).invert().multiply(mesh.matrixWorld));
    const all = (values: number[]) => new THREE.BufferAttribute(Float32Array.from({ length: g.getAttribute('position').count * values.length }, (_, i) => values[i % values.length]), values.length);
    g.setAttribute('color', all(color.toArray()));
    g.setAttribute('aGlow', all([...glow.toArray(), lamp]));
    g.setAttribute('aShine', all([roughness]));
    parts.set(frame, [...(parts.get(frame) ?? []), g]);
  });
  const lamps = new THREE.Vector3(3.2, 1, 1);
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, vertexColors: true, metalness: 0 });
  material.name = 'police-helicopter';
  const glow = attribute('aGlow', 'vec4') as N, level = uniform(lamps) as N;
  material.roughnessNode = attribute('aShine', 'float') as N;
  material.emissiveNode = glow.xyz.mul(select(glow.w.lessThan(0.5), level.x, select(glow.w.lessThan(1.5), level.y, level.z)));
  // (A rotor is a mesh itself, or a frame of some: either way it becomes a frame.)
  const frames = new Map<THREE.Object3D, THREE.Object3D>([[model, model]]);
  for (const r of rotors) {
    const f = new THREE.Group();
    f.name = r.name;
    new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(r.matrixWorld).decompose(f.position, f.quaternion, f.scale);
    frames.set(r, f);
  }
  model.clear();
  for (const f of frames.values()) if (f !== model) model.add(f);
  for (const [frame, geometries] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.name = 'police-helicopter';
    frames.get(frame)!.add(mesh);
  }
  return lamps;
}
