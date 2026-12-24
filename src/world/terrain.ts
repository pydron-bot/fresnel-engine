/**
 * Reusable Heightfield Terrain System (`TerrainSystem`) featuring:
 *  - Pluggable analytical or baked `heightAt(x, z)` + finite-difference `normalAt(x, z)`
 *  - Slope & elevation biome blending (wet shore sand, meadow grass, alpine rock, snow peaks)
 *  - WebGPU/TSL node material (`MeshStandardNodeMaterial`, WebGL 2 fallback through the same renderer) with
 *    3-tap Heitz-Neyret hex-tiling (`sampleHexTiled`), Kaplanyan specular AA (`applySpecularAa`), glossy wet shore,
 *    weather wetness (damp darker ground + glossy noise-shaped puddles on flat spots) and snow cover on gentle slopes — all as one stackable
 *    `shaderfx` feature (`'terrain-surface'`), so cloud shadows and other features compose on top.
 */
import * as THREE from 'three/webgpu';
import { abs, clamp, float, Fn, mix, normalWorldGeometry, positionWorld, sin, smoothstep, texture, uniform, uv as uvNode, vec2, vec3, vec4, vertexColor } from 'three/tsl';
import { fx, fxNoise } from '../webgpu/core/shaderfx';
import { sampleHexTiled, specularAaRoughness } from '../webgpu/materials/surfaceFx';

export interface TerrainOptions {
  /** Total terrain span in meters (square centered at origin, default 420). */
  size?: number;
  /** Grid subdivisions per axis (default 192). */
  segments?: number;
  /** Water surface elevation in meters (for shoreline sand & wet-bank roughness, default 0). */
  waterLevel?: number;
  /** World-space height function y = heightAt(x, z). */
  heightAt: (x: number, z: number) => number;
  /** Ground colours (default: a temperate meadow over sand and granite). Give only the ones to change. */
  palette?: Partial<TerrainPalette>;
  /** Height above the water where snow begins and is complete, m (default [16, 28]; `null` for none). */
  snowLine?: readonly [number, number] | null;
  /** Bare rock where slope and height wouldn't give any (a breakwater, a skerry): 0 none … 1 all, at a place. */
  rockAt?: (x: number, z: number) => number;
  /** Leave out every cell that lies wholly below this height, m: seabed nobody sees costs no triangles. */
  floor?: number;
  /** Waves that run up the shore: a moving waterline with wet, glossy sand and a lip of foam, driven by `setShoreSwash`. Default off. */
  swash?: boolean;
}

/** The colours {@link TerrainSystem} blends by height above the water and slope. */
export interface TerrainPalette {
  bed: THREE.ColorRepresentation;
  shore: THREE.ColorRepresentation;
  grass: THREE.ColorRepresentation;
  meadow: THREE.ColorRepresentation;
  rock: THREE.ColorRepresentation;
  snow: THREE.ColorRepresentation;
}

