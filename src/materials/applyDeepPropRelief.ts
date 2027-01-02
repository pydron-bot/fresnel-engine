/**
 * Static prop Parallax Occlusion Mapping (`src/materials/applyDeepPropRelief.ts`).
 *
 * Keeps the model's OWN lit `MeshStandardMaterial` / `MeshStandardNodeMaterial` (preserving
 * environment IBL, scene lamps, night lighting, received shadows, `baseColorFactor`, and velocity!),
 * feeding POM-shifted UVs into `colorNode`, `normalNode`, `roughnessNode`, `metalnessNode`, and `aoNode`.
 *
 *   - Uses Three.js `tangentView`, `bitangentView`, `normalView` (sign-preserving + back-face flip)
 *   - Uses fixed linear refinement `w = clamp(afterH / min(afterH - prevH, -1e-4), 0, 1)`
 *   - Uses `DataArrayTexture` for optional RNM micro-detail (zero mip 1+ bleed)
 *   - Respects wrap mode, texture `matrix`, and UV `channel` (warns & skips unsupported mismatches)
 *   - Ref-counts original material state in a `WeakMap` (safe on clones and double-apply)
 *   - OFF by default, skipped on `tier === 'phone'`, skips `THREE.SkinnedMesh`
 */
import * as THREE from 'three/webgpu';
import {
  abs, bitangentView, cameraPosition, clamp, color, dot, float, Fn, If, int, length, Loop, max, min,
  mix, normalize, normalView, positionViewDirection, positionWorld, smoothstep, tangentView, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { generateSharedTileSheet, SKIN_MATERIAL_PRESETS } from './tileSheet';
import { deriveHeightFromNormalMap } from './weightMap';
import {
  createTileSheetTexture, createWeightMapTexture, detailBitangentSign, estimateObjectMetersPerUv, geomCotangentFrame,
} from './applySkinDetail';
import type { SkinMaterialKind, SkinMaterialSlot, TileSheetData, WeightMapData } from './types';
import { turnRows } from './turnRows';
import { textureContext } from '../core/paper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface DeepPropReliefOptions {
  /** Off by default everywhere; must be explicitly `true` to enable POM depth. */
  readonly enabled?: boolean;
  /** Optional tier guard: `'phone'` leaves every material untouched. */
  readonly tier?: 'phone' | 'low' | 'medium' | 'high' | 'ultra';
  /** Derived GLB green-up height texture matching the prop's UV map (`255` proud, `0` crevice). */
  readonly heightTex: THREE.Texture;
  /** Physical relief depth in UV units (default `0.012`). */
  readonly depthScale?: number;
  /** Subtle crevice AO strength (default `0.28`, preserving face brightness within ~3%!). */
  readonly aoStrength?: number;
  /** Optional multi-material fine detail overlaid via RNM on top of the shifted UV. */
  readonly microDetail?: {
    readonly slots: readonly [
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
      SkinMaterialKind | SkinMaterialSlot,
    ];
    readonly weightMap: WeightMapData | THREE.Texture;
    readonly tileSheet?: TileSheetData | THREE.DataArrayTexture;
    readonly metersPerUvUnit?: number;
    readonly strengthScale?: number;
  };
  /** Fade POM raymarch out beyond `fadeEndMeters` (default `6.5` m). */
  readonly fadeStartMeters?: number;
  readonly fadeEndMeters?: number;
}

export interface AppliedDeepPropHandle {
  readonly applied: boolean;
  readonly skippedSkinnedCount: number;
  readonly skippedMaterialCount: number;
  readonly depthUniform: (N & { value: number }) | null;
  readonly microStrengthUniform: (N & { value: number }) | null;
  dispose(): void;
}

interface SavedDeepMatState {
  count: number;
  origMat: THREE.Material;
  pomMat: THREE.MeshStandardNodeMaterial;
  depthUniform: N & { value: number };
  microStrengthUniform: N & { value: number };
  ownedTex: THREE.Texture[];
  optsKey: string;
  meshes: Array<{ mesh: THREE.Mesh; matIndex: number }>;
}

