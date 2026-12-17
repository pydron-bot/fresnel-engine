/**
 * Low Key's beach and sea as the original draws them (6.8.0 foundation + Task 17 water fidelity):
 * - Coast SDF + Beach-sand SDF baked at load (signed, m).
 * - Dry sand `srgb(0.93, 0.84, 0.6)` rippled by wind; darker wet sand `srgb(0.76, 0.66, 0.47)` along the
 *   animated 7.0 s swash waterline (`islandGround.ts`).
 * - Turquoise-to-deep-blue depth water (`srgb(0.1, 0.6, 0.66)` -> `srgb(0.03, 0.22, 0.45)`) over a sandy seabed
 *   with Beer-Lambert absorption (`exp(-d * vec3(1.1, 0.3, 0.22))`).
 * - Engine wave cascades (`DEFAULT_OCEAN_CASCADES`), shoreline swash & lace foam (`srgb(0.93, 0.97, 0.96)`),
 *   shallow breakers (`13 m` spacing), GGX-style sun glints (`pow(600) * 2.5 * (1 - night)`), shallows caustics
 *   (`d < 6 m`, high/ultra), and rain ripples (`rainRippleSlope`).
 * - Tier-scaled: `phone` skips caustics & rain ripples and uses 2 wave cascades; `high`/`ultra` run full detail.
 * - Zero extra draws (replaces the builder's sand mesh and sea plane material).
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, cos, dot, exp, float, Fn, fract, max, mix, mx_noise_float, normalize,
  positionWorld, pow, reflect, select, sin, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { type QualityTier } from '../../src/index';
import { pointInPolygon } from '../../src/kits/urban/index';
import { DEFAULT_OCEAN_CASCADES } from '../../src/webgpu/water/ocean';
import { rainRippleSlope } from '../../src/webgpu/water/ripples';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Pt = readonly [number, number];

/** Texel size of the coast distance, m, and the range it holds (+ inland, − at sea), m. */
const CELL = 4;
const NEAR = 24;
const FAR = -96;
/** Sand cells, m (merged into runs along x). */
const SAND_CELL = 1.5;

const srgb = (r: number, g: number, b: number) => vec3(r ** 2.2, g ** 2.2, b ** 2.2);

/** Distance from (x, z) to the polygon's outline. */
function edgeDistance(poly: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    best = Math.min(best, ex * ex + ez * ez);
  }
  return Math.sqrt(best);
}

export interface IslandShore {
  /** The beach (sand on land), to add to the scene in place of the builder's sand mesh. */
  readonly sand: THREE.Mesh;
  /** The sea's material, for the builder's sea plane. */
  readonly seaMaterial: THREE.MeshStandardNodeMaterial;
  /** Signed coast distance at (x, z), m (+ on land), as baked. */
  coastAt(x: number, z: number): number;
  /** Advance animated waves, swash, sun glints, caustics and rain ripples (call once per frame). */
  update(time: number, sunDir: THREE.Vector3, night: number, skyTint?: THREE.Color, rain?: number): void;
  dispose(): void;
}

