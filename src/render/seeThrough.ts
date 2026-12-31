/**
 * `src/render/seeThrough.ts` — Standalone 1:1 port of Curbside's 4×4 Bayer dithered building &
 * canopy see-through occlusion (`seeThrough.ts` + `shaderLib.ts:76-81, 129-181`).
 *
 * Cuts a soft-edged dithered cylinder between the player and the camera above `SEE_THROUGH_STUB`
 * (0.9 m) so building footprints stay visible while occluded players/cars remain readable.
 */
import { idOf } from '../webgpu/core/twinShape';
import * as THREE from 'three/webgpu';
import {
  bool, cameraPosition, Discard, distance, dot, float, floor, Fn, If, length, mod, normalize, positionGeometry, positionWorld,
  screenCoordinate, smoothstep, uniform, vec3,
} from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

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

/** The 4×4 Bayer threshold (0..15) at this fragment's pixel (`BAYER_4X4[(y & 3) * 4 + (x & 3)]`, analytically). */
export function bayer4x4Node(): N {
  const qx = mod(floor(screenCoordinate.x), 4.0);
  const qy = mod(floor(screenCoordinate.y), 4.0);
  const x0 = mod(qx, 2.0);
  const x1 = floor(qx.mul(0.5));
  const y0 = mod(qy, 2.0);
  const y1 = floor(qy.mul(0.5));
  return x0.sub(y0).abs().mul(8.0).add(y0.mul(4.0)).add(x1.sub(y1).abs().mul(2.0)).add(y1);
}

/** How cut this fragment is, 0..1 (`ubSeeThroughK`): inside the cylinder from the target toward the eye, above the stub. */
export function seeThroughKNode(u: SeeThroughUniforms): N {
  const s = u.uSeeThrough as N;
  const r = s.w;
  const dir = normalize(cameraPosition.sub(s.xyz));
  const d = positionWorld.sub(s.xyz);
  const t = dot(d, dir);
  const perp = length(d.sub(dir.mul(t)));
  return float(1.0)
    .sub(smoothstep(r.mul(0.65), r, perp))
    .mul(smoothstep(0.3, 1.5, t))
    .mul(smoothstep(SEE_THROUGH_STUB, SEE_THROUGH_STUB + 0.6, positionWorld.y));
}

/**
 * A colour that discards has to run in the normals pre-pass as well (`installPrePassSlim`): what is cut away would
 * otherwise stay in the depth and normals that ambient occlusion, reflections and headlights are worked out from.
 */
function holesInPrePass(material: THREE.Material): void {
  if (material.userData.prePassSkipColor) material.userData.prePassSkipColor = false;
}

const seeThroughMasks = new WeakMap<SeeThroughUniforms, THREE.Node<'bool'>>();

/**
 * Cut `material` with the see-through (`ubSeeThroughCut`, first thing in the fragment shader): the fragment is
 * discarded where the 4×4 Bayer threshold is under its cut, so the surface stays opaque (no sorting, no blending).
 * Off (`w <= 0`) nothing is cut. A shader feature (`fx`, id 'see-through'); add before the material compiles.
 *
 * `opaqueShadow`: the cut is all the material's colour ever discards, so its shadow needs nothing else of it.
 */
export function addSeeThrough(material: THREE.NodeMaterial, u: SeeThroughUniforms, opts: { opaqueShadow?: boolean } = {}): void {
  const set = fx(material);
  if (set.has('see-through')) return;
  holesInPrePass(material);
  let keep = seeThroughMasks.get(u);
  if (!keep) {
    keep = Fn(() => {
      const visible = bool(true).toVar();
      If((u.uSeeThrough as N).w.greaterThan(0), () => {
        visible.assign(seeThroughKNode(u).mul(16).lessThanEqual(bayer4x4Node().add(0.5)));
      });
      return visible;
    })();
    seeThroughMasks.set(u, keep);
  }
  // Plain walls using the same camera cut can still share a shadow program.
  const shared = opts.opaqueShadow && !material.maskNode && !material.maskShadowNode;
  set.add({
    id: 'see-through',
    shape: `u${idOf(u)}`,
    slots: {
      shadowMask: (prev) => shared ? keep : prev.and(keep),
      color: (prev) => Fn(() => {
        Discard(keep.not());
        return prev;
      })() as N,
    },
  });
}

/**
 * Open a forest's crowns round the player (the original's `uCanopy` / `CANOPY_OPEN`): leaves (model height over
 * `leafFrom` m) within `uCanopy.z` m of `uCanopy.xy` (+ `uCanopy.w`, the crowns' reach from the trunk) are dithered
 * away (4×4 Bayer), fading over the last 4 m; `z <= 0`: no cut. The shadow pass keeps them.
 *
 * With `uCanopyEye` (xyz: the camera, w: the player's height), only the crowns in the way are opened: those within
 * that reach of the line from the player to the camera, on the camera's side, so the trees beyond and beside the
 * player keep their tops.
 */
export function addCanopyCut(material: THREE.NodeMaterial, uCanopy: N, leafFrom = 1.8, uCanopyEye?: N): void {
  const set = fx(material);
  if (set.has('canopy-cut')) return;
  holesInPrePass(material);
  set.add({
    id: 'canopy-cut',
    slots: {
      color: (prev) => Fn(() => {
        If(uCanopy.z.greaterThan(0).and(positionGeometry.y.greaterThan(leafFrom)), () => {
          let d: N;
          let along: N = float(1);
          if (uCanopyEye) {
            const from = vec3(uCanopy.x, uCanopyEye.w, uCanopy.y);
            const dir = normalize(uCanopyEye.xyz.sub(from));
            const rel = positionWorld.sub(from);
            const t = dot(rel, dir);
            d = length(rel.sub(dir.mul(t))).sub(uCanopy.w);
            // Only on the camera's side (a crown just behind the player's head still counts).
            along = smoothstep(-3, 0, t);
          } else {
            d = distance(positionWorld.xz, uCanopy.xy).sub(uCanopy.w);
          }
          const k = float(1).sub(smoothstep(uCanopy.z, uCanopy.z.add(4), d)).mul(along);
          Discard(k.mul(16).greaterThan(bayer4x4Node().add(0.5)));
        });
        return prev;
      })() as N,
    },
  });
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
