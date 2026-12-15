/**
 * `src/render/seeThrough.ts` — Standalone 1:1 port of Curbside's 4×4 Bayer dithered building &
 * canopy see-through occlusion (`seeThrough.ts` + `shaderLib.ts:76-81, 129-181`).
 *
 * Cuts a soft-edged dithered cylinder between the player and the camera above `SEE_THROUGH_STUB`
 * (0.9 m) so building footprints stay visible while occluded players/cars remain readable.
 */
import * as THREE from 'three/webgpu';
import { cameraPosition, dot, float, floor, Fn, length, mod, normalize, positionWorld, screenCoordinate, smoothstep, uniform } from 'three/tsl';

export const SEE_THROUGH_STUB = 0.9;
export const SEE_THROUGH_RADIUS_PER_METRE = 0.16;
export const SEE_THROUGH_MIN_RADIUS = 5;
export const SEE_THROUGH_MAX_RADIUS = 14;
export const SEE_THROUGH_AIM_FOOT = 1;
export const SEE_THROUGH_AIM_CAR = 0.9;

/** Exact 4×4 Bayer threshold matrix (0..15) matching `shaderLib.ts` `ubSeeThroughCut`. */
export const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function ss(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 1:1 cylinder cut radius from camera-to-player distance and vehicle reach (`seeThrough.ts`). */
export function seeThroughRadius(eyeDistance: number, reach = 0): number {
  return Math.min(
    SEE_THROUGH_MAX_RADIUS,
    Math.max(SEE_THROUGH_MIN_RADIUS, eyeDistance * SEE_THROUGH_RADIUS_PER_METRE) + Math.max(0, reach - 2) * 0.5,
  );
}

/** 1:1 forest canopy dither radius (`look.ts:70-73`). */
export function canopyCutRadius(driving: boolean, speedMs = 0): number {
  return driving ? 10 + Math.min(4, speedMs / 6) : 7;
}

/** CPU reference of `ubSeeThroughK(p)` (`shaderLib.ts:132-141`). */
export function evalSeeThroughKCpu(
  px: number,
  py: number,
  pz: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  radius: number,
  camX: number,
  camY: number,
  camZ: number,
): number {
  if (radius <= 0) return 0;
  let dirX = camX - targetX;
  let dirY = camY - targetY;
  let dirZ = camZ - targetZ;
  const dirLen = Math.hypot(dirX, dirY, dirZ);
  if (dirLen < 1e-8) return 0;
  dirX /= dirLen;
  dirY /= dirLen;
  dirZ /= dirLen;

  const dx = px - targetX;
  const dy = py - targetY;
  const dz = pz - targetZ;
  const t = dx * dirX + dy * dirY + dz * dirZ;
  const perp = Math.hypot(dx - dirX * t, dy - dirY * t, dz - dirZ * t);
  return (1 - ss(radius * 0.65, radius, perp)) * ss(0.3, 1.5, t) * ss(SEE_THROUGH_STUB, SEE_THROUGH_STUB + 0.6, py);
}

/** CPU reference of 4×4 Bayer discard test (`k * 16 > BAYER_4X4[(y&3)*4 + (x&3)] + 0.5`). */
export function bayerDiscardCpu(k: number, fragX: number, fragY: number): boolean {
  const qx = Math.floor(fragX) & 3;
  const qy = Math.floor(fragY) & 3;
  return k * 16.0 > BAYER_4X4[qy * 4 + qx] + 0.5;
}

export interface SeeThroughUniforms {
  /** `(targetX, aimY, targetZ, radius)` — `w <= 0` disables the cut. */
  readonly uSeeThrough: ReturnType<typeof uniform<'vec4'>>;
  /** Update from player & camera state (sets `w = 0` when disabled). */
  update(enabled: boolean, playerPos: THREE.Vector3, cameraPos: THREE.Vector3, driving: boolean, reach?: number): void;
}

export function createSeeThroughUniforms(): SeeThroughUniforms {
  const uSeeThrough = uniform(new THREE.Vector4(0, 0, 0, 0));
  return {
    uSeeThrough,
    update(enabled, playerPos, cameraPos, driving, reach = 0) {
      if (!enabled) {
        uSeeThrough.value.w = 0;
        return;
      }
      const aimY = driving ? SEE_THROUGH_AIM_CAR : SEE_THROUGH_AIM_FOOT;
      const dist = Math.hypot(cameraPos.x - playerPos.x, cameraPos.y - aimY, cameraPos.z - playerPos.z);
      uSeeThrough.value.set(playerPos.x, aimY, playerPos.z, seeThroughRadius(dist, driving ? reach : 0));
    },
  };
}

/**
 * TSL node returning `0` (discard) or `1` (keep) using the exact 1:1 4×4 Bayer matrix and cylinder cut.
 * Attach to any building/prop `MeshStandardNodeMaterial` via `mat.alphaTest = 0.5; mat.opacityNode = seeThroughAlphaNode(u);`.
 */
export function seeThroughAlphaNode(u: SeeThroughUniforms) {
  return Fn(() => {
    const r = u.uSeeThrough.w;
    const dir = normalize(cameraPosition.sub(u.uSeeThrough.xyz));
    const d = positionWorld.sub(u.uSeeThrough.xyz);
    const t = dot(d, dir);
    const perp = length(d.sub(dir.mul(t)));
    const k = float(1.0)
      .sub(smoothstep(r.mul(0.65), r, perp))
      .mul(smoothstep(0.3, 1.5, t))
      .mul(smoothstep(SEE_THROUGH_STUB, SEE_THROUGH_STUB + 0.6, positionWorld.y))
      .mul(r.greaterThan(0.0).toFloat());

    // Analytic 4×4 Bayer threshold in [0..15] (exact match to BAYER_4X4 lookup table):
    // bit-interleaved XOR of (x, y) mod 4: b0 = (x&1)^((y&1)), b1 = y&1, b2 = ((x>>1)&1)^((y>>1)&1), b3 = (y>>1)&1
    const qx = mod(floor(screenCoordinate.x), 4.0);
    const qy = mod(floor(screenCoordinate.y), 4.0);
    const x0 = mod(qx, 2.0);
    const x1 = floor(qx.mul(0.5));
    const y0 = mod(qy, 2.0);
    const y1 = floor(qy.mul(0.5));
    const xor0 = x0.sub(y0).abs();
    const xor1 = x1.sub(y1).abs();
    const bayer = xor0.mul(8.0).add(y0.mul(4.0)).add(xor1.mul(2.0)).add(y1);
    const cut = k.mul(16.0).greaterThan(bayer.add(0.5));
    return cut.select(float(0.0), float(1.0));
  })();
}