/** Build the shore for a map with a `land` and a `sand` shape (null for any other). */
export function buildIslandShore(
  surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt[] }>,
  tier: QualityTier = 'high',
): IslandShore | null {
  const land = surfaces.find((s) => s.kind === 'land')?.poly;
  const beach = surfaces.find((s) => s.kind === 'sand')?.poly;
  if (!land || !beach) return null;

  const isPhone = tier === 'phone' || tier === 'low';
  const highDetail = tier === 'high' || tier === 'ultra';

  // The coast distance (R) and beach mask (G), baked over the land's box + margin out to sea.
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of land) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const margin = -FAR + CELL * 2;
  minX -= margin; minZ -= margin; maxX += margin; maxZ += margin;
  const cols = Math.ceil((maxX - minX) / CELL);
  const rows = Math.ceil((maxZ - minZ) / CELL);
  const data = new Uint8Array(cols * rows * 4);
  const coast = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = minX + (c + 0.5) * CELL;
      const z = minZ + (r + 0.5) * CELL;
      const d = edgeDistance(land, x, z) * (pointInPolygon(land as [number, number][], x, z) ? 1 : -1);
      coast[r * cols + c] = d;
      const v = Math.round(((Math.min(NEAR, Math.max(FAR, d)) - FAR) / (NEAR - FAR)) * 255);
      // G channel: 255 inside or near the sand beach polygon (for beachK swash reach)
      const inBeach = pointInPolygon(beach as [number, number][], x, z) || edgeDistance(beach, x, z) < 12;
      data.set([v, inBeach ? 255 : 0, 0, 255], (r * cols + c) * 4);
    }
  }
  const coastTex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  coastTex.minFilter = coastTex.magFilter = THREE.LinearFilter;
  coastTex.wrapS = coastTex.wrapT = THREE.ClampToEdgeWrapping;
  coastTex.needsUpdate = true;

  const sampleField = Fn(() => {
    const uv = vec2(positionWorld.x.sub(minX).div(cols * CELL), positionWorld.z.sub(minZ).div(rows * CELL));
    const s = texture(coastTex, uv);
    return vec2(s.r.mul(NEAR - FAR).add(FAR), s.g);
  });

  // Shared live uniforms (prewarmed, never recompiled)
  const uTime = uniform(0);
  const uSunDir = uniform(new THREE.Vector3(0.45, 0.78, 0.42).normalize());
  const uNight = uniform(0);
  const uSkyTint = uniform(new THREE.Color(0xbfd3ff));
  const uRain = uniform(0);

  // The beach: the sand shape's cells that are on land, merged into runs along x.
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const [x, z] of beach) {
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x);
    bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const quad = (x0: number, x1: number, z0: number, z1: number) => {
    const k = pos.length / 3;
    pos.push(x0, 0.015, z0, x1, 0.015, z0, x1, 0.015, z1, x0, 0.015, z1);
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  };
  for (let z = bz0; z < bz1; z += SAND_CELL) {
    let from: number | null = null;
    const zc = z + SAND_CELL / 2;
    for (let x = bx0; x <= bx1 + SAND_CELL; x += SAND_CELL) {
      const xc = x + SAND_CELL / 2;
      const on = x <= bx1 && pointInPolygon(beach as [number, number][], xc, zc) && pointInPolygon(land as [number, number][], xc, zc);
      if (on && from === null) from = x;
      else if (!on && from !== null) {
        quad(from, x, z, z + SAND_CELL);
        from = null;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const sandMat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  sandMat.name = 'curbside-island-sand';
  sandMat.colorNode = Fn(() => {
    const w = positionWorld.xz as N;
    const fld = sampleField() as N;
    const cDist = fld.x;
    const beachK = fld.y;
    const n = mx_noise_float(vec3(w.mul(1.7), 0)).mul(0.5).add(0.5) as N;
    const ripple = sin(dot(w, vec2(0.83, 0.55)).mul(4).add(mx_noise_float(vec3(w.mul(0.35), 3)).mul(6))).mul(0.5).add(0.5) as N;
    const dry = srgb(0.93, 0.84, 0.6).mul(float(0.93).add(n.mul(0.07)).add(ripple.mul(0.03)));
    const wetSand = srgb(0.76, 0.66, 0.47);
    // 7.0 s animated shoreline swash running up the beach (`islandGround.ts:186,235-239`)
    const wavePhase = fract(uTime.div(7.0).add(mx_noise_float(vec3(w.mul(0.017), 1.3)).mul(0.45)));
    const run = select(
      wavePhase.lessThan(0.2),
      sin(wavePhase.div(0.2).mul(1.5708)),
      float(1).sub(smoothstep(0.2, 0.95, wavePhase)),
    );
    const reach = mix(float(0.5), float(4.0), beachK);
    const swashEdge = reach.mul(run).sub(0.3);
    const inSwash = float(1).sub(smoothstep(swashEdge.sub(0.35), swashEdge.add(0.15), cDist));
    const foamLip = smoothstep(swashEdge.sub(0.9), swashEdge.sub(0.1), cDist).mul(inSwash);
    const wet = float(1).sub(smoothstep(3.2, 4.8, cDist));
    const base = mix(dry, wetSand, wet.mul(0.75));
    const sheet = mix(base, mix(wetSand, srgb(0.45, 0.78, 0.7), 0.3), inSwash.mul(0.65));
    const foamCol = srgb(0.93, 0.97, 0.96);
    return vec4(mix(sheet, foamCol, foamLip.mul(0.72)), 1);
  })();
  const sand = new THREE.Mesh(geo, sandMat);
  sand.name = 'curbside-island-sand';
  sand.receiveShadow = true;

  // Sea material: original depth & turquoise colours + Crest Gerstner wave slopes + foam + glints + caustics + rain ripples
  const seaMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0.02 });
  seaMaterial.name = 'curbside-island-sea';
  const cascades = isPhone ? DEFAULT_OCEAN_CASCADES.slice(0, 2) : DEFAULT_OCEAN_CASCADES;

  seaMaterial.colorNode = Fn(() => {
    const w = positionWorld.xz as N;
    const fld = sampleField() as N;
    const cDist = fld.x;
    const beachK = fld.y;
    const off = cDist.negate();
    const shoreDamp = smoothstep(0.0, 6.0, off);

    // Depth & seabed absorption (`islandGround.ts:274-294`)
    const d = off.max(0).mul(0.18).add(smoothstep(30, 65, off).mul(14));
    const bottom = srgb(0.86, 0.78, 0.58).toVar();
    if (highDetail) {
      // Seagrass patches (1.2..16m depth) + refracted shallows caustics (< 6m, daytime)
      const grassN = mx_noise_float(vec3(w.mul(0.06), 4.2)).mul(0.5).add(0.5);
      const grassMask = smoothstep(1.2, 4.5, d).mul(float(1).sub(smoothstep(10.0, 16.0, d))).mul(smoothstep(0.45, 0.72, grassN));
      bottom.assign(mix(bottom, srgb(0.2, 0.3, 0.16), grassMask.mul(0.65)));
      const cA = mx_noise_float(vec3(w.mul(0.55).add(vec2(uTime.mul(0.22), uTime.mul(0.14))), 2.1));
      const cB = mx_noise_float(vec3(w.mul(0.78).sub(vec2(uTime.mul(0.16), uTime.mul(0.26))), 5.7));
      const caust = pow(clamp(float(1).sub(cA.add(cB).abs().mul(1.8)), 0, 1), float(3.0));
      const caustMask = float(1).sub(smoothstep(0.5, 6.0, d)).mul(smoothstep(0.2, 0.45, uSunDir.y)).mul(float(1).sub(uNight));
      bottom.addAssign(vec3(0.42, 0.52, 0.44).mul(caust).mul(caustMask).mul(0.55));
    }

    const through = exp(d.negate().mul(vec3(1.1, 0.3, 0.22)));
    const deep = mix(srgb(0.1, 0.6, 0.66), srgb(0.03, 0.22, 0.45), smoothstep(30, 70, off));

    // Engine Crest Gerstner wave slopes (damped near shore)
    const sx = float(0).toVar();
    const sz = float(0).toVar();
    const waveAccum = float(0).toVar();
    for (const c of cascades) {
      const k = (Math.PI * 2) / c.wavelength;
      const ph = dot(w, vec2(c.dirX, c.dirZ)).mul(k).add(uTime.mul(c.speed));
      const sPh = sin(ph);
      const cPh = cos(ph);
      const ampK = c.amplitude * k * 0.65;
      sx.addAssign(cPh.mul(c.dirX * ampK));
      sz.addAssign(cPh.mul(c.dirZ * ampK));
      waveAccum.addAssign(sPh.mul(0.25));
    }
    if (!isPhone) {
      const rSlope = rainRippleSlope(w, uTime, uRain, float(1.0));
      sx.addAssign(rSlope.x.mul(0.6));
      sz.addAssign(rSlope.y.mul(0.6));
    }
    const nWave = normalize(vec3(sx.mul(shoreDamp).negate(), float(1.0), sz.mul(shoreDamp).negate()));

    // Animated shallow breakers (WAVE_SPACING = 13 m over coast in [-26, -1] m) + lace foam
    const foamLace = smoothstep(
      0.32,
      0.72,
      mx_noise_float(vec3(w.mul(0.85).add(vec2(uTime.mul(0.25), uTime.mul(-0.14))), 9.1)).mul(0.5).add(0.5),
    );
    const breakerPhase = fract(off.div(13.0).sub(uTime.div(7.0)).add(mx_noise_float(vec3(w.mul(0.04), 3.1)).mul(0.22)));
    const breakerBand = smoothstep(0.0, 0.08, breakerPhase).mul(float(1).sub(smoothstep(0.08, 0.24, breakerPhase)));
    const breakerZone = smoothstep(0.5, 4.0, off).mul(float(1).sub(smoothstep(18.0, 26.0, off)));
    const shoreWash = float(1).sub(smoothstep(0.0, mix(float(2.0), float(2.8), beachK), off));
    const foam = clamp(shoreWash.mul(0.75).add(breakerBand.mul(breakerZone).mul(0.65)).mul(float(0.45).add(foamLace.mul(0.55))), 0, 1);

    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const fres = float(0.03).add(pow(clamp(float(1).sub(max(dot(nWave, viewDir), float(0))), 0, 1), float(5.0)).mul(0.48));
    const skySheen = uSkyTint.mul(float(0.03).add(fres)).mul(float(1).sub(uNight.mul(0.85)));

    // Crisp sun glints (`islandGround.ts:316-326`)
    const refl = reflect(uSunDir.negate(), nWave);
    const glint = pow(max(dot(refl, viewDir), float(0)), float(180.0))
      .mul(float(1).sub(uNight))
      .mul(smoothstep(0.05, 0.25, uSunDir.y));
    const glintCol = vec3(1.0, 0.95, 0.85).mul(glint).mul(2.2);

    const baseWater = bottom.mul(through).add(deep.mul(float(1).sub(through))).mul(float(0.95).add(waveAccum.mul(0.08)));
    const withFoam = mix(baseWater.add(skySheen), srgb(0.93, 0.97, 0.96), foam.mul(0.82));
    return vec4(withFoam.add(glintCol), 1);
  })();

  return {
    sand,
    seaMaterial,
    coastAt(x, z) {
      const c = Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / CELL)));
      const r = Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / CELL)));
      return coast[r * cols + c];
    },
    update(time, sunDir, night, skyTint, rain = 0) {
      uTime.value = time;
      uSunDir.value.copy(sunDir).normalize();
      uNight.value = night;
      if (skyTint) uSkyTint.value.copy(skyTint);
      uRain.value = rain;
    },
    dispose() {
      sand.removeFromParent();
      geo.dispose();
      sandMat.dispose();
      seaMaterial.dispose();
      coastTex.dispose();
    },
  };
}
