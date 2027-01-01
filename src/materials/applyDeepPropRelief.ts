/**
 * Static prop Parallax Occlusion Mapping + low-sun self-shadowing (`src/materials/applyDeepPropRelief.ts`).
 *
 * Job 399 B: reuses the cotangent-frame POM + grazing self-shadow math of `src/experimental/deepSurfaces/`
 * directly on a rigid prop's own GLB textures (wooden fishing boat planks/rust, forklift steel/tires).
 *
 * Safety guards:
 *   - OFF by default (`opts.enabled !== true` is a pure no-op)
 *   - Skipped completely on `tier === 'phone'`
 *   - Refuses `THREE.SkinnedMesh` (people and animals bend, so POM shifts look like swimming skin)
 *   - ZERO vertex layout changes (screen-space `dFdx`/`dFdy` cotangent frame, no tangent attribute added)
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dFdx, dFdy, dot, float, Fn, fract, If, length, log2, Loop, max,
  mix, normalWorldGeometry, positionWorld, pow, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { generateSharedTileSheet, SKIN_MATERIAL_PRESETS } from './tileSheet';
import { deriveHeightFromNormalMap } from './weightMap';
import { createTileSheetTexture, createWeightMapTexture, estimateObjectMetersPerUv } from './applySkinDetail';
import type { SkinMaterialKind, SkinMaterialSlot, TileSheetData, WeightMapData } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface DeepPropReliefOptions {
  /** Off by default everywhere; must be explicitly `true` to enable POM depth. */
  readonly enabled?: boolean;
  /** Optional tier guard: `'phone'` leaves every material untouched. */
  readonly tier?: 'phone' | 'low' | 'medium' | 'high' | 'ultra';
  /** Derived height texture (`RGBA`/`R`, `255` proud, `0` crevice) matching the prop's UV map. */
  readonly heightTex: THREE.Texture;
  /** Physical relief depth in UV units (default `0.018`, tuned for plank gaps, rust pits, tread). */
  readonly depthScale?: number;
  /** World-space sun direction (normalized). */
  readonly sunDir?: THREE.Vector3;
  /** Optional RGB ambient floor (default `[0.22, 0.25, 0.30]`). */
  readonly ambient?: readonly [number, number, number];
  /** Optional RGB sun color (default `[1.35, 1.12, 0.85]`). */
  readonly sunColor?: readonly [number, number, number];
  /** Optional multi-material fine detail overlaid via RNM on top of the shifted UV. */
  readonly microDetail?: {
    readonly slots: readonly [
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
    ];
    readonly weightMap: WeightMapData | THREE.Texture;
    readonly tileSheet?: TileSheetData | THREE.Texture;
    readonly metersPerUvUnit?: number;
    readonly strengthScale?: number;
  };
  /** Fade POM raymarch out beyond `fadeEndMeters` (default `6.5` m) so distant props stay crisp and free. */
  readonly fadeStartMeters?: number;
  readonly fadeEndMeters?: number;
}

export interface AppliedDeepPropHandle {
  readonly applied: boolean;
  readonly skippedSkinnedCount: number;
  readonly depthUniform: (N & { value: number }) | null;
  dispose(): void;
}

/**
 * Extracts pixels from a loaded `THREE.Texture` image in the browser via an offscreen canvas,
 * integrating a height map (`deriveHeightFromNormalMap`) for rigid prop POM depth.
 */
