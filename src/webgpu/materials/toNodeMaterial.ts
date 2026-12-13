/**
 * Classic → node material conversion for assets loaded as classic materials (e.g. what `GLTFLoader` returns).
 *
 * `WebGPURenderer` converts classic materials on the fly, but only node materials accept `shaderfx` features
 * (flash lights, print cut, cloud shadows …). {@link toNodeMaterial} makes the node-material twin of a classic mesh
 * material up front: every property the classic class defines (colour, maps, PBR scalars, flags, `name`, `userData`)
 * is carried over with that class's own `copy`. Node materials are cloned (with their features).
 */
import * as THREE from 'three/webgpu';
import { cloneFeatures } from '../core/shaderfx';

type Classic = THREE.Material & { copy(src: THREE.Material): THREE.Material };

/** Classic material type → [node material class, classic class whose `copy` carries the properties]. */
const TWINS: Record<string, [new () => THREE.NodeMaterial, { prototype: Classic }]> = {
  MeshPhysicalMaterial: [THREE.MeshPhysicalNodeMaterial, THREE.MeshPhysicalMaterial as unknown as { prototype: Classic }],
  MeshStandardMaterial: [THREE.MeshStandardNodeMaterial, THREE.MeshStandardMaterial as unknown as { prototype: Classic }],
  MeshLambertMaterial: [THREE.MeshLambertNodeMaterial, THREE.MeshLambertMaterial as unknown as { prototype: Classic }],
  MeshPhongMaterial: [THREE.MeshPhongNodeMaterial, THREE.MeshPhongMaterial as unknown as { prototype: Classic }],
  MeshBasicMaterial: [THREE.MeshBasicNodeMaterial, THREE.MeshBasicMaterial as unknown as { prototype: Classic }],
  MeshToonMaterial: [THREE.MeshToonNodeMaterial, THREE.MeshToonMaterial as unknown as { prototype: Classic }],
};

/** Whether {@link toNodeMaterial} knows a node twin for `material` (node materials always qualify). */
export function hasNodeTwin(material: THREE.Material): boolean {
  return (material as { isNodeMaterial?: boolean }).isNodeMaterial === true || material.type in TWINS;
}

/**
 * A node material equivalent of `src`: node materials are cloned (keeping their `shaderfx` features); classic mesh
 * materials (standard, physical, lambert, phong, basic, toon) become their node twin with every property copied.
 * Other materials (lines, points, shader materials) are returned as a plain `clone()`.
 */
export function toNodeMaterial<T extends THREE.Material = THREE.NodeMaterial>(src: THREE.Material): T {
  if ((src as { isNodeMaterial?: boolean }).isNodeMaterial) {
    const c = src.clone();
    cloneFeatures(src, c);
    return c as T;
  }
  const twin = TWINS[src.type];
  if (!twin) return src.clone() as T;
  const m = new twin[0]();
  twin[1].prototype.copy.call(m as unknown as Classic, src);
  return m as unknown as T;
}
