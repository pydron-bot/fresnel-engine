/**
 * WebGPU TSL Parallax Occlusion Mapping + low-sun self-shadowing + silhouette relief (`src/experimental/deepSurfaces/material.ts`).
 *
 * Three modes sharing zero extra triangles:
 *   - `flat`  : Before — plain albedo only (zero relief)
 *   - `shade` : Phone  — normal-map shading + crevice AO only (`0` raymarch loops!)
 *   - `pom`   : High   — 12-step POM raymarch + 2-step refine + 4-step grazing self-shadow + silhouette edge clip!
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dFdx, dFdy, Discard, dot, float, Fn, If, Loop, max, min, mix,
  normalWorld, positionWorld, pow, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { DEEP_SURFACE_PRESETS, generateHeightMap } from './heights';
import type { DeepSurfaceKind, DeepSurfaceMode } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface DeepSurfacePack {
  readonly kind: DeepSurfaceKind;
  readonly albedoTex: THREE.DataTexture;
  readonly normalTex: THREE.DataTexture;
  readonly heightTex: THREE.DataTexture;
  dispose(): void;
}

export function createDeepSurfaceTextures(kind: DeepSurfaceKind, size = 256): DeepSurfacePack {
  const data = generateHeightMap(kind, size);
  const mk = (buf: Uint8Array, fmt: THREE.PixelFormat, srgb = false) => {
    const t = new THREE.DataTexture(buf, size, size, fmt);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const hRgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const hv = data.height[i];
    hRgba[i * 4 + 0] = hv; hRgba[i * 4 + 1] = hv; hRgba[i * 4 + 2] = hv; hRgba[i * 4 + 3] = 255;
  }
  const albedoTex = mk(data.albedo, THREE.RGBAFormat, true);
  const normalTex = mk(data.normal, THREE.RGBAFormat, false);
  const heightTex = mk(hRgba, THREE.RGBAFormat, false);
  return {
    kind,
    albedoTex,
    normalTex,
    heightTex,
    dispose() { albedoTex.dispose(); normalTex.dispose(); heightTex.dispose(); },
  };
}

export interface DeepSurfaceUniforms {
  readonly uMode: N & { value: number }; // 0=flat, 1=shade (Phone), 2=pom (High)
  readonly uDepthScale: N & { value: number };
  readonly uSunDir: N & { value: THREE.Vector3 };
  readonly uRepeat: N & { value: THREE.Vector2 };
  setMode(mode: DeepSurfaceMode): void;
}

export function createDeepSurfaceUniforms(initialMode: DeepSurfaceMode = 'pom', depthScale = 0.08): DeepSurfaceUniforms {
  const uMode = uniform(initialMode === 'flat' ? 0 : initialMode === 'shade' ? 1 : 2);
  const uDepthScale = uniform(depthScale);
  const uSunDir = uniform(new THREE.Vector3(0.76, 0.24, 0.60).normalize());
  const uRepeat = uniform(new THREE.Vector2(1, 1));
  return {
    uMode,
    uDepthScale,
    uSunDir,
    uRepeat,
    setMode(m) { uMode.value = m === 'flat' ? 0 : m === 'shade' ? 1 : 2; },
  };
}

/**
 * Tangent-space cotangent frame (`dFdx`/`dFdy`) POM + low-sun self-shadow + optional edge silhouette clipping!
 * Works on ANY UV-mapped box, plane, or cylinder with zero extra geometry.
 */
