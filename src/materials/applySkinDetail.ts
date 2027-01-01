/**
 * Runtime WebGPU/WebGL 2 TSL multi-material fine detail (`src/materials/applySkinDetail.ts`).
 *
 * Modifies ONLY the fragment `normalNode` and `roughnessNode` on a model's existing material(s):
 *   - ZERO vertex layout changes (no tangent attribute added -> zero extra WebGPU vertex pipeline permutations)
 *   - ONE shared 4x2 tile atlas + ONE small 512 RGBA weight map per model (no second material, no second pass)
 *   - Reoriented Normal Mapping (RNM) over the model's existing normal map
 *   - Uniform physical tile size in metres across every UV island
 *   - Smooth distance fade that skips all tile fetches beyond `fadeEndMeters` (zero shimmer, zero distant cost)
 *   - OFF by default (`opts.enabled !== true` is a pure no-op!)
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dFdx, dFdy, dot, float, Fn, fract, If, length, log2, max,
  mix, normalViewGeometry, positionView, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { generateSharedTileSheet, SKIN_MATERIAL_PRESETS } from './tileSheet';
import { estimateMetersPerUvUnit } from './weightMap';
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
  /** 512x512 RGBA material weight map (or pre-built `THREE.DataTexture`). */
  readonly weightMap: WeightMapData | THREE.Texture;
  /** Optional shared 4x2 tile sheet (`TileSheetData` or pre-built `THREE.DataTexture`). */
  readonly tileSheet?: TileSheetData | THREE.Texture;
  /** Number of pixels along one square tile edge (used when passing a pre-built `tileSheet` texture). */
  readonly tileSize?: number;
  /** Explicit UV-to-world-metres scale (auto-estimated from mesh geometry when omitted). */
  readonly metersPerUvUnit?: number;
  /** Distance in metres where micro-detail starts fading out (default `1.2`). */
  readonly fadeStartMeters?: number;
  /** Distance in metres where micro-detail reaches zero and skips tile fetches (default `4.5`). */
  readonly fadeEndMeters?: number;
  /** Global multiplier on micro-normal relief strength (default `1.0`). */
  readonly strengthScale?: number;
  /** Optional `THREE.WebGPURenderer` tier guard: pass `'phone'` to leave shaders completely untouched. */
  readonly tier?: 'phone' | 'low' | 'medium' | 'high' | 'ultra';
}

export interface AppliedSkinDetailHandle {
  readonly applied: boolean;
  readonly metersPerUvUnit: number;
  readonly strengthUniform: (N & { value: number }) | null;
  dispose(): void;
}

/** Uploads a `TileSheetData` atlas to a non-sRGB `THREE.DataTexture` with mipmaps enabled. */
export function createTileSheetTexture(sheet: TileSheetData = generateSharedTileSheet(256)): THREE.DataTexture {
  const tex = new THREE.DataTexture(sheet.rgba, sheet.width, sheet.height, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Uploads a `WeightMapData` buffer to a linear 512x512 RGBA `THREE.DataTexture`. */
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

/** Computes mesh-average `metersPerUvUnit` across all indexed/non-indexed meshes under `root`. */
export function estimateObjectMetersPerUv(root: THREE.Object3D): number {
  let num = 0;
  let den = 0;
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const g = (o as THREE.Mesh).geometry;
    const pos = g.getAttribute('position');
    const uvs = g.getAttribute('uv');
    if (!pos || !uvs) return;
    const r = estimateMetersPerUvUnit(pos.array, uvs.array, g.index?.array ?? null);
    num += r * pos.count;
    den += pos.count;
  });
  return den > 0 ? num / den : 1;
}

/**
 * Applies RNM multi-material micro-detail onto all `MeshStandardNodeMaterial` / `MeshStandardMaterial`
 * meshes beneath `root` without modifying geometry vertex attributes or adding materials/passes.
 *
 * Returns `{ applied: false }` when `opts.enabled !== true` or `opts.tier === 'phone'`.
 */
