/**
 * Advanced Physically-Based Material & Surface Shaders (`src/render/webgl/advancedMaterials.ts`) for Fresnel Engine (`v3.4.0`):
 *  - Parallax Occlusion Mapping (`POM_GLSL`, `applyPomMaterial`) with linear raymarch, secant refinement & self-shadowing
 *  - Interior-Mapped 3D Building Windows (`INTERIOR_MAPPING_GLSL`, `applyInteriorMapping`) — ray-box parallax rooms
 *  - Advanced BRDF Extensions (`ADVANCED_BRDF_GLSL`, `applyAdvancedBrdf`):
 *      * Multi-Scatter GGX (Kulla-Conty energy compensation on rough conductors/dielectrics)
 *      * Spectral Thin-Film Iridescence (Airy interference, oil slicks, soap bubbles, anodized coatings)
 *      * Charlie Sheen Cloth BRDF (velvet, microfiber, woven fabrics)
 *      * Burley Subsurface Scattering (SSS diffusion wrap for foliage, skin, wax & marble)
 */
import * as THREE from 'three';

export const POM_GLSL = /* glsl */ `
vec2 feParallaxOcclusion(
  sampler2D heightTex,
  vec2 uv,
  vec3 viewDirTS,
  float heightScale,
  int maxSteps,
  out float outLayerDepth
) {
  float ndv = clamp(abs(viewDirTS.z), 0.12, 1.0);
  int steps = int(mix(float(maxSteps), max(4.0, float(maxSteps) * 0.45), ndv));
  float layerStep = 1.0 / float(steps);
  float curLayer = 0.0;
  vec2 deltaUv = (viewDirTS.xy / max(viewDirTS.z, 0.25)) * heightScale * layerStep;
  vec2 curUv = uv;
  float curH = 1.0 - texture2D(heightTex, curUv).r;

  for (int i = 0; i < 24; i++) {
    if (i >= steps || curLayer >= curH) break;
    curUv -= deltaUv;
    curH = 1.0 - texture2D(heightTex, curUv).r;
    curLayer += layerStep;
  }

  // Linear secant refinement between final two layers (eliminates stair-stepping)
  vec2 prevUv = curUv + deltaUv;
  float afterD = curH - curLayer;
  float beforeD = (1.0 - texture2D(heightTex, prevUv).r) - (curLayer - layerStep);
  float w = clamp(afterD / max(1e-4, afterD - beforeD), 0.0, 1.0);
  outLayerDepth = mix(curLayer, curLayer - layerStep, w);
  return mix(curUv, prevUv, w);
}

float fePomSelfShadow(sampler2D heightTex, vec2 uv, vec3 lightDirTS, float heightScale, float startDepth) {
  if (lightDirTS.z <= 0.05) return 0.35;
  float layerStep = 0.16;
  vec2 stepUv = (lightDirTS.xy / max(lightDirTS.z, 0.28)) * heightScale * layerStep;
  float curD = startDepth - layerStep;
  vec2 curUv = uv + stepUv;
  float occ = 0.0;
  for (int i = 0; i < 6; i++) {
    if (curD <= 0.0) break;
    float h = 1.0 - texture2D(heightTex, curUv).r;
    if (h < curD) occ = max(occ, (curD - h) * (1.0 - float(i) * 0.14));
    curD -= layerStep;
    curUv += stepUv;
  }
  return clamp(1.0 - occ * 2.4, 0.28, 1.0);
}
`;

