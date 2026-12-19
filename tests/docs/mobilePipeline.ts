import type { Scene, PerspectiveCamera } from 'three/webgpu';
import { GamePipeline } from 'fresnel-engine/webgpu';

export function createMobilePipeline(scene: Scene, camera: PerspectiveCamera) {
  return GamePipeline.create(scene, camera, {
    maxPixelRatioByTier: { phone: 1.2 },
  });
}
