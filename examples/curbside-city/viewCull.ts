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

const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
const corner = new THREE.Vector2();

/**
 * The part of the ground the camera shows, as the box round where its four corners look, into `out`. Only corners that
 * look at ground within `range` m of `x`, `z` count: false when there are not enough of them, as with the horizon in view.
 */
export function groundInView(camera: THREE.Camera, x: number, z: number, range: number, out: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean {
  let hits = 0;
  out.minX = out.minZ = Infinity;
  out.maxX = out.maxZ = -Infinity;
  for (let i = 0; i < 4; i++) {
    ray.setFromCamera(corner.set(i % 2 ? 1 : -1, i < 2 ? -1 : 1), camera);
    if (!ray.ray.intersectPlane(ground, hit) || Math.hypot(hit.x - x, hit.z - z) >= range) continue;
    out.minX = Math.min(out.minX, hit.x);
    out.maxX = Math.max(out.maxX, hit.x);
    out.minZ = Math.min(out.minZ, hit.z);
    out.maxZ = Math.max(out.maxZ, hit.z);
    hits++;
  }
  // (It would keep the camera, and with it the whole town, after they have left it.)
  ray.camera = null as unknown as THREE.Camera;
  return hits >= 3;
}

/** A box round a place, into `out`. */
export function boxRound(x: number, z: number, wide: number, long: number, out: { minX: number; maxX: number; minZ: number; maxZ: number }): void {
  out.minX = x - wide;
  out.maxX = x + wide;
  out.minZ = z - long;
  out.maxZ = z + long;
}