export const INTERIOR_MAPPING_GLSL = /* glsl */ `
vec3 feInteriorRoomSample(vec2 cellUv, vec2 roomId, vec3 viewDirTS, float roomDepth, float nightAmount) {
  // Ray-box intersection inside unit room cell [0..1] x [0..1] x [-roomDepth..0]
  vec3 ro = vec3(cellUv, 0.0);
  vec3 rd = normalize(vec3(viewDirTS.x, viewDirTS.y, -max(0.15, abs(viewDirTS.z))));
  vec3 invRd = 1.0 / (rd + vec3(1e-5));

  vec3 t0 = (vec3(0.0, 0.0, -roomDepth) - ro) * invRd;
  vec3 t1 = (vec3(1.0, 1.0, 0.0) - ro) * invRd;
  vec3 tMax = max(t0, t1);
  float tHit = min(min(tMax.x, tMax.y), tMax.z);
  vec3 hp = ro + rd * tHit;

  float seed = fract(sin(dot(roomId, vec2(127.1, 311.7))) * 43758.5453);
  float lit = step(0.42, seed);
  vec3 tint = mix(vec3(1.0, 0.82, 0.56), vec3(0.72, 0.88, 1.0), step(0.74, seed));

  // Ceiling (hp.y near 1), Floor (hp.y near 0), Back wall (hp.z near -roomDepth), Side walls
  vec3 wallCol = vec3(0.28, 0.30, 0.34);
  if (hp.y > 0.96) {
    // Glowing recessed ceiling light panel
    float panel = step(0.25, hp.x) * step(hp.x, 0.75) * step(-roomDepth * 0.8, hp.z) * step(hp.z, -roomDepth * 0.2);
    wallCol = mix(vec3(0.32, 0.34, 0.38), tint * 2.4, panel * lit);
  } else if (hp.y < 0.04) {
    float rug = step(0.18, hp.x) * step(hp.x, 0.82);
    wallCol = mix(vec3(0.16, 0.14, 0.13), vec3(0.22, 0.25, 0.32), rug);
  } else if (hp.z < -roomDepth + 0.04) {
    // Back wall with subtle framed artwork / shelving silhouette
    float shelf = step(0.45, hp.y) * step(hp.y, 0.52) * step(0.2, hp.x) * step(hp.x, 0.8);
    wallCol = mix(vec3(0.26, 0.27, 0.30), vec3(0.14, 0.15, 0.18), shelf);
  } else {
    wallCol = vec3(0.22, 0.24, 0.28);
  }

  float depthFade = exp(hp.z * 0.55);
  float lightBoost = mix(0.22, 0.85 + nightAmount * 1.35, lit);
  return wallCol * tint * depthFade * lightBoost;
}
`;

export const ADVANCED_BRDF_GLSL = /* glsl */ `
// Thin-Film Spectral Iridescence (Belcour / Airy 3-band approximation)
vec3 feThinFilmEval(float ndv, float thicknessNm, float filmIor) {
  float cosT = sqrt(max(0.0, 1.0 - (1.0 - ndv * ndv) / max(1.0, filmIor * filmIor)));
  float opd = 2.0 * filmIor * thicknessNm * cosT;
  vec3 lambda = vec3(650.0, 510.0, 475.0);
  vec3 phase = (6.2831853 * opd) / lambda + vec3(3.14159265);
  return 0.5 + 0.5 * cos(phase);
}

// Kulla-Conty Multi-Scatter GGX energy compensation factor
vec3 feMultiScatterBoost(vec3 f0, float roughness, float ndv) {
  float r2 = roughness * roughness;
  float eApprox = clamp(1.0 - r2 * (0.28 + 0.52 * (1.0 - ndv)), 0.15, 1.0);
  float fEss = (1.0 - eApprox) / max(0.05, eApprox);
  vec3 fAvg = f0 + (1.0 - f0) / 21.0;
  return f0 * fAvg * fEss * 0.65;
}

// Charlie Cloth Sheen BRDF (Estevez & Kulla 2017)
float feCharlieSheen(float ndh, float roughness) {
  float invR = 1.0 / max(0.08, roughness * roughness);
  float sin2 = max(0.0, 1.0 - ndh * ndh);
  return (2.0 + invR) * pow(sin2, invR * 0.5) / 6.2831853;
}

// Burley-style Wrap Subsurface Scattering diffuse boost
vec3 feBurleySss(vec3 n, vec3 l, vec3 v, vec3 sssTint, float wrap) {
  float ndl = dot(n, l);
  float wrapDiff = clamp((ndl + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
  float backScatter = pow(clamp(dot(v, -l + n * 0.35), 0.0, 1.0), 3.0) * 0.55;
  return sssTint * (wrapDiff * 0.45 + backScatter);
}
`;

export interface PomMaterialOptions {
  heightScale?: number;
  maxSteps?: number;
  selfShadow?: boolean;
  sunDir?: THREE.Vector3;
}

