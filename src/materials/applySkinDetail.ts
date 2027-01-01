/**
 * Runtime WebGPU/WebGL 2 TSL multi-material fine detail (`src/materials/applySkinDetail.ts`).
 *
 *   - Uses a `THREE.DataArrayTexture` (one standalone periodic slice per material kind) with
 *     `RepeatWrapping` and hardware mipmaps — ZERO atlas border bleed at mip 1+!
 *   - Uses Three.js's built-in `tangentView`, `bitangentView`, `normalView` (sign-preserving
 *     Schüler cotangent frame with automatic back-face flip + `normalScale`).
 *   - Respects each map's UV `channel`, `wrapS`/`wrapT`, and `matrix` (skips & warns on mismatched maps).
 *   - Ref-counts original material state in a `WeakMap` so applying twice or across cloned meshes
 *     sharing a material never loses `normalMap` or `roughnessMap` permanently.
 *   - ZERO vertex layout changes, ZERO extra passes, OFF by default (`opts.enabled !== true` is a no-op).
 */
import * as THREE from 'three/webgpu';
import {
  bitangentView, cameraPosition, clamp, dot, float, Fn, If, int, length, max,
  mix, normalize, normalView, positionWorld, smoothstep, tangentView, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { generateSharedTileSheet, SKIN_MATERIAL_PRESETS } from './tileSheet';
import { estimateMetersPerUvUnitFromAttributes } from './weightMap';
import type { SkinMaterialKind, SkinMaterialSlot, TileSheetData, WeightMapData } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface SkinMicroDetailOptions {
  /** Off by default everywhere; must be explicitly `true` to modify materials. */
  readonly enabled?: boolean;
  /** Up to four material slots bound to R, G, B, A of `weightMap`. */
  readonly slots: readonly [
    SkinMaterialKind | SkinMaterialSlot,
    SkinMaterialKind | SkinMaterialSlot,
    SkinMaterialKind | SkinMaterialSlot,
    SkinMaterialKind | SkinMaterialSlot,
  ];
  /** 512x512 RGBA material weight map (or pre-built `THREE.Texture`). */
  readonly weightMap: WeightMapData | THREE.Texture;
  /** Optional shared relief array (`TileSheetData` or pre-built `THREE.DataArrayTexture`). */
  readonly tileSheet?: TileSheetData | THREE.DataArrayTexture;
  /** Tile size in pixels when building a default sheet. */
  readonly tileSize?: number;
  /** Explicit UV-to-world-metres scale (auto-estimated via `getX/getY/getZ` + `matrixWorld` when omitted). */
  readonly metersPerUvUnit?: number;
  /** Distance in metres where micro-detail starts fading out (default `1.2`). */
  readonly fadeStartMeters?: number;
  /** Distance in metres where micro-detail reaches zero and skips tile fetches (default `4.5`). */
  readonly fadeEndMeters?: number;
  /** Global multiplier on micro-normal relief strength (default `1.0`). */
  readonly strengthScale?: number;
  /** Tier guard: `'phone'` leaves shaders untouched (phones use offline-baked maps). */
  readonly tier?: 'phone' | 'low' | 'medium' | 'high' | 'ultra';
}

export interface AppliedSkinDetailHandle {
  readonly applied: boolean;
  readonly skippedMaterialCount: number;
  readonly metersPerUvUnit: number;
  readonly strengthUniform: (N & { value: number }) | null;
  dispose(): void;
}

interface SavedMaterialState {
  count: number;
  normalMap: THREE.Texture | null;
  normalScale: THREE.Vector2;
  normalNode: N;
  roughnessMap: THREE.Texture | null;
  roughness: number;
  roughnessNode: N;
}

const SAVED_SKIN_MATS = new WeakMap<THREE.Material, SavedMaterialState>();

/** Uploads a `TileSheetData` buffer as a `THREE.DataArrayTexture` with repeat & real hardware mipmaps. */
export function createTileSheetTexture(sheet: TileSheetData = generateSharedTileSheet(256)): THREE.DataArrayTexture {
  const tex = new THREE.DataArrayTexture(sheet.rgba, sheet.tileSize, sheet.tileSize, sheet.layers);
  tex.format = THREE.RGBAFormat;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Uploads a `WeightMapData` buffer to a linear RGBA `THREE.DataTexture`. */
export function createWeightMapTexture(wm: WeightMapData): THREE.DataTexture {
  const tex = new THREE.DataTexture(wm.rgba, wm.width, wm.height, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function normalizeSlot(s: SkinMaterialKind | SkinMaterialSlot) {
  const kind = typeof s === 'string' ? s : s.kind;
  const p = SKIN_MATERIAL_PRESETS[kind];
  return {
    kind,
    tileIndex: p.tileIndex,
    tileMeters: typeof s === 'string' ? p.tileMeters : (s.tileMeters ?? p.tileMeters),
    normalStrength: typeof s === 'string' ? p.normalStrength : (s.normalStrength ?? p.normalStrength),
    roughnessDelta: typeof s === 'string' ? p.roughnessDelta : (s.roughnessDelta ?? p.roughnessDelta),
  };
}

/** Applies a texture's 2D affine `matrix` (`uv' = M * [uv, 1]`) inside TSL when `matrixAutoUpdate` / `matrix` isn't identity. */
function transformUvNode(baseUv: N, tex: THREE.Texture | null): N {
  if (!tex) return baseUv;
  tex.updateMatrix();
  const e = tex.matrix.elements;
  const isId = Math.abs(e[0] - 1) < 1e-6 && Math.abs(e[4] - 1) < 1e-6 && Math.abs(e[1]) < 1e-6
    && Math.abs(e[3]) < 1e-6 && Math.abs(e[6]) < 1e-6 && Math.abs(e[7]) < 1e-6;
  if (isId) return baseUv;
  return vec2(
    baseUv.x.mul(e[0]).add(baseUv.y.mul(e[3])).add(e[6]),
    baseUv.x.mul(e[1]).add(baseUv.y.mul(e[4])).add(e[7]),
  );
}

/** Computes mesh-average `metersPerUvUnit` using `getX/getY/getZ` and each mesh's `matrixWorld`. */
export function estimateObjectMetersPerUv(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let num = 0;
  let den = 0;
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    const uvs = g.getAttribute('uv');
    if (!pos || !uvs) return;
    const r = estimateMetersPerUvUnitFromAttributes(pos, uvs, g.index ?? null, mesh.matrixWorld.elements);
    num += r * pos.count;
    den += pos.count;
  });
  return den > 0 ? num / den : 1;
}

/**
 * Applies RNM multi-material micro-detail onto standard materials beneath `root`.
 * Returns `{ applied: false }` when `opts.enabled !== true` or `opts.tier === 'phone'`.
 */
export function applySkinMicroDetail(root: THREE.Object3D, opts: SkinMicroDetailOptions): AppliedSkinDetailHandle {
  if (opts.enabled !== true || opts.tier === 'phone') {
    return { applied: false, skippedMaterialCount: 0, metersPerUvUnit: 0, strengthUniform: null, dispose() {} };
  }

  const ownedTex: THREE.Texture[] = [];
  let arrayTex: THREE.DataArrayTexture;
  if (opts.tileSheet && (opts.tileSheet as THREE.DataArrayTexture).isDataArrayTexture) {
    arrayTex = opts.tileSheet as THREE.DataArrayTexture;
  } else {
    const data = (opts.tileSheet as TileSheetData | undefined) ?? generateSharedTileSheet(opts.tileSize ?? 256);
    arrayTex = createTileSheetTexture(data);
    ownedTex.push(arrayTex);
  }

  let weightTex: THREE.Texture;
  if ((opts.weightMap as THREE.Texture).isTexture) {
    weightTex = opts.weightMap as THREE.Texture;
  } else {
    weightTex = createWeightMapTexture(opts.weightMap as WeightMapData);
    ownedTex.push(weightTex);
  }

  const mPerUv = opts.metersPerUvUnit ?? estimateObjectMetersPerUv(root);
  const fadeStart = float(opts.fadeStartMeters ?? 1.2);
  const fadeEnd = float(opts.fadeEndMeters ?? 4.5);
  const uStrength = uniform(opts.strengthScale ?? 1.0);
  const slots = opts.slots.map(normalizeSlot);

  let skippedMaterialCount = 0;
  const restored: Array<() => void> = [];
  const seenInThisCall = new Set<THREE.Material>();

  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry.getAttribute('uv')) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || seenInThisCall.has(m)) continue;
      seenInThisCall.add(m);
      const std = m as THREE.MeshStandardNodeMaterial;
      if (!(std as N).isMeshStandardMaterial && !std.isMeshStandardNodeMaterial) continue;

      let saved = SAVED_SKIN_MATS.get(m);
      if (saved) {
        // Already wrapped (either double-apply or shared material across clones): just increment ref-count!
        saved.count += 1;
        restored.push(() => {
          const cur = SAVED_SKIN_MATS.get(m);
          if (!cur) return;
          cur.count -= 1;
          if (cur.count <= 0) {
            std.normalMap = cur.normalMap;
            if (std.normalScale) std.normalScale.copy(cur.normalScale);
            if (cur.normalNode === undefined) delete (std as N).normalNode; else std.normalNode = cur.normalNode;
            std.roughnessMap = cur.roughnessMap;
            std.roughness = cur.roughness;
            if (cur.roughnessNode === undefined) delete (std as N).roughnessNode; else std.roughnessNode = cur.roughnessNode;
            std.needsUpdate = true;
            SAVED_SKIN_MATS.delete(m);
          }
        });
        continue;
      }

      // Check UV channel compatibility (refuse & warn if normal/roughness maps use different UV sets)
      const nCh = std.normalMap?.channel ?? 0;
      const rCh = std.roughnessMap?.channel ?? nCh;
      if (nCh !== rCh || (nCh > 0 && !mesh.geometry.getAttribute(`uv${nCh}`))) {
        console.warn(`[applySkinMicroDetail] Skipping material "${m.name}": unsupported or mismatched UV channels (${nCh}, ${rCh}).`);
        skippedMaterialCount += 1;
        continue;
      }

      saved = {
        count: 1,
        normalMap: std.normalMap,
        normalScale: std.normalScale ? std.normalScale.clone() : new THREE.Vector2(1, 1),
        normalNode: std.normalNode,
        roughnessMap: std.roughnessMap,
        roughness: std.roughness,
        roughnessNode: std.roughnessNode,
      };
      SAVED_SKIN_MATS.set(m, saved);

      const origNormalMap = saved.normalMap;
      const origNormalScale = saved.normalScale;
      const origRoughnessMap = saved.roughnessMap;
      const origRoughness = saved.roughness;

      // Clear legacy maps so Three.js doesn't double-apply alongside our TSL nodes.
      std.normalMap = null;
      if (origRoughnessMap) std.roughnessMap = null;

      std.normalNode = Fn(() => {
        const baseUv = uv(nCh).toVar();
        const normUv = transformUvNode(baseUv, origNormalMap);

        // Built-in Three.js tangent basis: signed cotangent frame + automatic back-face flip!
        const T = normalize(tangentView).toVar();
        const B = normalize(bitangentView as N).toVar();
        const Nv = normalize(normalView).toVar();

        const baseN = origNormalMap
          ? texture(origNormalMap, normUv).rgb.mul(2.0).sub(1.0).mul(vec3(origNormalScale.x, origNormalScale.y, 1.0)).normalize().toVar()
          : vec3(0.0, 0.0, 1.0).toVar();

        const dist = length(cameraPosition.sub(positionWorld)).toVar();
        const fade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(uStrength).toVar();

        const outTan = baseN.toVar();
        If(fade.greaterThan(0.01), () => {
          const w = texture(weightTex, baseUv).level(float(0)).toVar();
          const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
          const weights = [w.r.div(wSum), w.g.div(wSum), w.b.div(wSum), w.a.div(wSum)];

          const dx = float(0.0).toVar();
          const dy = float(0.0).toVar();
          for (let i = 0; i < 4; i++) {
            const sl = slots[i];
            if (sl.tileIndex < 0 || sl.normalStrength <= 0) continue;
            const rep = float(mPerUv / sl.tileMeters);
            const samp = texture(arrayTex, baseUv.mul(rep)).depth(int(sl.tileIndex));
            dx.addAssign(samp.r.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
            dy.addAssign(samp.g.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
          }
          const detailN = vec3(dx, dy, float(1.0)).normalize().toVar();

          // Reoriented Normal Mapping (RNM)
          const t = vec3(baseN.x, baseN.y, baseN.z.add(1.0)).toVar();
          const u = vec3(detailN.x.negate(), detailN.y.negate(), detailN.z).toVar();
          const tu = dot(t, u).div(max(t.z, float(0.01)));
          const rnm = t.mul(tu).sub(u).normalize();
          outTan.assign(mix(baseN, rnm, clamp(fade, float(0.0), float(1.0))).normalize());
        });

        return T.mul(outTan.x).add(B.mul(outTan.y)).add(Nv.mul(outTan.z)).normalize();
      })();

      std.roughnessNode = Fn(() => {
        const baseUv = uv(rCh).toVar();
        const rUv = transformUvNode(baseUv, origRoughnessMap);
        const baseR = origRoughnessMap
          ? texture(origRoughnessMap, rUv).g.mul(float(origRoughness)).toVar()
          : float(origRoughness).toVar();
        const dist = length(cameraPosition.sub(positionWorld)).toVar();
        const fade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(uStrength).toVar();
        const outR = baseR.toVar();
        If(fade.greaterThan(0.01), () => {
          const w = texture(weightTex, baseUv).level(float(0)).toVar();
          const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
          const weights = [w.r.div(wSum), w.g.div(wSum), w.b.div(wSum), w.a.div(wSum)];
          const dR = float(0.0).toVar();
          for (let i = 0; i < 4; i++) {
            const sl = slots[i];
            if (sl.tileIndex < 0 || sl.roughnessDelta === 0) continue;
            const rep = float(mPerUv / sl.tileMeters);
            const rd = texture(arrayTex, baseUv.mul(rep)).depth(int(sl.tileIndex)).b.mul(2.0).sub(1.0).mul(float(sl.roughnessDelta));
            dR.addAssign(rd.mul(weights[i]));
          }
          outR.assign(clamp(baseR.add(dR.mul(clamp(fade, float(0.0), float(1.0)))), float(0.04), float(1.0)));
        });
        return outR;
      })();

      std.needsUpdate = true;
      restored.push(() => {
        const cur = SAVED_SKIN_MATS.get(m);
        if (!cur) return;
        cur.count -= 1;
          if (cur.count <= 0) {
            std.normalMap = cur.normalMap;
            if (std.normalScale) std.normalScale.copy(cur.normalScale);
            if (cur.normalNode === undefined) delete (std as N).normalNode; else std.normalNode = cur.normalNode;
            std.roughnessMap = cur.roughnessMap;
            std.roughness = cur.roughness;
            if (cur.roughnessNode === undefined) delete (std as N).roughnessNode; else std.roughnessNode = cur.roughnessNode;
            std.needsUpdate = true;
            SAVED_SKIN_MATS.delete(m);
          }
      });
    }
  });

  return {
    applied: restored.length > 0,
    skippedMaterialCount,
    metersPerUvUnit: mPerUv,
    strengthUniform: uStrength,
    dispose() {
      for (const fn of restored) fn();
      for (const t of ownedTex) t.dispose();
    },
  };
}
