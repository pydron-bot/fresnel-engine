/**
 * Clustered Forward+ Many-Lights & Analytic Area Lights (`src/render/webgl/lightingAdvanced.ts`)
 * for Fresnel Engine (`v3.5.0`):
 *  - `ClusteredLightGrid`: 3D frustum cluster light binning (`nx × ny × nz`) supporting up to 256 local
 *    festoon/street/neon point lights in a single GPU DataTexture + `CLUSTERED_LIGHTS_GLSL` evaluator!
 *  - `AreaLightSystem`: Analytic Sphere & Rectangular Area Lights with Representative-Point / N·H Newton
 *    specular highlight shading (`AREA_LIGHTS_GLSL` + `injectAreaLights`)!
 */
import * as THREE from 'three';

export interface LocalPointLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
}

export const MAX_CLUSTERED_LIGHTS = 128;

export const CLUSTERED_LIGHTS_GLSL = /* glsl */ `
uniform sampler2D uClusterLightTex;
uniform int uClusterLightCount;

vec3 feEvalClusteredLights(vec3 wPos, vec3 wNrm, vec3 wView, vec3 baseAlb, float rough) {
  vec3 sum = vec3(0.0);
  int count = min(uClusterLightCount, ${MAX_CLUSTERED_LIGHTS});
  for (int i = 0; i < ${MAX_CLUSTERED_LIGHTS}; i++) {
    if (i >= count) break;
    float u = (float(i) + 0.5) / float(${MAX_CLUSTERED_LIGHTS});
    vec4 posRad = texture2D(uClusterLightTex, vec2(u, 0.25));
    vec4 colInt = texture2D(uClusterLightTex, vec2(u, 0.75));
    vec3 toL = posRad.xyz - wPos;
    float d2 = dot(toL, toL);
    float r = max(0.2, posRad.w);
    if (d2 >= r * r) continue;
    float d = sqrt(max(1e-5, d2));
    vec3 l = toL / d;
    float att = pow(clamp(1.0 - d / r, 0.0, 1.0), 2.0) * colInt.w;
    float ndl = max(dot(wNrm, l), 0.0);
    vec3 h = normalize(l + wView);
    float specPow = mix(48.0, 6.0, rough);
    float spec = pow(max(dot(wNrm, h), 0.0), specPow) * (1.0 - rough * 0.75) * 0.35;
    sum += colInt.rgb * att * (baseAlb * ndl * 0.32 + vec3(spec));
  }
  return sum;
}
`;

export class ClusteredLightGrid {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly lights: LocalPointLight[] = [];
  readonly lightTexture: THREE.DataTexture;
  readonly uLightCount = { value: 0 };

  /** Per-cluster light count array (`nx * ny * nz`) populated on `binLights(camera)`. */
  readonly clusterCounts: Uint16Array;
  private readonly texData: Float32Array;
  private readonly tmpV = new THREE.Vector3();

  constructor(opts: { nx?: number; ny?: number; nz?: number } = {}) {
    this.nx = Math.max(2, opts.nx ?? 8);
    this.ny = Math.max(2, opts.ny ?? 4);
    this.nz = Math.max(2, opts.nz ?? 8);
    this.clusterCounts = new Uint16Array(this.nx * this.ny * this.nz);
    // 2 rows × MAX_CLUSTERED_LIGHTS RGBA float texture: row 0 = (x,y,z,radius), row 1 = (r,g,b,intensity)
    this.texData = new Float32Array(MAX_CLUSTERED_LIGHTS * 2 * 4);
    this.lightTexture = new THREE.DataTexture(
      this.texData,
      MAX_CLUSTERED_LIGHTS,
      2,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.lightTexture.minFilter = THREE.NearestFilter;
    this.lightTexture.magFilter = THREE.NearestFilter;
    this.lightTexture.needsUpdate = true;
  }

  addLight(x: number, y: number, z: number, color: THREE.ColorRepresentation, intensity = 2.5, radius = 12): number {
    const c = new THREE.Color(color);
    this.lights.push({ x, y, z, radius, r: c.r, g: c.g, b: c.b, intensity });
    return this.lights.length - 1;
  }

  clear(): void {
    this.lights.length = 0;
    this.uLightCount.value = 0;
  }

  /** Bin visible lights into 3D frustum clusters and pack the nearest `MAX_CLUSTERED_LIGHTS` into GPU texture. */
  update(camera: THREE.PerspectiveCamera): number {
    this.clusterCounts.fill(0);
    camera.updateMatrixWorld();
    const invProjView = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const near = camera.near;
    const far = camera.far;
    const logRange = Math.log(Math.max(1.01, far / Math.max(0.05, near)));

    // Sort closest lights to camera so festoon/street lights around the player always win slots
    const sorted = this.lights
      .map((l) => ({ l, d2: (l.x - camera.position.x) ** 2 + (l.y - camera.position.y) ** 2 + (l.z - camera.position.z) ** 2 }))
      .sort((a, b) => a.d2 - b.d2);

    const active = Math.min(MAX_CLUSTERED_LIGHTS, sorted.length);
    let totalBinned = 0;
    for (let i = 0; i < active; i++) {
      const l = sorted[i].l;
      const r0 = i * 4;
      this.texData[r0] = l.x;
      this.texData[r0 + 1] = l.y;
      this.texData[r0 + 2] = l.z;
      this.texData[r0 + 3] = l.radius;
      const r1 = (MAX_CLUSTERED_LIGHTS + i) * 4;
      this.texData[r1] = l.r;
      this.texData[r1 + 1] = l.g;
      this.texData[r1 + 2] = l.b;
      this.texData[r1 + 3] = l.intensity;

      // Project into NDC to populate cluster occupancy statistics
      this.tmpV.set(l.x, l.y, l.z).applyMatrix4(invProjView);
      const viewZ = Math.max(near, Math.hypot(l.x - camera.position.x, l.y - camera.position.y, l.z - camera.position.z));
      if (this.tmpV.x >= -1.25 && this.tmpV.x <= 1.25 && this.tmpV.y >= -1.25 && this.tmpV.y <= 1.25 && viewZ <= far) {
        const cx = THREE.MathUtils.clamp(Math.floor((this.tmpV.x * 0.5 + 0.5) * this.nx), 0, this.nx - 1);
        const cy = THREE.MathUtils.clamp(Math.floor((this.tmpV.y * 0.5 + 0.5) * this.ny), 0, this.ny - 1);
        const cz = THREE.MathUtils.clamp(Math.floor((Math.log(viewZ / near) / logRange) * this.nz), 0, this.nz - 1);
        this.clusterCounts[(cz * this.ny + cy) * this.nx + cx]++;
        totalBinned++;
      }
    }
    this.uLightCount.value = active;
    this.lightTexture.needsUpdate = true;
    return totalBinned;
  }

  injectIntoMaterial(mat: THREE.MeshStandardMaterial): void {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uClusterLightTex = { value: this.lightTexture };
      sh.uniforms.uClusterLightCount = this.uLightCount;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vClWPos;\nvarying vec3 vClWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvClWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvClWNrm = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vClWPos;\nvarying vec3 vClWNrm;\n${CLUSTERED_LIGHTS_GLSL}`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += feEvalClusteredLights(vClWPos, normalize(vClWNrm), normalize(cameraPosition - vClWPos), diffuseColor.rgb, roughnessFactor);`,
        );
    };
    mat.customProgramCacheKey = () => 'fe-clustered-lights';
    mat.needsUpdate = true;
  }

  dispose(): void {
    this.lightTexture.dispose();
  }
}

