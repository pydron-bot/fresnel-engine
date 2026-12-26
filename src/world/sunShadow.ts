/**
 * The sun's shadow box, fitted every frame to what the camera can see — 1:1 port of Original Curbside's
 * `render/sunShadow.ts` `fitShadowBox`.
 *
 * The camera looks down at a patch of ground, so one orthographic shadow box over that patch gives sharp shadows
 * with a modest map. The visible ground `(view ± VIEW_MARGIN) × [0, SHADOW_MAX_HEIGHT]` is projected into the
 * light's orthonormal basis (ax, ay, az); the box's half-sizes grow in `SIZE_STEP` m steps (so zooming doesn't
 * resize it every frame) and its centre is snapped to whole light-space shadow texels, so shadow edges stay still
 * instead of crawling as the camera moves. `GameSky.fitShadowView` drives a `DirectionalLight` with it.
 *
 * Fresnel (v6.6.2, `holdSize`): the size is held with hysteresis between steps (see {@link holdHalf}); `GameSky` also
 * turns the light in small fixed steps (`SHADOW_DIR_STEP`), so the texel grid holds still between them.
 */
import * as THREE from 'three/webgpu';

/** Tallest thing that casts or receives a shadow (12 m roofs + rooftop tanks), m. */
export const SHADOW_MAX_HEIGHT = 16;
/** Extra ground around the view, m (shadows of things just off-screen). */
export const SHADOW_VIEW_MARGIN = 3;
/** Box half-sizes grow in steps of this, m. */
export const SHADOW_SIZE_STEP = 6;
/** Room above the highest receiver for casters further up the light ray, m. */
export const SHADOW_CASTER_REACH = 60;

/** A ground rectangle (world x / z), m. */
export interface GroundRect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface ShadowBox {
  /** Where the light looks (the box centre) and where the light sits. */
  target: THREE.Vector3;
  position: THREE.Vector3;
  halfWidth: number;
  halfHeight: number;
  near: number;
  far: number;
  /** World-space size of one shadow texel, m (x, y of the light's view). */
  texelX: number;
  texelY: number;
}

export function createShadowBox(): ShadowBox {
  return { target: new THREE.Vector3(), position: new THREE.Vector3(), halfWidth: 1, halfHeight: 1, near: 1, far: 100, texelX: 1, texelY: 1 };
}

const UP = new THREE.Vector3(0, 1, 0);
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const p = new THREE.Vector3();

/**
 * Fit an orthographic shadow box over the ground rectangle `view` for a light shining from direction `toLight`
 * (unit vector toward the light), with a `mapSize`² shadow map. The box's light-space axes match what three.js uses
 * for a DirectionalLight (camera.lookAt with +Y up), so snapping lines up with the real shadow texels.
 */
export function fitShadowBox(view: GroundRect, toLight: THREE.Vector3, mapSize: number, out: ShadowBox, holdSize = false): ShadowBox {
  az.copy(toLight).normalize();
  ax.crossVectors(UP, az);
  if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0); // light straight overhead
  ax.normalize();
  ay.crossVectors(az, ax);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < 8; i++) {
    p.set(
      i & 1 ? view.maxX + SHADOW_VIEW_MARGIN : view.minX - SHADOW_VIEW_MARGIN,
      i & 4 ? SHADOW_MAX_HEIGHT : 0,
      i & 2 ? view.maxZ + SHADOW_VIEW_MARGIN : view.minZ - SHADOW_VIEW_MARGIN,
    );
    const x = p.dot(ax);
    const y = p.dot(ay);
    const z = p.dot(az);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  let halfWidth = Math.ceil((maxX - minX) / 2 / SHADOW_SIZE_STEP) * SHADOW_SIZE_STEP;
  let halfHeight = Math.ceil((maxY - minY) / 2 / SHADOW_SIZE_STEP) * SHADOW_SIZE_STEP;
  if (holdSize) {
    // Fresnel (v6.6.2): keep the last size until the view outgrows it or shrinks two steps under it, so a view
    // hovering at a step boundary (the lead camera at speed) doesn't flip the texel size, re-rasterising every shadow.
    halfWidth = holdHalf(out.halfWidth, halfWidth);
    halfHeight = holdHalf(out.halfHeight, halfHeight);
  }
  const texelX = (2 * halfWidth) / mapSize;
  const texelY = (2 * halfHeight) / mapSize;
  const cx = Math.round((minX + maxX) / 2 / texelX) * texelX;
  const cy = Math.round((minY + maxY) / 2 / texelY) * texelY;
  const cz = (minZ + maxZ) / 2;

  out.target.copy(ax).multiplyScalar(cx).addScaledVector(ay, cy).addScaledVector(az, cz);
  const lift = maxZ - cz + SHADOW_CASTER_REACH;
  out.position.copy(out.target).addScaledVector(az, lift);
  out.halfWidth = halfWidth;
  out.halfHeight = halfHeight;
  out.near = 1;
  out.far = lift + (cz - minZ) + 2;
  out.texelX = texelX;
  out.texelY = texelY;
  return out;
}

/** A held box half-size: `prev` while `need` is within (prev − 2 steps, prev], else `need`. */
export function holdHalf(prev: number, need: number): number {
  return need <= prev && need > prev - 2 * SHADOW_SIZE_STEP ? prev : need;
}

/**
 * Apply a fitted box to a DirectionalLight's shadow camera (its target and position, and the ortho bounds only when
 * they change: re-projecting costs nothing, but the bounds move in 6 m steps).
 */
export function applyShadowBox(light: THREE.DirectionalLight, box: ShadowBox): void {
  light.target.position.copy(box.target);
  light.position.copy(box.position);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
  const cam = light.shadow.camera;
  if (cam.right !== box.halfWidth || cam.top !== box.halfHeight || cam.far !== box.far || cam.near !== box.near) {
    cam.left = -box.halfWidth;
    cam.right = box.halfWidth;
    cam.bottom = -box.halfHeight;
    cam.top = box.halfHeight;
    cam.near = box.near;
    cam.far = box.far;
    cam.updateProjectionMatrix();
  }
}

const back = new THREE.Matrix4();
/**
 * Where a shadow box of a fixed size that goes with the camera is centred: `ahead` m from `eye` along the ground, the
 * way `forward` (a unit vector) looks, so that it covers more of what is seen and less of what is behind. Looking
 * straight down there is no way ahead, and the box stays under the camera. `light` turns the light's axes into the
 * world's. The centre goes by whole texels of `texel` m across the light, so shadows don't crawl however the box moves.
 */
export function shadowCentre(out: THREE.Vector3, eye: THREE.Vector3, forward: THREE.Vector3, ahead: number, light: THREE.Matrix4, texel: number): THREE.Vector3 {
  out.set(eye.x + forward.x * ahead, eye.y, eye.z + forward.z * ahead).applyMatrix4(back.copy(light).invert());
  out.x = Math.round(out.x / texel) * texel;
  out.y = Math.round(out.y / texel) * texel;
  return out.applyMatrix4(light);
}
