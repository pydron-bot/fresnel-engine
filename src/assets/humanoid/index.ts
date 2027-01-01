/**
 * Humanoid person model (`src/assets/humanoid/`): the standard skeleton (`rig.ts`), the stylised low-poly body with
 * near / far LODs and crowd variety parts (`body.ts`), IK posing (`pose.ts`), the 26 standard clips (`clips.ts`), hands
 * and feet on things that move (`stance.ts`, `moves.ts`, `climb.ts`, `afloat.ts`), a Node-safe GLB writer (`glb.ts`) and
 * the player-model helpers (`avatar.ts`). `buildHumanoid` ties them together:
 * a game describes its bodies, a script writes the GLBs (Curbside: `npm run build:people`).
 */
import * as THREE from 'three';
import { buildHumanoidBody, HUMANOID_BLEND, humanoidRestPositions, type HumanoidBodySpec, type HumanoidPart, type HumanoidSlot } from './body';
import { buildHumanoidClips, type HumanoidClipOptions } from './clips';
import { encodeHumanoidGlb } from './glb';
import type { BodyPoint } from './pose';
import { HUMANOID_BONES, humanoidDims, type HumanoidDims } from './rig';

export * from './rig';
export * from './helpers';
export * from './shapes';
export { faceSurface, hairCap, type HairShape, type HeadFrame } from './head';
export * from './body';
export * from './pose';
export * from './stance';
export {
  HumanoidFrame, HumanoidMove, type HumanoidBodyFrame, type HumanoidFootKey, type HumanoidFrames, type HumanoidHandKey, type HumanoidPoint, type HumanoidWalk, type HumanoidWalkPoint,
} from './moves';
export {
  dropIntoWater, hangOnLine, haulOut, moveAlongLine, sitDown, standUp, stepOver, stepUp, type ClimbLedge, type ClimbLine, type ClimbPassage, type ClimbRail, type ClimbSeat, type ClimbStyle,
} from './climb';
export * from './afloat';
export * from './clips';
export * from './glb';
export * from './avatar';
export * from './keepHandsOut';

export interface HumanoidAssetSpec extends HumanoidBodySpec, HumanoidClipOptions {
  /** Armature node name (default: the body's name). */
  rigName?: string;
  /** Default colours (sRGB 0–255) per slot. */
  palette: Partial<Record<HumanoidSlot, readonly [number, number, number]>>;
  roughness?: Partial<Record<HumanoidSlot, number>>;
}

export interface HumanoidAsset {
  readonly name: string;
  readonly dims: HumanoidDims;
  readonly parts: HumanoidPart[];
  readonly clips: THREE.AnimationClip[];
  /** The body's own near-LOD surface points (no variety parts), per bone: what rests on the ground. */
  readonly ground: BodyPoint[];
}

/**
 * Surface points of the near LOD's own parts (variety parts excluded), every `step`-th vertex. With `dims`, a vertex
 * that also follows a second bone ({@link HUMANOID_BLEND}) says so.
 */
export function humanoidGroundPoints(parts: readonly HumanoidPart[], step = 1, dims?: HumanoidDims): BodyPoint[] {
  const out: BodyPoint[] = [];
  const rest = dims && humanoidRestPositions(dims);
  for (const p of parts) {
    if (p.lod !== 0 || p.variant !== undefined) continue;
    const pos = p.geometry.getAttribute('position');
    const blend = rest && p.geometry.getAttribute(HUMANOID_BLEND);
    for (let i = 0; i < pos.count; i += step) {
      const p0 = new THREE.Vector3().fromBufferAttribute(pos, i);
      const weight = blend ? blend.getY(i) : 0;
      if (!rest || !blend || !(weight > 0)) {
        out.push({ bone: p.bone, p: p0 });
        continue;
      }
      const bone = HUMANOID_BONES[blend.getX(i)];
      out.push({ bone: p.bone, p: p0, blend: { bone, p: p0.clone().add(rest[p.bone]).sub(rest[bone]), weight } });
    }
  }
  return out;
}

/** Body, clips and ground points for one person. */
export function buildHumanoid(name: string, spec: HumanoidAssetSpec): HumanoidAsset {
  const dims = humanoidDims(spec);
  const parts = buildHumanoidBody(name, spec, dims);
  const ground = humanoidGroundPoints(parts, 1, dims);
  const clips = buildHumanoidClips(dims, ground, spec);
  return { name, dims, parts, clips, ground };
}

/** GLB bytes of {@link buildHumanoid}'s result. */
export function humanoidGlb(asset: HumanoidAsset, spec: HumanoidAssetSpec): Uint8Array {
  return encodeHumanoidGlb({
    name: asset.name,
    rigName: spec.rigName ?? asset.name,
    dims: asset.dims,
    parts: asset.parts,
    clips: asset.clips,
    palette: spec.palette,
    roughness: spec.roughness,
    extras: { walkSpeed: spec.walkSpeed ?? 1.6, runSpeed: spec.runSpeed ?? 5.5, humanoid: 1 },
  });
}
