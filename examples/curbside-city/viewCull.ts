/** What a phone's frame leaves out because the camera can't see it. */
import * as THREE from 'three/webgpu';

/**
 * The small instanced batches round the player that the pipeline's instance culler draws by what is in view. By name,
 * as each must place its instances by their matrices alone (a batch whose shader moves them can't be tested).
 */
export const VIEW_CULLED =
  /^(StreetFronts |curbside-fracture-|fe-car-debris$|fresnel-debris$|flourish:(casings|ped-shadows)$|contactShadows$|held-weapons$|car-shadows$|driver-phones$|walkers-phones$|scene-(boxes|cones)$|dogs-|seagulls$|searchlight (bases|lamps)$|wildlife-|event-(?!spout$))/;

/** The triangles a coarser model must save in a frame to be worth its own draw. */
export const LOD_WORTH_A_DRAW = 1500;

const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();

/** The camera's view as it stands now, world space (one shared instance: use it before the next call). */
export function viewFrustum(camera: THREE.Camera): THREE.Frustum {
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const cam = camera as unknown as { coordinateSystem?: THREE.CoordinateSystem; reversedDepth?: boolean };
  return frustum.setFromProjectionMatrix(viewProjection, cam.coordinateSystem ?? THREE.WebGLCoordinateSystem, cam.reversedDepth ?? false);
}
