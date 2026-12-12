/**
 * Reusable Heightfield Terrain System (`TerrainSystem`) featuring:
 *  - Pluggable analytical or baked `heightAt(x, z)` + finite-difference `normalAt(x, z)`
 *  - Slope & elevation biome blending (wet shore sand, meadow grass, alpine rock, snow peaks)
 *  - Built-in Render Lab 3-tap Stochastic Hex-Tiling + Kaplanyan Specular AA + glossy wet shore/puddles!
 */
import * as THREE from 'three';
import { HEX_TILING_GLSL, SPECULAR_AA_GLSL } from '../render/webgl/surfaceGlsl';

export interface TerrainOptions {
  /** Total terrain span in meters (square centered at origin, default 420). */
  size?: number;
  /** Grid subdivisions per axis (default 192). */
  segments?: number;
  /** Water surface elevation in meters (for shoreline sand & wet-bank roughness, default 0). */
  waterLevel?: number;
  /** World-space height function y = heightAt(x, z). */
  heightAt: (x: number, z: number) => number;
}

/** Generate a seamless 256×256 procedural micro-grain detail texture on an offscreen canvas (0 external assets). */
function makeGroundGrainTexture(): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let s = 0x1337c0de;
  const rand = () => {
    s = Math.imul(s ^ (s >>> 15), 2246822519);
    s = Math.imul(s ^ (s >>> 13), 3266489917);
    return ((s ^ (s >>> 16)) >>> 0) / 4294967295;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const wave = Math.sin(x * 0.147 + Math.cos(y * 0.098) * 1.6) * 0.5 + 0.5;
      const fine = rand();
      const v = Math.floor((0.76 + wave * 0.14 + fine * 0.16) * 255);
      data[i] = Math.min(255, v);
      data[i + 1] = Math.min(255, Math.floor(v * 0.99));
      data[i + 2] = Math.min(255, Math.floor(v * 0.96));
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class TerrainSystem {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  readonly waterLevel: number;
  readonly heightAt: (x: number, z: number) => number;
  private readonly grainTex: THREE.DataTexture;

  constructor(scene: THREE.Scene, opts: TerrainOptions) {
    const size = opts.size ?? 420;
    const segs = opts.segments ?? 192;
    this.waterLevel = opts.waterLevel ?? 0;
    this.heightAt = opts.heightAt;

    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.heightAt(x, z));
      uv.setXY(i, x / 9, z / 9);
    }
    geo.computeVertexNormals();

    // Biome vertex coloring: submerged lakebed -> wet sand -> meadow grass -> granite cliff -> alpine snow
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const cBed = new THREE.Color(0x283534);
    const cSand = new THREE.Color(0x9a8868);
    const cGrass = new THREE.Color(0x466335);
    const cMeadow = new THREE.Color(0x617840);
    const cRock = new THREE.Color(0x62605d);
    const cSnow = new THREE.Color(0xdce5ee);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const up = nrm.getY(i);
      const relH = y - this.waterLevel;
      const macro = 0.5 + 0.5 * Math.sin(x * 0.045) * Math.cos(z * 0.045);

      c.copy(cGrass).lerp(cMeadow, macro * 0.55);
      // Shoreline sand & dark lakebed
      const shore = 1 - THREE.MathUtils.smoothstep(relH, 0.25, 2.2);
      c.lerp(cSand, shore * 0.85);
      if (relH < 0.0) c.lerp(cBed, THREE.MathUtils.clamp(-relH / 2.8, 0, 0.85));
      // Steep granite cliffs
      const cliff = THREE.MathUtils.smoothstep(0.88 - up, 0.0, 0.22);
      c.lerp(cRock, cliff);
      // High alpine snow caps
      const snow = THREE.MathUtils.smoothstep(relH, 16, 28) * THREE.MathUtils.smoothstep(up, 0.65, 0.88);
      c.lerp(cSnow, snow);

      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.grainTex = makeGroundGrainTexture();
    this.material = new THREE.MeshStandardMaterial({
      map: this.grainTex,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    });

    const wl = this.waterLevel;
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uWaterY = { value: wl };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTerWorld;\nvarying vec3 vTerNrmW;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvTerWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTerNrmW = normalize(mat3(modelMatrix) * objectNormal);',
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWaterY;
varying vec3 vTerWorld;
varying vec3 vTerNrmW;
${HEX_TILING_GLSL}
${SPECULAR_AA_GLSL}`,
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  vec4 sampledDiffuseColor = rlSampleHex(map, vMapUv);
  float shoreWet = 1.0 - smoothstep(0.0, 1.25, vTerWorld.y - uWaterY);
  sampledDiffuseColor.rgb *= mix(1.0, 0.68, shoreWet);
  diffuseColor *= sampledDiffuseColor;
#endif`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
float shoreWetR = 1.0 - smoothstep(0.0, 1.25, vTerWorld.y - uWaterY);
float baseR = mix(roughnessFactor, 0.16, shoreWetR);
roughnessFactor = rlSpecularAA(vTerNrmW, baseR, 0.22, 0.18);`,
        );
    };
    this.material.customProgramCacheKey = () => 'rl-engine-terrain-hex';

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  /** Analytical finite-difference terrain surface normal at (x, z). */
  normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.45;
    const hL = this.heightAt(x - e, z);
    const hR = this.heightAt(x + e, z);
    const hD = this.heightAt(x, z - e);
    const hU = this.heightAt(x, z + e);
    return out.set(hL - hR, 2 * e, hD - hU).normalize();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.grainTex.dispose();
  }
}