/** Upgrade any MeshStandardMaterial with Steep Parallax Occlusion Mapping + optional self-shadowing. */
export function applyPomMaterial(
  mat: THREE.MeshStandardMaterial,
  heightMap: THREE.Texture,
  opts: PomMaterialOptions = {},
): { uHeightScale: { value: number }; uSunDir: { value: THREE.Vector3 } } {
  const uHeightScale = { value: opts.heightScale ?? 0.045 };
  const uSunDir = { value: (opts.sunDir ?? new THREE.Vector3(0.5, 0.7, 0.5)).clone().normalize() };
  const steps = Math.max(4, Math.min(24, Math.round(opts.maxSteps ?? 12)));
  const selfShadow = opts.selfShadow ?? true;

  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPomHeight = { value: heightMap };
    sh.uniforms.uPomScale = uHeightScale;
    sh.uniforms.uPomSunDir = uSunDir;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPomWPos;\nvarying vec3 vPomWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPomWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPomWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uPomHeight;
uniform float uPomScale;
uniform vec3 uPomSunDir;
varying vec3 vPomWPos;
varying vec3 vPomWNrm;
${POM_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
vec3 pomN = normalize(vPomWNrm);
vec3 pomUp = abs(pomN.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
vec3 pomT = normalize(cross(pomUp, pomN));
vec3 pomB = cross(pomN, pomT);
mat3 pomTBN = mat3(pomT, pomB, pomN);
vec3 pomV = normalize(cameraPosition - vPomWPos);
vec3 pomVTS = normalize(vec3(dot(pomV, pomT), dot(pomV, pomB), dot(pomV, pomN)));
float pomDepth = 0.0;
vec2 pomUv = feParallaxOcclusion(uPomHeight, vMapUv, pomVTS, uPomScale, ${steps}, pomDepth);
vec4 sampledDiffuseColor = texture2D(map, pomUv);
${selfShadow ? 'vec3 pomLTS = normalize(vec3(dot(uPomSunDir, pomT), dot(uPomSunDir, pomB), dot(uPomSunDir, pomN)));\nsampledDiffuseColor.rgb *= fePomSelfShadow(uPomHeight, pomUv, pomLTS, uPomScale, pomDepth);' : ''}
diffuseColor *= sampledDiffuseColor;
#endif`,
      );
  };
  mat.customProgramCacheKey = () => `fe-pom-${steps}-${selfShadow ? 1 : 0}`;
  mat.needsUpdate = true;
  return { uHeightScale, uSunDir };
}

export interface InteriorMappingOptions {
  roomsPerTile?: number;
  roomDepth?: number;
  nightIntensity?: number;
}