export function buildPropHeightTexture(
  normalTex: THREE.Texture | null,
  albedoTex: THREE.Texture | null,
  size = 512,
  iterations = 16,
): THREE.DataTexture {
  const readPixels = (tex: THREE.Texture | null): Uint8Array | null => {
    const img = tex?.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
    if (!img || typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img as CanvasImageSource, 0, 0, size, size);
    return new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer);
  };
  const nBuf = readPixels(normalTex);
  const aBuf = readPixels(albedoTex);
  const fallbackN = new Uint8Array(size * size * 4);
  if (!nBuf) {
    for (let i = 0; i < size * size; i++) {
      fallbackN[i * 4] = 128;
      fallbackN[i * 4 + 1] = 128;
      fallbackN[i * 4 + 2] = 255;
      fallbackN[i * 4 + 3] = 255;
    }
  }
  const hRgba = deriveHeightFromNormalMap(nBuf ?? fallbackN, size, iterations, aBuf, aBuf ? size : undefined);
  const tex = new THREE.DataTexture(hRgba, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Replaces rigid static prop material shading with cotangent-frame Parallax Occlusion Mapping +
 * 4-step grazing self-shadowing over the prop's own GLB textures (and optional RNM micro-detail).
 */
export function applyDeepPropRelief(root: THREE.Object3D, opts: DeepPropReliefOptions): AppliedDeepPropHandle {
  if (opts.enabled !== true || opts.tier === 'phone') {
    return { applied: false, skippedSkinnedCount: 0, depthUniform: null, dispose() {} };
  }

  const ownedTex: THREE.Texture[] = [];
  let atlasTex: THREE.Texture | null = null;
  let weightTex: THREE.Texture | null = null;
  let tilePx = 256;
  let mPerUv = 1;
  const microSlots = opts.microDetail?.slots.map((s) => {
    const kind = typeof s === 'string' ? s : s.kind;
    const p = SKIN_MATERIAL_PRESETS[kind];
    return {
      tileIndex: p.tileIndex,
      tileMeters: typeof s === 'string' ? p.tileMeters : (s.tileMeters ?? p.tileMeters),
      normalStrength: typeof s === 'string' ? p.normalStrength : (s.normalStrength ?? p.normalStrength),
      roughnessDelta: typeof s === 'string' ? p.roughnessDelta : (s.roughnessDelta ?? p.roughnessDelta),
    };
  }) ?? null;

  if (opts.microDetail) {
    if (opts.microDetail.tileSheet && (opts.microDetail.tileSheet as THREE.Texture).isTexture) {
      atlasTex = opts.microDetail.tileSheet as THREE.Texture;
    } else {
      const sheet = (opts.microDetail.tileSheet as TileSheetData | undefined) ?? generateSharedTileSheet(tilePx);
      tilePx = sheet.tileSize;
      atlasTex = createTileSheetTexture(sheet);
      ownedTex.push(atlasTex);
    }
    if ((opts.microDetail.weightMap as THREE.Texture).isTexture) {
      weightTex = opts.microDetail.weightMap as THREE.Texture;
    } else {
      weightTex = createWeightMapTexture(opts.microDetail.weightMap as WeightMapData);
      ownedTex.push(weightTex);
    }
    mPerUv = opts.microDetail.metersPerUvUnit ?? estimateObjectMetersPerUv(root);
  }

  const uDepth = uniform(opts.depthScale ?? 0.018);
  const uSunDir = uniform((opts.sunDir ?? new THREE.Vector3(0.84, 0.24, 0.48)).clone().normalize());
  const amb = vec3(...(opts.ambient ?? [0.22, 0.25, 0.30]));
  const sunCol = vec3(...(opts.sunColor ?? [1.35, 1.12, 0.85]));
  const fadeStart = float(opts.fadeStartMeters ?? 2.2);
  const fadeEnd = float(opts.fadeEndMeters ?? 6.5);
  const microStr = float(opts.microDetail?.strengthScale ?? 1.0);
  const invCols = 1 / 4;
  const invRows = 1 / 2;
  const insetMin = 0.5 / tilePx;
  const insetSpan = 1 - 1 / tilePx;

  let skippedSkinnedCount = 0;
  const restore: Array<() => void> = [];

  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      skippedSkinnedCount += 1;
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry.getAttribute('uv')) return;
    const origMat = mesh.material as THREE.MeshStandardMaterial;
    if (!origMat || !origMat.map) return;

    const mapTex = origMat.map;
    const normTex = origMat.normalMap;
    const ormTex = origMat.roughnessMap;
    const baseRough = float(origMat.roughness ?? 0.85);
    const baseMetal = float(origMat.metalness ?? 0.0);
    const pomMat = new THREE.MeshBasicNodeMaterial();
    pomMat.lights = false;
    pomMat.side = origMat.side;

    (pomMat as N).fragmentNode = Fn(() => {
      const wp = positionWorld.toVar();
      const wn = normalWorldGeometry.normalize().toVar();
      const vWorld = cameraPosition.sub(wp).normalize().toVar();
      const baseUv = uv().toVar();

      // Compute derivatives strictly outside divergent branches (WGSL uniformity!)
      const dp1 = dFdx(wp).toVar();
      const dp2 = dFdy(wp).toVar();
      const duv1 = dFdx(baseUv).toVar();
      const duv2 = dFdy(baseUv).toVar();
      const det = duv1.x.mul(duv2.y).sub(duv2.x.mul(duv1.y));
      const r = float(1.0).div(max(abs(det), float(1e-6)));
      const rawT = dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(r);
      const rawB = dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(r);
      const T = rawT.sub(wn.mul(dot(wn, rawT))).normalize().toVar();
      const B = rawB.sub(wn.mul(dot(wn, rawB))).normalize().toVar();
      const uvGrad = max(length(duv1), length(duv2)).toVar();

      const dist = length(cameraPosition.sub(wp)).toVar();
      // Taper POM softly toward grazing silhouettes so rays never tear across Bloodlathe UV-island borders.
      const nDotV = abs(dot(vWorld, wn));
      const grazingFade = smoothstep(float(0.36), float(0.72), nDotV);
      const pomFade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(grazingFade).toVar();
      const depthGain = uDepth.mul(pomFade).toVar();

      const vTan = vec3(dot(vWorld, T), dot(vWorld, B), max(float(0.38), abs(dot(vWorld, wn)))).toVar();
      const lTan = vec3(dot(uSunDir, T), dot(uSunDir, B), dot(uSunDir, wn)).toVar();

      const pUv = baseUv.toVar();
      const hitDepth = float(0.0).toVar();

      If(pomFade.greaterThan(0.02), () => {
        const steps = float(10.0);
        const dLayer = float(1.0).div(steps);
        const deltaUv = vec2(vTan.x.negate(), vTan.y.negate()).div(vTan.z).mul(depthGain).div(steps).toVar();
        const curUv = baseUv.toVar();
        const curD = float(0.0).toVar();
        const hMap = float(1.0).sub(texture(opts.heightTex, curUv).level(float(0)).r).toVar();
        Loop({ start: 0, end: 10 }, () => {
          If(curD.lessThan(hMap), () => {
            curUv.addAssign(deltaUv);
            curD.addAssign(dLayer);
            hMap.assign(float(1.0).sub(texture(opts.heightTex, clamp(curUv, vec2(0.0), vec2(1.0))).level(float(0)).r));
          });
        });
        const prevUv = curUv.sub(deltaUv);
        const prevH = float(1.0).sub(texture(opts.heightTex, clamp(prevUv, vec2(0.0), vec2(1.0))).level(float(0)).r).sub(curD.sub(dLayer));
        const afterH = hMap.sub(curD);
        const w = clamp(afterH.div(max(abs(afterH.sub(prevH)), float(0.0001))), float(0.0), float(1.0));
        pUv.assign(clamp(curUv.add(prevUv.sub(curUv).mul(w)), vec2(0.0), vec2(1.0)));
        hitDepth.assign(clamp(mix(curD, curD.sub(dLayer), w), float(0.0), float(1.0)));
      });

      const alb = texture(mapTex, pUv).rgb.toVar();
      const rawH = texture(opts.heightTex, pUv).level(float(0)).r;
      const baseN = normTex
        ? texture(normTex, pUv).rgb.mul(2.0).sub(1.0).normalize().toVar()
        : vec3(0.0, 0.0, 1.0).toVar();
      const rough = ormTex ? texture(ormTex, pUv).g.mul(baseRough).toVar() : baseRough.toVar();
      const metal = ormTex ? texture(ormTex, pUv).b.mul(baseMetal).toVar() : baseMetal.toVar();

      const outTan = baseN.toVar();
      if (microSlots && atlasTex && weightTex) {
        const wTex = weightTex;
        const aTex = atlasTex;
        If(pomFade.greaterThan(0.02), () => {
          const w = texture(wTex, pUv).level(float(0)).toVar();
          const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
          const weights = [w.r.div(wSum), w.g.div(wSum), w.b.div(wSum), w.a.div(wSum)];
          const dx = float(0.0).toVar();
          const dy = float(0.0).toVar();
          const dR = float(0.0).toVar();
          for (let i = 0; i < 4; i++) {
            const sl = microSlots[i];
            const rep = float(mPerUv / sl.tileMeters);
            const col = sl.tileIndex % 4;
            const row = Math.floor(sl.tileIndex / 4);
            const cellBase = vec2(col * invCols, row * invRows);
            const tiled = fract(pUv.mul(rep));
            const safeU = tiled.x.mul(insetSpan).add(insetMin);
            const safeV = tiled.y.mul(insetSpan).add(insetMin);
            const atlasUv = cellBase.add(vec2(safeU.mul(invCols), safeV.mul(invRows)));
            const lod = clamp(log2(max(uvGrad.mul(rep).mul(float(tilePx)), float(1e-4))), float(0.0), float(5.5));
            const samp = texture(aTex, atlasUv).level(lod);
            dx.addAssign(samp.r.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
            dy.addAssign(samp.g.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
            dR.addAssign(samp.b.mul(2.0).sub(1.0).mul(float(sl.roughnessDelta)).mul(weights[i]));
          }
          const detailN = vec3(dx, dy, float(1.0)).normalize().toVar();
          const t = vec3(baseN.x, baseN.y, baseN.z.add(1.0)).toVar();
          const u = vec3(detailN.x.negate(), detailN.y.negate(), detailN.z).toVar();
          const rnm = t.mul(dot(t, u).div(max(t.z, float(0.01)))).sub(u).normalize();
          const f = clamp(pomFade.mul(microStr), float(0.0), float(1.0));
          outTan.assign(mix(baseN, rnm, f).normalize());
          rough.assign(clamp(rough.add(dR.mul(f)), float(0.04), float(1.0)));
        });
      }

      const surfN = T.mul(outTan.x).add(B.mul(outTan.y)).add(wn.mul(outTan.z)).normalize();
      const nDotL = max(float(0.0), dot(surfN, uSunDir)).toVar();
      const ao = smoothstep(float(0.0), float(0.65), rawH).mul(0.55).add(0.45);

      const selfSh = float(1.0).toVar();
      If(pomFade.greaterThan(0.02).and(lTan.z.greaterThan(0.03)).and(nDotL.greaterThan(0.01)), () => {
        const shStep = vec2(lTan.x, lTan.y).div(max(lTan.z, float(0.20))).mul(depthGain).mul(0.32).toVar();
        const sUv = pUv.toVar();
        const curZ = hitDepth.toVar();
        const occ = float(0.0).toVar();
        for (let s = 1; s <= 4; s++) {
          sUv.addAssign(shStep);
          curZ.subAssign(float(0.20));
          const sd = float(1.0).sub(texture(opts.heightTex, clamp(sUv, vec2(0.0), vec2(1.0))).level(float(0)).r);
          occ.assign(max(occ, clamp(curZ.sub(sd).mul(3.8), float(0.0), float(1.0)).mul(float(1.0).sub(float(s).mul(0.14)))));
        }
        selfSh.assign(clamp(float(1.0).sub(occ.mul(0.85)), float(0.24), float(1.0)));
      });

      const hVec = uSunDir.add(vWorld).normalize();
      const shin = float(1.0).sub(rough).mul(64.0).add(6.0);
      const specAmt = mix(float(0.08), float(0.85), metal).mul(float(1.0).sub(rough).mul(0.7).add(0.3));
      const spec = pow(max(float(0.0), dot(surfN, hVec)), shin).mul(specAmt).mul(selfSh);
      const diffuseCol = alb.mul(float(1.0).sub(metal.mul(0.78)));
      const specTint = mix(vec3(1.0), alb, metal);

      const lit = diffuseCol.mul(amb.mul(ao).add(sunCol.mul(nDotL).mul(selfSh).mul(ao))).add(sunCol.mul(specTint).mul(spec));
      return vec4(lit, float(1.0));
    })();

    mesh.material = pomMat;
    restore.push(() => {
      mesh.material = origMat;
      pomMat.dispose();
    });
  });

  return {
    applied: restore.length > 0,
    skippedSkinnedCount,
    depthUniform: uDepth,
    dispose() {
      for (const fn of restore) fn();
      for (const t of ownedTex) t.dispose();
    },
  };
}