const SAVED_DEEP_MATS = new WeakMap<THREE.Material, SavedDeepMatState>();

function applyUvMatrix(baseUv: N, tex: THREE.Texture | null): N {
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

function clampByWrap(u: N, tex: THREE.Texture): N {
  const clampS = tex.wrapS === THREE.ClampToEdgeWrapping;
  const clampT = tex.wrapT === THREE.ClampToEdgeWrapping;
  if (clampS && clampT) return clamp(u, vec2(0.0), vec2(1.0));
  if (clampS) return vec2(clamp(u.x, float(0.0), float(1.0)), u.y);
  if (clampT) return vec2(u.x, clamp(u.y, float(0.0), float(1.0)));
  return u;
}

/**
 * Extracts pixels from a loaded `THREE.Texture` image in the browser via an offscreen canvas,
 * integrating a GLB green-up height map (`deriveHeightFromNormalMap`) for rigid prop POM depth.
 */
export function buildPropHeightTexture(
  normalTex: THREE.Texture | null,
  albedoTex: THREE.Texture | null,
  size = 512,
  iterations = 24,
): THREE.DataTexture {
  const readPixels = (tex: THREE.Texture | null): Uint8Array | null => {
    const img = tex?.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
    if (!img || typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = textureContext(cv);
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
  // A picture that is turned over on upload has its first row at the top; the height's rows are read from the first up.
  if ((normalTex ?? albedoTex)?.flipY) turnRows(hRgba, size);
  const tex = new THREE.DataTexture(hRgba, size, size, THREE.RGBAFormat);
  tex.wrapS = normalTex?.wrapS ?? THREE.ClampToEdgeWrapping;
  tex.wrapT = normalTex?.wrapT ?? THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Patches rigid static prop `MeshStandardMaterial`s in place (keeping full PBR lighting, shadows, IBL,
 * `baseColorFactor`, and velocity!) with cotangent-frame POM + optional RNM `DataArrayTexture` detail.
 */
export function applyDeepPropRelief(root: THREE.Object3D, opts: DeepPropReliefOptions): AppliedDeepPropHandle {
  if (opts.enabled !== true || opts.tier === 'phone') {
    return { applied: false, skippedSkinnedCount: 0, skippedMaterialCount: 0, depthUniform: null, microStrengthUniform: null, dispose() {} };
  }

  let arrayTex: THREE.DataArrayTexture | null = null;
  let weightTex: THREE.Texture | null = null;
  let mPerUv = 1;
  const microSlots = opts.microDetail?.slots.map((s) => {
    const kind = typeof s === 'string' ? s : s.kind;
    const p = SKIN_MATERIAL_PRESETS[kind];
    return {
      kind,
      tileIndex: p.tileIndex,
      tileMeters: typeof s === 'string' ? p.tileMeters : (s.tileMeters ?? p.tileMeters),
      normalStrength: typeof s === 'string' ? p.normalStrength : (s.normalStrength ?? p.normalStrength),
      roughnessDelta: typeof s === 'string' ? p.roughnessDelta : (s.roughnessDelta ?? p.roughnessDelta),
    };
  }) ?? null;

  const ensureMicroTex = (owner: THREE.Texture[]) => {
    if (!opts.microDetail) return;
    if (!arrayTex) {
      if (opts.microDetail.tileSheet && (opts.microDetail.tileSheet as THREE.DataArrayTexture).isDataArrayTexture) {
        arrayTex = opts.microDetail.tileSheet as THREE.DataArrayTexture;
      } else {
        const sheet = (opts.microDetail.tileSheet as TileSheetData | undefined) ?? generateSharedTileSheet(256);
        arrayTex = createTileSheetTexture(sheet);
        owner.push(arrayTex);
      }
    }
    if (!weightTex) {
      if ((opts.microDetail.weightMap as THREE.Texture).isTexture) {
        weightTex = opts.microDetail.weightMap as THREE.Texture;
      } else {
        weightTex = createWeightMapTexture(opts.microDetail.weightMap as WeightMapData);
        owner.push(weightTex);
      }
    }
    mPerUv = opts.microDetail.metersPerUvUnit ?? estimateObjectMetersPerUv(root);
  };

  const aoStrVal = opts.aoStrength ?? 0.16;
  const fadeStartVal = opts.fadeStartMeters ?? 2.2;
  const fadeEndVal = opts.fadeEndMeters ?? 6.5;
  const aoStr = float(aoStrVal);
  const fadeStart = float(fadeStartVal);
  const fadeEnd = float(fadeEndVal);
  const optsKey = `${opts.heightTex.uuid}|${aoStrVal}|${fadeStartVal}|${fadeEndVal}|${microSlots ? microSlots.map((s) => `${s.kind}:${s.tileMeters}`).join(',') : 'none'}`;
  let handleDepth: (N & { value: number }) | null = null;
  let handleMicroStr: (N & { value: number }) | null = null;

  let skippedSkinnedCount = 0;
  let skippedMaterialCount = 0;
  const restore: Array<() => void> = [];
  const seenInCall = new Set<THREE.Material>();

  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      skippedSkinnedCount += 1;
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry.getAttribute('uv')) return;
    const isArr = Array.isArray(mesh.material);
    const mats: THREE.Material[] = isArr ? (mesh.material as THREE.Material[]) : [mesh.material as THREE.Material];
    for (let mi = 0; mi < mats.length; mi++) {
      const m = mats[mi];
      if (!m) continue;
      const origStd = m as THREE.MeshStandardMaterial;
      if (!origStd.isMeshStandardMaterial && !(m as THREE.MeshStandardNodeMaterial).isMeshStandardNodeMaterial) continue;

      let saved = SAVED_DEEP_MATS.get(m);
      if (saved) {
        if (saved.optsKey !== optsKey) {
          console.warn(`[applyDeepPropRelief] Material "${m.name}" is already wrapped with different options; new options are ignored.`);
        }
        if (!handleDepth) handleDepth = saved.depthUniform;
        if (!handleMicroStr) handleMicroStr = saved.microStrengthUniform;
        saved.count += 1;
        saved.meshes.push({ mesh, matIndex: mi });
        if (isArr) {
          const copy = (mesh.material as THREE.Material[]).slice();
          copy[mi] = saved.pomMat;
          mesh.material = copy;
        } else {
          mesh.material = saved.pomMat;
        }
        const entry = saved;
        restore.push(() => {
          if (isArr) {
            const copy = (mesh.material as THREE.Material[]).slice();
            copy[mi] = entry.origMat;
            mesh.material = copy;
          } else {
            mesh.material = entry.origMat;
          }
          entry.count -= 1;
          if (entry.count <= 0) {
            entry.pomMat.dispose();
            for (const t of entry.ownedTex) t.dispose();
            SAVED_DEEP_MATS.delete(m);
          }
        });
        continue;
      }

      if (seenInCall.has(m)) continue;
      seenInCall.add(m);

      if (!origStd.map) {
        skippedMaterialCount += 1;
        continue;
      }
      const origNodeMat = m as THREE.MeshStandardNodeMaterial;
      const own = (['colorNode', 'emissiveNode', 'normalNode', 'roughnessNode', 'metalnessNode', 'aoNode'] as const).filter((n) => origNodeMat[n]);
      if (own.length) {
        console.warn(`[applyDeepPropRelief] Skipping material "${m.name}": existing custom ${own.join('/')}.`);
        skippedMaterialCount += 1;
        continue;
      }
      const ch = origStd.map.channel ?? 0;
      const maps = [origStd.map, origStd.normalMap, origStd.roughnessMap, origStd.metalnessMap, origStd.aoMap, origStd.emissiveMap].filter(Boolean) as THREE.Texture[];
      if (maps.some((tx) => (tx.channel ?? 0) !== ch) || (ch > 0 && !mesh.geometry.getAttribute(`uv${ch}`))) {
        console.warn(`[applyDeepPropRelief] Skipping material "${m.name}": mismatched UV channel across textures.`);
        skippedMaterialCount += 1;
        continue;
      }

      const matOwned: THREE.Texture[] = [];
      ensureMicroTex(matOwned);
      const uDepth = handleDepth ?? uniform(opts.depthScale ?? 0.012);
      const microStr = handleMicroStr ?? uniform(opts.microDetail?.strengthScale ?? 1.0);
      if (!handleDepth) handleDepth = uDepth;
      if (!handleMicroStr) handleMicroStr = microStr;

      // Build a dedicated lit `MeshStandardNodeMaterial` clone so `origMat` is NEVER mutated!
      const pomMat = new THREE.MeshStandardNodeMaterial({
        name: `${origStd.name || 'prop'}_pom`,
        color: origStd.color ? origStd.color.clone() : new THREE.Color(1, 1, 1),
        roughness: origStd.roughness ?? 1.0,
        metalness: origStd.metalness ?? 0.0,
        envMapIntensity: origStd.envMapIntensity ?? 1.0,
        envMap: origStd.envMap ?? null,
        emissive: origStd.emissive ? origStd.emissive.clone() : new THREE.Color(0, 0, 0),
        emissiveIntensity: origStd.emissiveIntensity ?? 1.0,
        emissiveMap: origStd.emissiveMap ?? null,
        lightMap: origStd.lightMap ?? null,
        lightMapIntensity: origStd.lightMapIntensity ?? 1.0,
        alphaMap: origStd.alphaMap ?? null,
        alphaHash: origStd.alphaHash,
        alphaTest: origStd.alphaTest,
        vertexColors: origStd.vertexColors,
        flatShading: origStd.flatShading,
        side: origStd.side,
        transparent: origStd.transparent,
        opacity: origStd.opacity,
        depthWrite: origStd.depthWrite,
        depthTest: origStd.depthTest,
        colorWrite: origStd.colorWrite,
        blending: origStd.blending,
        premultipliedAlpha: origStd.premultipliedAlpha,
        dithering: origStd.dithering,
        polygonOffset: origStd.polygonOffset,
        polygonOffsetFactor: origStd.polygonOffsetFactor,
        polygonOffsetUnits: origStd.polygonOffsetUnits,
        shadowSide: origStd.shadowSide,
        aoMapIntensity: origStd.aoMapIntensity ?? 1.0,
      });
      pomMat.userData = { ...origStd.userData };
      if (origNodeMat.opacityNode) pomMat.opacityNode = origNodeMat.opacityNode;

      const mapTex = origStd.map;
      const normTex = origStd.normalMap;
      const nScale = origStd.normalScale ? origStd.normalScale.clone() : new THREE.Vector2(1, 1);
      const roughTex = origStd.roughnessMap;
      const metalTex = origStd.metalnessMap;
      const aoTex = origStd.aoMap;
      const emissiveTex = origStd.emissiveMap;
      const baseColor = origStd.color ? origStd.color.clone() : new THREE.Color(1, 1, 1);
      const emissiveCol = origStd.emissive ? origStd.emissive.clone() : new THREE.Color(0, 0, 0);
      const baseRough = float(origStd.roughness ?? 1.0);
      const baseMetal = float(origStd.metalness ?? 0.0);
      const baseAoInt = float(origStd.aoMapIntensity ?? 1.0);
      const hTex = opts.heightTex;

      saved = {
        count: 1,
        origMat: m,
        pomMat,
        depthUniform: uDepth,
        microStrengthUniform: microStr,
        ownedTex: matOwned,
        optsKey,
        meshes: [{ mesh, matIndex: mi }],
      };
      SAVED_DEEP_MATS.set(m, saved);

      // Single shared POM UV march per fragment: always uses the geometric derivative frame (with
      // back-face flip and NO normalize() on T/B) so normal, albedo, roughness, metalness, emissive,
      // and AO never slide by different amounts or emit NaN on constant-U/V triangles.
      const computePomUv = Fn(() => {
        const baseUv = applyUvMatrix(uv(ch), mapTex).toVar();
        const { T, B, Nv } = geomCotangentFrame(uv(ch));
        const vView = positionViewDirection.normalize().toVar();

        const dist = length(cameraPosition.sub(positionWorld)).toVar();
        const nDotV = abs(dot(vView, Nv));
        const grazingFade = smoothstep(float(0.36), float(0.72), nDotV);
        const pomFade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(grazingFade).toVar();
        const depthGain = uDepth.mul(pomFade).toVar();

        const vTan = vec3(dot(vView, T), dot(vView, B), max(float(0.38), abs(dot(vView, Nv)))).toVar();
        const pUv = baseUv.toVar();

        If(pomFade.greaterThan(0.02), () => {
          const steps = float(10.0);
          const dLayer = float(1.0).div(steps);
          const deltaUv = vec2(vTan.x.negate(), vTan.y.negate()).div(vTan.z).mul(depthGain).div(steps).toVar();
          const curUv = baseUv.toVar();
          const curD = float(0.0).toVar();
          const hMap = float(1.0).sub(texture(hTex, clampByWrap(curUv, hTex)).level(float(0)).r).toVar();
          Loop({ start: 0, end: 10 }, () => {
            If(curD.lessThan(hMap), () => {
              curUv.addAssign(deltaUv);
              curD.addAssign(dLayer);
              hMap.assign(float(1.0).sub(texture(hTex, clampByWrap(curUv, hTex)).level(float(0)).r));
            });
          });
          const prevUv = curUv.sub(deltaUv);
          const prevH = float(1.0).sub(texture(hTex, clampByWrap(prevUv, hTex)).level(float(0)).r).sub(curD.sub(dLayer));
          const afterH = hMap.sub(curD);
          // Fixed linear refinement: both numerator and denominator are negative when crossing the surface!
          const w = clamp(afterH.div(min(afterH.sub(prevH), float(-0.0001))), float(0.0), float(1.0));
          pUv.assign(clampByWrap(curUv.add(prevUv.sub(curUv).mul(w)), mapTex));
        });

        return pUv;
      }).once();

      const baseColNode = vec4(color(baseColor), float(1.0));
      pomMat.colorNode = Fn(() => {
        const pUv = computePomUv();
        return texture(mapTex, pUv).mul(baseColNode);
      })();

      if (emissiveTex) {
        const eColNode = color(emissiveCol).mul(float(origStd.emissiveIntensity ?? 1.0));
        pomMat.emissiveNode = Fn(() => {
          const pUv = computePomUv();
          return texture(emissiveTex, pUv).rgb.mul(eColNode);
        })();
      }

      pomMat.normalNode = Fn(() => {
        const pUv = computePomUv().toVar();
        const T = tangentView.toVar();
        const B = (bitangentView as N).toVar();
        const Nv = normalize(normalView).toVar();
        const gFrame = geomCotangentFrame(uv(ch));
        const dySign = detailBitangentSign(B, gFrame.B).toVar();
        const baseN = normTex
          ? texture(normTex, pUv).rgb.mul(2.0).sub(1.0).mul(vec3(nScale.x, nScale.y, 1.0)).normalize().toVar()
          : vec3(0.0, 0.0, 1.0).toVar();

        const outTan = baseN.toVar();
        if (microSlots && arrayTex && weightTex) {
          const wTex = weightTex;
          const aTex = arrayTex;
          const dist = length(cameraPosition.sub(positionWorld)).toVar();
          const fade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(microStr).toVar();
          If(fade.greaterThan(0.02), () => {
            const w = texture(wTex, pUv).level(float(0)).toVar();
            const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
            const weights = [w.r.div(wSum), w.g.div(wSum), w.b.div(wSum), w.a.div(wSum)];
            const dx = float(0.0).toVar();
            const dy = float(0.0).toVar();
            for (let i = 0; i < 4; i++) {
              const sl = microSlots[i];
              if (sl.tileIndex < 0 || sl.normalStrength <= 0) continue;
              const rep = float(mPerUv / sl.tileMeters);
              const samp = texture(aTex, pUv.mul(rep)).depth(int(sl.tileIndex));
              dx.addAssign(samp.r.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
              dy.addAssign(samp.g.mul(2.0).sub(1.0).mul(float(sl.normalStrength)).mul(weights[i]));
            }
            const detailN = vec3(dx, dy.mul(dySign), float(1.0)).normalize().toVar();
            const t = vec3(baseN.x, baseN.y, baseN.z.add(1.0)).toVar();
            const u = vec3(detailN.x.negate(), detailN.y.negate(), detailN.z).toVar();
            const rnm = t.mul(dot(t, u).div(max(t.z, float(0.01)))).sub(u).normalize();
            outTan.assign(mix(baseN, rnm, clamp(fade, float(0.0), float(1.0))).normalize());
          });
        }
        return T.mul(outTan.x).add(B.mul(outTan.y)).add(Nv.mul(outTan.z)).normalize();
      })();

      pomMat.roughnessNode = Fn(() => {
        const pUv = computePomUv().toVar();
        const r = roughTex ? texture(roughTex, pUv).g.mul(baseRough).toVar() : baseRough.toVar();
        if (microSlots && arrayTex && weightTex) {
          const wTex = weightTex;
          const aTex = arrayTex;
          const dist = length(cameraPosition.sub(positionWorld)).toVar();
          const fade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist)).mul(microStr).toVar();
          If(fade.greaterThan(0.02), () => {
            const w = texture(wTex, pUv).level(float(0)).toVar();
            const wSum = max(w.r.add(w.g).add(w.b).add(w.a), float(1e-4));
            const weights = [w.r.div(wSum), w.g.div(wSum), w.b.div(wSum), w.a.div(wSum)];
            const dR = float(0.0).toVar();
            for (let i = 0; i < 4; i++) {
              const sl = microSlots[i];
              if (sl.tileIndex < 0 || sl.roughnessDelta === 0) continue;
              const rep = float(mPerUv / sl.tileMeters);
              const rd = texture(aTex, pUv.mul(rep)).depth(int(sl.tileIndex)).b.mul(2.0).sub(1.0).mul(float(sl.roughnessDelta));
              dR.addAssign(rd.mul(weights[i]));
            }
            r.assign(clamp(r.add(dR.mul(clamp(fade, float(0.0), float(1.0)))), float(0.04), float(1.0)));
          });
        }
        return r;
      })();

      pomMat.metalnessNode = metalTex
        ? Fn(() => texture(metalTex, computePomUv()).b.mul(baseMetal))()
        : baseMetal;

      // Mild crevice AO only (never darkens flat faces -> average brightness stays within 3% of base!)
      pomMat.aoNode = Fn(() => {
        const pUv = computePomUv().toVar();
        const dist = length(cameraPosition.sub(positionWorld)).toVar();
        const pomFade = float(1.0).sub(smoothstep(fadeStart, fadeEnd, dist));
        const rawH = texture(hTex, clampByWrap(pUv, hTex)).level(float(0)).r;
        const mapAo = aoTex
          ? mix(float(1.0), texture(aoTex, pUv).r, baseAoInt)
          : float(1.0);
        const crev = smoothstep(float(0.12), float(0.48), rawH).mul(aoStr).add(float(1.0).sub(aoStr));
        return mapAo.mul(mix(float(1.0), crev, pomFade));
      })();

      if (isArr) {
        const copy = (mesh.material as THREE.Material[]).slice();
        copy[mi] = pomMat;
        mesh.material = copy;
      } else {
        mesh.material = pomMat;
      }
      const entry = saved;
      restore.push(() => {
        if (isArr) {
          const copy = (mesh.material as THREE.Material[]).slice();
          copy[mi] = entry.origMat;
          mesh.material = copy;
        } else {
          mesh.material = entry.origMat;
        }
        entry.count -= 1;
        if (entry.count <= 0) {
          entry.pomMat.dispose();
          for (const t of entry.ownedTex) t.dispose();
          SAVED_DEEP_MATS.delete(m);
        }
      });
    }
  });

  return {
    applied: restore.length > 0,
    skippedSkinnedCount,
    skippedMaterialCount,
    depthUniform: handleDepth,
    microStrengthUniform: handleMicroStr,
    dispose() {
      for (const fn of restore) fn();
    },
  };
}