/** The index of a grid without the cells whose four corners are all below `floor` (three's `PlaneGeometry` order). */
function dropSubmergedCells(geo: THREE.BufferGeometry, segs: number, floor: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const src = geo.index!;
  const kept: number[] = [];
  for (let cell = 0; cell < segs * segs; cell++) {
    let top = -Infinity;
    for (let i = 0; i < 6; i++) top = Math.max(top, pos.getY(src.getX(cell * 6 + i)));
    if (top >= floor) for (let i = 0; i < 6; i++) kept.push(src.getX(cell * 6 + i));
  }
  geo.setIndex(kept);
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
  /** Node material (needs `WebGPURenderer`; three's WebGL 2 backend of it is the fallback). */
  readonly material: THREE.MeshStandardNodeMaterial;
  readonly waterLevel: number;
  readonly heightAt: (x: number, z: number) => number;
  private readonly grainTex: THREE.DataTexture;
  private readonly uWetness = uniform(0);
  private readonly uSnow = uniform(0);
  private readonly uShoreTime = uniform(0);
  private readonly uShoreSwash = uniform(0);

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
    if (opts.floor !== undefined) dropSubmergedCells(geo, segs, opts.floor);

    // Biome vertex coloring: submerged lakebed -> wet sand -> meadow grass -> granite cliff -> alpine snow
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const palette = opts.palette ?? {};
    const snowLine = opts.snowLine === undefined ? [16, 28] as const : opts.snowLine;
    const cBed = new THREE.Color(palette.bed ?? 0x283534);
    const cSand = new THREE.Color(palette.shore ?? 0x9a8868);
    const cGrass = new THREE.Color(palette.grass ?? 0x466335);
    const cMeadow = new THREE.Color(palette.meadow ?? 0x617840);
    const cRock = new THREE.Color(palette.rock ?? 0x62605d);
    const cSnow = new THREE.Color(palette.snow ?? 0xdce5ee);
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
      const cliff = Math.max(THREE.MathUtils.smoothstep(0.88 - up, 0.0, 0.22), relH > -1 && opts.rockAt ? THREE.MathUtils.clamp(opts.rockAt(x, z), 0, 1) : 0);
      c.lerp(cRock, cliff);
      // High alpine snow caps
      const snow = snowLine ? THREE.MathUtils.smoothstep(relH, snowLine[0], snowLine[1]) * THREE.MathUtils.smoothstep(up, 0.65, 0.88) : 0;
      c.lerp(cSnow, snow);

      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.grainTex = makeGroundGrainTexture();
    // Biome vertex colours are applied inside the surface feature (before snow), not by `vertexColors`.
    this.material = new THREE.MeshStandardNodeMaterial({
      roughness: 0.88,
      metalness: 0.02,
    });
    this.material.name = 'terrain';

    const grain = texture(this.grainTex);
    const uWaterY = uniform(this.waterLevel);
    const uWet = this.uWetness;
    const uSnow = this.uSnow;
    // Null without `swash`, so that ground without waves doesn't pay for them.
    const swash = opts.swash ? clamp(this.uShoreSwash, 0, 1) : null;
    // Snow settles on gentle upward-facing ground above the waterline (0 on cliffs and the lakebed).
    const snowMask = () => smoothstep(0.72, 0.9, normalWorldGeometry.y).mul(smoothstep(0.1, 0.9, positionWorld.y.sub(uWaterY))).mul(uSnow);
    const aboveWater = () => positionWorld.y.sub(uWaterY);
    /** Height above the waterline of the moment, which runs up and down in tongues. */
    const aboveSwash = () => aboveWater().sub(sin(this.uShoreTime.mul(1.18).add(fxNoise(positionWorld.xz.mul(0.13)).mul(5.4)).add(positionWorld.x.mul(0.035))).mul(0.45).mul(this.uShoreSwash));
    const shoreWetAt = () => float(1).sub(swash ? smoothstep(0.0, this.uShoreSwash.mul(1.15).add(1.25), aboveSwash()) : smoothstep(0.0, 1.25, aboveWater()));
    const foamLip = () => smoothstep(0.24, 0.04, abs(aboveSwash().sub(0.08)))
      .mul(smoothstep(0.45, 0.92, normalWorldGeometry.y))
      .mul(smoothstep(0.32, 0.72, fxNoise(positionWorld.xz.mul(0.55).add(vec2(this.uShoreTime.mul(0.2), 0)))));
    // Rain puddles collect in noise-shaped patches on flat ground (glossy), the rest is just damp.
    const puddleAt = () => smoothstep(0.62, 0.78, fxNoise(positionWorld.xz.mul(0.16)))
      .mul(smoothstep(0.94, 0.99, normalWorldGeometry.y)).mul(smoothstep(0.5, 1.0, uWet));
    fx(this.material).add({
      id: 'terrain-surface',
      slots: {
        color: (prev) => Fn(() => {
          // 3-tap stochastic hex-tiled micro-grain (no visible 9 m repetition), contrast-preserving.
          const g = sampleHexTiled(grain, uvNode(), vec4(0.9, 0.89, 0.87, 1.0));
          const shoreWet = shoreWetAt();
          // Porous ground darkens when wet (shore band always, everything else with rain wetness), most of all where waves soak it.
          const wetDark = mix(float(1), swash ? mix(float(0.68), float(0.38), swash) : float(0.68), shoreWet).mul(mix(float(1), float(0.62), uWet.mul(0.8))).mul(mix(float(1), float(0.75), puddleAt()));
          const ground = prev.rgb.mul(vertexColor().rgb).mul(g.rgb).mul(wetDark);
          const rgb = swash ? mix(ground, vec3(0.82, 0.86, 0.9), foamLip().mul(swash).mul(0.65)) : ground;
          return vec4(mix(rgb, vec3(0.86, 0.9, 0.96), snowMask()), prev.a);
        })(),
        roughness: (prev) => Fn(() => {
          const shoreWet = shoreWetAt();
          const wetR = mix(mix(mix(prev, swash ? mix(float(0.16), float(0.08), swash) : float(0.16), shoreWet), float(0.66), uWet.mul(0.85)), float(0.22), puddleAt());
          const r = mix(wetR, float(0.62), snowMask());
          return specularAaRoughness(r, normalWorldGeometry);
        })(),
      },
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  /** Rain wetness 0..1 (darker, glossier ground; e.g. `WeatherSystem.wetness`). */
  setWetness(w: number): void {
    this.uWetness.value = THREE.MathUtils.clamp(w, 0, 1);
  }

  /** Snow cover 0..1 on gentle upward-facing slopes (e.g. `WeatherSystem.snowCover`). */
  setSnowCover(s: number): void {
    this.uSnow.value = THREE.MathUtils.clamp(s, 0, 1);
  }

  /** The waves on the shore at `time`, s: 0 still … 1.5 heavy surf (needs the option `swash`). */
  setShoreSwash(time: number, strength: number): void {
    this.uShoreTime.value = time;
    this.uShoreSwash.value = THREE.MathUtils.clamp(strength, 0, 1.5);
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