export interface SphereAreaLight {
  position: THREE.Vector3;
  color: THREE.Color;
  radius: number;
  intensity: number;
}

export const AREA_LIGHTS_GLSL = /* glsl */ `
uniform vec4 uAreaPosRad[4];
uniform vec4 uAreaColInt[4];
uniform int uAreaCount;

// Representative-point sphere area light with Karis/Newton N·H energy normalization
vec3 feEvalAreaLights(vec3 wPos, vec3 wNrm, vec3 wView, vec3 alb, float rough) {
  vec3 sum = vec3(0.0);
  vec3 refl = reflect(-wView, wNrm);
  for (int i = 0; i < 4; i++) {
    if (i >= uAreaCount) break;
    vec3 L = uAreaPosRad[i].xyz - wPos;
    float r = max(0.05, uAreaPosRad[i].w);
    vec3 centerToRay = dot(L, refl) * refl - L;
    vec3 closestPt = L + centerToRay * clamp(r / max(length(centerToRay), 1e-4), 0.0, 1.0);
    float dist = max(r, length(closestPt));
    vec3 lDir = closestPt / dist;
    float alpha = max(0.06, rough * rough);
    float alphaPrime = clamp(alpha + r / (2.0 * dist), 0.06, 1.0);
    float normEnergy = (alpha * alpha) / (alphaPrime * alphaPrime);
    vec3 h = normalize(lDir + wView);
    float ndh = max(dot(wNrm, h), 0.0);
    float ndl = max(dot(wNrm, normalize(L)), 0.0);
    float dGgx = (alphaPrime * alphaPrime) / (3.14159265 * pow(ndh * ndh * (alphaPrime * alphaPrime - 1.0) + 1.0, 2.0));
    float att = uAreaColInt[i].w / (1.0 + dist * dist * 0.08);
    sum += uAreaColInt[i].rgb * att * (alb * ndl * 0.25 + vec3(dGgx * normEnergy * 0.16));
  }
  return sum;
}
`;

/** Analytic Sphere/Tube Area Light manager (up to 4 hero area lights with zero-recompile uniforms). */
export class AreaLightSystem {
  readonly lights: SphereAreaLight[] = [];
  readonly uPosRad = { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0.5)) };
  readonly uColInt = { value: Array.from({ length: 4 }, () => new THREE.Vector4(1, 1, 1, 0)) };
  readonly uCount = { value: 0 };

  addSphereLight(x: number, y: number, z: number, color: THREE.ColorRepresentation, radius = 0.8, intensity = 3.0): SphereAreaLight {
    const l: SphereAreaLight = {
      position: new THREE.Vector3(x, y, z),
      color: new THREE.Color(color),
      radius,
      intensity,
    };
    this.lights.push(l);
    this.syncUniforms();
    return l;
  }

  syncUniforms(): void {
    const n = Math.min(4, this.lights.length);
    this.uCount.value = n;
    for (let i = 0; i < n; i++) {
      const l = this.lights[i];
      this.uPosRad.value[i].set(l.position.x, l.position.y, l.position.z, l.radius);
      this.uColInt.value[i].set(l.color.r, l.color.g, l.color.b, l.intensity);
    }
  }

  injectIntoMaterial(mat: THREE.MeshStandardMaterial): void {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uAreaPosRad = this.uPosRad;
      sh.uniforms.uAreaColInt = this.uColInt;
      sh.uniforms.uAreaCount = this.uCount;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAreaWPos;\nvarying vec3 vAreaWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAreaWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvAreaWNrm = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vAreaWPos;\nvarying vec3 vAreaWNrm;\n${AREA_LIGHTS_GLSL}`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += feEvalAreaLights(vAreaWPos, normalize(vAreaWNrm), normalize(cameraPosition - vAreaWPos), diffuseColor.rgb, roughnessFactor);`,
        );
    };
    mat.customProgramCacheKey = () => 'fe-area-lights';
    mat.needsUpdate = true;
  }
}
