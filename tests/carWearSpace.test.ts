/**
 * 6.5.1: car rust / grime / dents must be keyed to the car's own geometry, not `positionLocal`: on an InstancedMesh
 * (traffic, civic fleets) three r186 assigns the instance transform to `positionLocal`, so a pattern read from it
 * stays fixed in the world and slides over a moving car.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { materialEmissive, materialMetalness, materialRoughness, normalView, uniform, vec4 } from 'three/tsl';
import { applyCarWear } from '../src/assets/carWear';

type AnyNode = { traverse(cb: (n: AnyNode) => void): void; type?: string; name?: string; _attributeName?: string };

/** Which position flavours a node graph reads. */
function positionsRead(root: unknown): { local: boolean; geometry: boolean } {
  const out = { local: false, geometry: false };
  (root as AnyNode).traverse((n) => {
    if (n.type === 'VaryingNode' && n.name === 'positionLocal') out.local = true;
    else if (n.type === 'AttributeNode' && n._attributeName === 'position') out.geometry = true;
  });
  return out;
}

describe('car wear space', () => {
  it('reads the wear pattern and dent noise from positionGeometry, never the instance-transformed positionLocal', () => {
    const mat = {
      colorNode: vec4(1, 1, 1, 1),
      roughnessNode: materialRoughness,
      metalnessNode: materialMetalness,
      emissiveNode: materialEmissive,
      normalNode: normalView,
    };
    applyCarWear(mat, uniform(new THREE.Vector4(0.8, 0.6, 0.3, 0)), false);
    const colour = positionsRead(mat.colorNode);
    const normal = positionsRead(mat.normalNode);
    expect(colour.geometry).toBe(true);
    expect(normal.geometry).toBe(true);
    expect(colour.local).toBe(false);
    expect(normal.local).toBe(false);
  });
});