/** Upgrade a glass facade material with 3D ray-box parallax Interior Mapping behind windows. */
export function applyInteriorMapping(
  mat: THREE.MeshStandardMaterial,
  opts: InteriorMappingOptions = {},
): { uNight: { value: number }; uRoomDepth: { value: number } } {
  const uNight = { value: opts.nightIntensity ?? 0.65 };
  const uRoomDepth = { value: opts.roomDepth ?? 0.75 };
  const rooms = opts.roomsPerTile ?? 6.0;

  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uIntNight = uNight;
    sh.uniforms.uIntDepth = uRoomDepth;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIntWPos;\nvarying vec3 vIntWNrm;\nvarying vec2 vIntUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIntWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvIntWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvIntUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uIntNight;
uniform float uIntDepth;
varying vec3 vIntWPos;
varying vec3 vIntWNrm;
varying vec2 vIntUv;
${INTERIOR_MAPPING_GLSL}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 intN = normalize(vIntWNrm);
if (abs(intN.y) < 0.7) {
  vec3 intT = normalize(cross(vec3(0.0, 1.0, 0.0), intN));
  vec3 intB = cross(intN, intT);
  vec3 intV = normalize(cameraPosition - vIntWPos);
  vec3 intVTS = vec3(dot(intV, intT), dot(intV, intB), dot(intV, intN));
  vec2 grid = vIntUv * ${rooms.toFixed(2)};
  vec2 cellUv = fract(grid);
  vec2 roomId = floor(grid);
  float paneMask = step(0.08, cellUv.x) * step(cellUv.x, 0.92) * step(0.10, cellUv.y) * step(cellUv.y, 0.90);
  vec3 roomCol = feInteriorRoomSample(cellUv, roomId, intVTS, uIntDepth, uIntNight);
  totalEmissiveRadiance += roomCol * paneMask;
}`,
      );
  };
  mat.customProgramCacheKey = () => `fe-interior-${rooms.toFixed(1)}`;
  mat.needsUpdate = true;
  return { uNight, uRoomDepth };
}

export interface AdvancedBrdfOptions {
  multiScatter?: boolean;
  thinFilmStrength?: number;
  thinFilmThicknessNm?: number;
  thinFilmIor?: number;
  charlieSheen?: number;
  sheenColor?: THREE.ColorRepresentation;
  burleySss?: number;
  sssColor?: THREE.ColorRepresentation;
  sunDir?: THREE.Vector3;
}

/** Inject Multi-Scatter GGX, Thin-Film Iridescence, Charlie Cloth Sheen & Burley SSS into a PBR material. */
export function applyAdvancedBrdf(
  mat: THREE.MeshStandardMaterial,
  opts: AdvancedBrdfOptions = {},
): { uSunDir: { value: THREE.Vector3 }; uThinFilmThickness: { value: number } } {
  const uSunDir = { value: (opts.sunDir ?? new THREE.Vector3(0.45, 0.75, 0.45)).clone().normalize() };
  const uThinFilmThickness = { value: opts.thinFilmThicknessNm ?? 420 };
  const multiScatter = opts.multiScatter ?? true;
  const thinFilmStrength = opts.thinFilmStrength ?? 0;
  const thinFilmIor = opts.thinFilmIor ?? 1.45;
  const charlieSheen = opts.charlieSheen ?? 0;
  const sheenCol = new THREE.Color(opts.sheenColor ?? 0xd8e8ff);
  const burleySss = opts.burleySss ?? 0;
  const sssCol = new THREE.Color(opts.sssColor ?? 0xff7b54);

  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBrdfSun = uSunDir;
    sh.uniforms.uBrdfFilmNm = uThinFilmThickness;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBrdfWPos;\nvarying vec3 vBrdfWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrdfWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvBrdfWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uBrdfSun;
uniform float uBrdfFilmNm;
varying vec3 vBrdfWPos;
varying vec3 vBrdfWNrm;
${ADVANCED_BRDF_GLSL}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 bN = normalize(vBrdfWNrm);
vec3 bV = normalize(cameraPosition - vBrdfWPos);
vec3 bL = normalize(uBrdfSun);
vec3 bH = normalize(bV + bL);
float bNdv = max(dot(bN, bV), 0.001);
float bNdh = max(dot(bN, bH), 0.001);
${multiScatter ? 'totalEmissiveRadiance += feMultiScatterBoost(mix(vec3(0.04), diffuseColor.rgb, metalnessFactor), roughnessFactor, bNdv) * 0.45;' : ''}
${thinFilmStrength > 0 ? `float filmFres = pow(1.0 - bNdv, 2.2); totalEmissiveRadiance += feThinFilmEval(bNdv, uBrdfFilmNm, ${thinFilmIor.toFixed(2)}) * ${(thinFilmStrength).toFixed(3)} * (0.25 + 0.75 * filmFres);` : ''}
${charlieSheen > 0 ? `totalEmissiveRadiance += vec3(${sheenCol.r.toFixed(3)}, ${sheenCol.g.toFixed(3)}, ${sheenCol.b.toFixed(3)}) * feCharlieSheen(bNdh, max(0.15, roughnessFactor)) * ${(charlieSheen * 0.35).toFixed(3)} * max(0.2, dot(bN, bL));` : ''}
${burleySss > 0 ? `totalEmissiveRadiance += diffuseColor.rgb * feBurleySss(bN, bL, bV, vec3(${sssCol.r.toFixed(3)}, ${sssCol.g.toFixed(3)}, ${sssCol.b.toFixed(3)}), 0.65) * ${burleySss.toFixed(3)};` : ''}`,
      );
  };
  mat.customProgramCacheKey = () =>
    `fe-brdf-${multiScatter ? 1 : 0}-${thinFilmStrength.toFixed(2)}-${charlieSheen.toFixed(2)}-${burleySss.toFixed(2)}`;
  mat.needsUpdate = true;
  return { uSunDir, uThinFilmThickness };
}