export function makeDeepSurfaceMaterial(
  pack: DeepSurfacePack,
  u: DeepSurfaceUniforms,
  opts?: {
    repeat?: [number, number];
    clipSilhouette?: boolean;
    depthScale?: number;
    ambient?: [number, number, number];
    sunColor?: [number, number, number];
    tint?: [number, number, number];
    aoStrength?: number;
    specGain?: number;
    selfShadowStrength?: number;
  },
): THREE.MeshBasicNodeMaterial {
  const preset = DEEP_SURFACE_PRESETS[pack.kind];
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.lights = false;
  mat.side = THREE.DoubleSide;
  const clipSil = !!opts?.clipSilhouette;

  const rep = vec2(...(opts?.repeat ?? [1, 1]));
  const depthGain = float(opts?.depthScale ?? preset.depthScale).mul(u.uDepthScale.div(0.08));
  const amb = vec3(...(opts?.ambient ?? [0.16, 0.19, 0.26]));
  const sunCol = vec3(...(opts?.sunColor ?? [1.18, 0.96, 0.72]));
  const tintCol = vec3(...(opts?.tint ?? [1.0, 1.0, 1.0]));
  const aoStr = float(opts?.aoStrength ?? 0.68);
  const specG = float(opts?.specGain ?? 0.45);
  const shStr = float(opts?.selfShadowStrength ?? 0.92);

  // Single-pass fragment evaluation (ZERO duplicate raymarch loops!)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).fragmentNode = Fn(() => {
    const wp = positionWorld.toVar();
    const wn = normalWorld.normalize().toVar();
    const vWorld = cameraPosition.sub(wp).normalize().toVar();
    const baseUv = uv().mul(rep).toVar();

    // Screen-space cotangent basis (T, B, N) — zero tangent vertex attribute required!
    const dp1 = dFdx(wp).toVar();
    const dp2 = dFdy(wp).toVar();
    const duv1 = dFdx(baseUv).toVar();
    const duv2 = dFdy(baseUv).toVar();
    const r = float(1.0).div(max(abs(duv1.x.mul(duv2.y).sub(duv2.x.mul(duv1.y))), float(1e-5)));
    const rawT = dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(r);
    const rawB = dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(r);
    const T = rawT.sub(wn.mul(dot(wn, rawT))).normalize().toVar();
    const B = rawB.sub(wn.mul(dot(wn, rawB))).normalize().toVar();

    // Project view & sun directions into tangent space (clamped z prevents grazing UV stretching!)
    const vTan = vec3(dot(vWorld, T), dot(vWorld, B), max(float(0.36), abs(dot(vWorld, wn)))).toVar();
    const lTan = vec3(dot(u.uSunDir, T), dot(u.uSunDir, B), dot(u.uSunDir, wn)).toVar();

    const pUv = baseUv.toVar();
    const hitDepth = float(0.0).toVar();
    const alpha = float(1.0).toVar();

    // Mode 2 (`High`): 10-step linear POM + 2-step midpoint refine!
    If(u.uMode.greaterThan(1.5), () => {
      const steps = float(10.0);
      const dLayer = float(1.0).div(steps);
      const deltaUv = vTan.xy.negate().div(vTan.z).mul(depthGain).div(steps).toVar();
      const curUv = baseUv.toVar();
      const curD = float(0.0).toVar();
      const hMap = float(1.0).sub(texture(pack.heightTex, curUv).level(float(0)).r).toVar();
      Loop({ start: 0, end: 10 }, () => {
        If(curD.lessThan(hMap), () => {
          curUv.addAssign(deltaUv);
          curD.addAssign(dLayer);
          hMap.assign(float(1.0).sub(texture(pack.heightTex, curUv).level(float(0)).r));
        });
      });
      // Linear interpolation between last two steps for silky smooth brick walls!
      const prevUv = curUv.sub(deltaUv);
      const prevH = float(1.0).sub(texture(pack.heightTex, prevUv).level(float(0)).r).sub(curD.sub(dLayer));
      const afterH = hMap.sub(curD);
      const w = clamp(afterH.div(min(afterH.sub(prevH), float(-0.0001))), float(0.0), float(1.0));
      pUv.assign(curUv.add(prevUv.sub(curUv).mul(w)));
      hitDepth.assign(clamp(mix(curD, curD.sub(dLayer), w), float(0.0), float(1.0)));

      if (clipSil) {
        // Silhouette edge break: clip rays that march off the recessed edge of the surface!
        const outOfBounds = pUv.x.lessThan(0.0).or(pUv.x.greaterThan(rep.x))
          .or(pUv.y.lessThan(0.0)).or(pUv.y.greaterThan(rep.y));
        const edgeBand = smoothstep(0.90, 0.99, baseUv.y.div(rep.y));
        const edgeH = texture(pack.heightTex, pUv).level(float(0)).r;
        Discard(outOfBounds.or(edgeBand.mul(float(1.0).sub(edgeH)).greaterThan(0.24)));
      }
    });

    const alb = texture(pack.albedoTex, pUv).rgb.mul(tintCol).toVar();
    const rawH = texture(pack.heightTex, pUv).r;
    const tn = texture(pack.normalTex, pUv).rgb.mul(2.0).sub(1.0).toVar();

    // Soft crevice ambient occlusion deep inside joints/fissures
    const ao = mix(float(1.0), smoothstep(float(0.0), float(0.68), rawH).mul(aoStr).add(float(1.0).sub(aoStr)), smoothstep(float(0.5), float(1.0), u.uMode));

    // Surface normal: flat geometric normal (`mode = 0`) vs tangent-perturbed normal (`mode >= 1`)
    const surfN = mix(wn, T.mul(tn.x).add(B.mul(tn.y)).add(wn.mul(tn.z)).normalize(), smoothstep(float(0.5), float(1.0), u.uMode)).normalize();
    const nDotL = max(float(0.0), dot(surfN, u.uSunDir)).toVar();

    // Low-sun self-shadow march (`High` mode ONLY — 4 crisp steps along tangent sun ray!)
    const selfSh = float(1.0).toVar();
    If(u.uMode.greaterThan(1.5).and(lTan.z.greaterThan(0.03)).and(nDotL.greaterThan(0.01)), () => {
      const shStep = lTan.xy.div(max(lTan.z, float(0.18))).mul(depthGain).mul(0.30).toVar();
      const sUv = pUv.toVar();
      const curZ = hitDepth.toVar();
      const occ = float(0.0).toVar();
      for (let s = 1; s <= 4; s++) {
        sUv.addAssign(shStep);
        curZ.subAssign(float(0.21));
        const sampleD = float(1.0).sub(texture(pack.heightTex, sUv).level(float(0)).r);
        occ.assign(max(occ, clamp(curZ.sub(sampleD).mul(3.4), float(0.0), float(1.0)).mul(float(1.0).sub(float(s).mul(0.14)))));
      }
      selfSh.assign(clamp(float(1.0).sub(occ.mul(shStr)), float(0.18), float(1.0)));
    });

    // Subtle specular glint on raised wet cobbles / carved stone
    const hVec = u.uSunDir.add(vWorld).normalize();
    const rough = mix(float(preset.creviceRoughness), float(preset.roughness), rawH);
    const shin = float(1.0).sub(rough).mul(64.0).add(4.0);
    const spec = pow(max(float(0.0), dot(surfN, hVec)), shin).mul(float(1.0).sub(rough)).mul(specG).mul(selfSh);

    const lit = alb.mul(amb.mul(ao).add(sunCol.mul(nDotL).mul(selfSh).mul(ao))).add(sunCol.mul(spec));
    return vec4(lit, alpha);
  })();
  return mat;
}