export function applySkinMicroDetail(root: THREE.Object3D, opts: SkinMicroDetailOptions): AppliedSkinDetailHandle {
  if (opts.enabled !== true || opts.tier === 'phone') {
    return { applied: false, metersPerUvUnit: 0, strengthUniform: null, dispose() {} };
  }

  const ownedTex: THREE.Texture[] = [];
  let atlasTex: THREE.Texture;
  let tilePx = opts.tileSize ?? 256;
  if (opts.tileSheet && (opts.tileSheet as THREE.Texture).isTexture) {
    atlasTex = opts.tileSheet as THREE.Texture;
  } else {
    const data = (opts.tileSheet as TileSheetData | undefined) ?? generateSharedTileSheet(tilePx);
    tilePx = data.tileSize;
    atlasTex = createTileSheetTexture(data);
    ownedTex.push(atlasTex);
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
  const invCols = 1 / 4;
  const invRows = 1 / 2;
  const insetMin = 0.5 / tilePx;
  const insetSpan = 1 - 1 / tilePx;

  const restored: Array<() => void> = [];
  const seenMats = new Set<THREE.Material>();

  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry.getAttribute('uv')) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);
      const std = m as THREE.MeshStandardNodeMaterial;
      if (!(std as N).isMeshStandardMaterial && !std.isMeshStandardNodeMaterial) continue;

      const origNormalMap = std.normalMap;
      const origNormalScale = std.normalScale ? std.normalScale.clone() : new THREE.Vector2(1, 1);
      const origNormalNode = std.normalNode;
      const origRoughnessMap = std.roughnessMap;
      const origRoughness = std.roughness;
      const origRoughnessNode = std.roughnessNode;

      // Clear legacy maps so Three.js doesn't double-apply them alongside our TSL nodes.
      std.normalMap = null;
      if (origRoughnessMap) std.roughnessMap = null;

      // Shared distance fade evaluated uniformly per fragment (uniform derivatives computed outside If!).
      std.normalNode = Fn(() => {
        const vp = positionView.toVar();
        const gN = normalViewGeometry.normalize().toVar();
        const baseUv = uv().toVar();

        // Compute screen-space cotangent frame OUTSIDE any divergent branch (WGSL uniformity!)
        const dp1 = dFdx(vp).toVar();
        const dp2 = dFdy(vp).toVar();
        const duv1 = dFdx(baseUv).toVar();
        const duv2 = dFdy(baseUv).toVar();
        const det = duv1.x.mul(duv2.y).sub(duv2.x.mul(duv1.y));
        const invDet = float(1.0).div(max(abs(det), float(1e-6)));
        const rawT = dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(invDet);
        const rawB = dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(invDet);
        const T = rawT.sub(gN.mul(dot(gN, rawT))).normalize().toVar();
        const B = rawB.sub(gN.mul(dot(gN, rawB))).normalize().toVar();

        const baseN = origNormalMap
          ? texture(origNormalMap, baseUv).rgb.mul(2.0).sub(1.0).mul(vec3(origNormalScale.x, origNormalScale.y, 1.0)).normalize().toVar()
          : vec3(0.0, 0.0, 1.0).toVar();

        // Precompute screen-space UV gradient magnitude outside If() for mip selection (avoids atlas border bleed!)
        const uvGrad = max(length(duv1), length(duv2)).toVar();
        const dist = length(cameraPosition.sub(positionWorld)).toVar();
        const fade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(uStrength).toVar();

        const outTan = baseN.toVar();
        If(fade.greaterThan(0.01), () => {
          const w = texture(weightTex, baseUv).level(float(0)).toVar();
          const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
          const wr = w.r.div(wSum);
          const wg = w.g.div(wSum);
          const wb = w.b.div(wSum);
          const wa = w.a.div(wSum);
          const weights = [wr, wg, wb, wa];

          const dx = float(0.0).toVar();
          const dy = float(0.0).toVar();
          for (let i = 0; i < 4; i++) {
            const sl = slots[i];
            const rep = float(mPerUv / sl.tileMeters);
            const col = sl.tileIndex % 4;
            const row = Math.floor(sl.tileIndex / 4);
            const cellBase = vec2(col * invCols, row * invRows);
            const tiled = fract(baseUv.mul(rep));
            const safeU = tiled.x.mul(insetSpan).add(insetMin);
            const safeV = tiled.y.mul(insetSpan).add(insetMin);
            const atlasUv = cellBase.add(vec2(safeU.mul(invCols), safeV.mul(invRows)));
            const lod = clamp(log2(max(uvGrad.mul(rep).mul(float(tilePx)), float(1e-4))), float(0.0), float(5.5));
            const samp = texture(atlasTex, atlasUv).level(lod);
            const sx = samp.r.mul(2.0).sub(1.0).mul(float(sl.normalStrength));
            const sy = samp.g.mul(2.0).sub(1.0).mul(float(sl.normalStrength));
            dx.addAssign(sx.mul(weights[i]));
            dy.addAssign(sy.mul(weights[i]));
          }
          const detailN = vec3(dx, dy, float(1.0)).normalize().toVar();

          // Reoriented Normal Mapping (RNM)
          const t = vec3(baseN.x, baseN.y, baseN.z.add(1.0)).toVar();
          const u = vec3(detailN.x.negate(), detailN.y.negate(), detailN.z).toVar();
          const tu = dot(t, u).div(max(t.z, float(0.01)));
          const rnm = t.mul(tu).sub(u).normalize();
          outTan.assign(mix(baseN, rnm, clamp(fade, float(0.0), float(1.0))).normalize());
        });

        return T.mul(outTan.x).add(B.mul(outTan.y)).add(gN.mul(outTan.z)).normalize();
      })();

      std.roughnessNode = Fn(() => {
        const baseUv = uv().toVar();
        const uvGrad = max(length(dFdx(baseUv)), length(dFdy(baseUv))).toVar();
        const baseR = origRoughnessMap
          ? texture(origRoughnessMap, baseUv).g.mul(float(origRoughness)).toVar()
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
            const rep = float(mPerUv / sl.tileMeters);
            const col = sl.tileIndex % 4;
            const row = Math.floor(sl.tileIndex / 4);
            const cellBase = vec2(col * invCols, row * invRows);
            const tiled = fract(baseUv.mul(rep));
            const safeU = tiled.x.mul(insetSpan).add(insetMin);
            const safeV = tiled.y.mul(insetSpan).add(insetMin);
            const atlasUv = cellBase.add(vec2(safeU.mul(invCols), safeV.mul(invRows)));
            const lod = clamp(log2(max(uvGrad.mul(rep).mul(float(tilePx)), float(1e-4))), float(0.0), float(5.5));
            const rd = texture(atlasTex, atlasUv).level(lod).b.mul(2.0).sub(1.0).mul(float(sl.roughnessDelta));
            dR.addAssign(rd.mul(weights[i]));
          }
          outR.assign(clamp(baseR.add(dR.mul(clamp(fade, float(0.0), float(1.0)))), float(0.04), float(1.0)));
        });
        return outR;
      })();

      std.needsUpdate = true;
      restored.push(() => {
        std.normalMap = origNormalMap;
        std.normalNode = origNormalNode;
        std.roughnessMap = origRoughnessMap;
        std.roughnessNode = origRoughnessNode;
        std.needsUpdate = true;
      });
    }
  });

  return {
    applied: restored.length > 0,
    metersPerUvUnit: mPerUv,
    strengthUniform: uStrength,
    dispose() {
      for (const fn of restored) fn();
      for (const t of ownedTex) t.dispose();
    },
  };
}
