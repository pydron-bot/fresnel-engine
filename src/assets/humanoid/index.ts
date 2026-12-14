/**
 * Humanoid person model (`src/assets/humanoid/`): the standard skeleton (`rig.ts`), the stylised low-poly body with
 * near / far LODs and crowd variety parts (`body.ts`), IK posing (`pose.ts`), the 24 standard clips (`clips.ts`), a
 * Node-safe GLB writer (`glb.ts`) and the player-model helpers (`avatar.ts`). `buildHumanoid` ties them together:
 * a game describes its bodies, a script writes the GLBs (Curbside: `npm run build:people`).
 */
import * as THREE from 'three';
import { buildHumanoidBody, type HumanoidBodySpec, type HumanoidPart, type HumanoidSlot } from './body';
import { buildHumanoidClips, type HumanoidClipOptions } from './clips';
import { encodeHumanoidGlb } from './glb';
import type { BodyPoint } from './pose';
import { humanoidDims, type HumanoidDims } from './rig';

export * from './rig';
export * from './shapes';
export * from './body';
export * from './pose';
export * from './clips';
export * from './glb';
export * from './avatar';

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

/** Surface points of the near LOD's own parts (variety parts excluded), every `step`-th vertex. */
export function humanoidGroundPoints(parts: readonly HumanoidPart[], step = 1): BodyPoint[] {
  const out: BodyPoint[] = [];
  for (const p of parts) {
    if (p.lod !== 0 || p.variant !== undefined) continue;
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += step) out.push({ bone: p.bone, p: new THREE.Vector3().fromBufferAttribute(pos, i) });
  }
  return out;
}

/** Body, clips and ground points for one person. */
export function buildHumanoid(name: string, spec: HumanoidAssetSpec): HumanoidAsset {
  const dims = humanoidDims(spec);
  const parts = buildHumanoidBody(name, spec, dims);
  const ground = humanoidGroundPoints(parts);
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
