import { mergeRigidParts } from '../../../src/assets/humanoid';
import type { Mesh, MeshStandardMaterial, Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AssetLibrary } from '../../../src/assets/gltfLibrary';
import { extractGlbMetadata } from '../../../src/experimental/assetMetadata';
import { dims, skeleton } from './document';

/** Only bind the shared joints. Hands, hair and expression joints retain the local model's rest pose. */
export async function fitPreview(data: ArrayBuffer, curbside = false) {
  if (data.byteLength > 16 * 1024 * 1024) throw Error('Use a preview rig under 16 MiB.');
  extractGlbMetadata(data);
  const { scene: model } = await new GLTFLoader().parseAsync(data, '');
  const library = new AssetLibrary();
  library.register('reference', model);
  const dispose = () => {
    model.removeFromParent();
    library.dispose();
  };
  const joints = skeleton.bind(model);
  const hips = model.getObjectByName('hips');
  if (!hips || !(hips.position.y > 0) || joints.some((j) => !j)) {
    dispose();
    throw Error('Choose a GLB with Fresnel humanoid bone names.');
  }
  if (curbside) {
    const parts: Mesh[] = [];
    model.traverse((n) => {
      if (!(n as Mesh).isMesh) return;
      parts.push(n as Mesh);
      const material = (n as Mesh).material as MeshStandardMaterial;
      if (material.name.endsWith('_shirt')) material.color.setHex(0x0ea5e9);
      if (material.name.endsWith('_pants')) material.color.setHex(0x1e293b);
      if (material.name.endsWith('_shoes')) material.color.setHex(0xe2e8f0);
      const { lod, variant } = n.userData;
      if (lod === 1 || (typeof variant === 'number' && !(variant & 1))) n.visible = false;
    });
    mergeRigidParts(model);
    for (const p of parts) p.geometry.dispose();
  }
  let last: Object3D | undefined;
  let from: ReturnType<typeof skeleton.bind>;
  const scale = hips.position.y / dims.hipY;
  return {
    model,
    scale,
    dispose,
    pose(source: Object3D) {
      if (source !== last) {
        from = skeleton.bind(source);
        last = source;
      }
      for (const [i, bone] of joints.entries()) {
        const target = bone!,
          src = from[i]!;
        target.quaternion.copy(src.quaternion);
        if (target === hips || target.name === 'root')
          target.position.copy(src.position).multiplyScalar(scale);
      }
      model.updateMatrixWorld();
    },
  };
}
