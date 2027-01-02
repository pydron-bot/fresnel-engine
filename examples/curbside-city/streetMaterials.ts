/** Optional Street Detail finish. Compose over the layers that already paint lanes, dirt and windows. */
import * as T from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  Fn,
  If,
  mix,
  normalWorldGeometry,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { pictureLoader, type PictureLoader, type QualityTier } from '../../src/index';
import { CarPartMaterial, finishCar } from '../../src/kits/vehicles/index';
import { facadeKindNode, facadeWallOf, worldFbm, worldLight, worldNoise } from '../../src/kits/urban/index';
import { registerPrewarmTextures } from '../../src/webgpu/core/prewarmTextures';
import { fx } from '../../src/webgpu/core/shaderfx';
import { patchyWetnessNode } from '../../src/world/puddles';
import { streetFilterOf } from './tierSizes';
import { cotangentNormal, type StreetNormalMaps } from './streetNormals';
import { islandEnv, type N } from './island/ubTsl';

export const surfaces = ['asphalt', 'concrete', 'brick', 'metal'] as const;
export const parkSurfaces = ['grass', 'soil'] as const;
type Surface = (typeof surfaces)[number] | (typeof parkSurfaces)[number];
type Tiles = Partial<Record<Surface, T.Texture>>;

export interface StreetMaterialOptions {
  /** Quality tier used to bound procedural wet-pool and normal-map ALU on mobile. */
  tier?: QualityTier;
  /** Optional calm normal maps (`?normalMaps=1`, Job 324; omitted by default). */
  normals?: StreetNormalMaps | null;
}

export async function loadStreetTiles(
  base: string,
  side: 512 | 1024,
  version: string,
  loader: PictureLoader = pictureLoader(),
  names: readonly Surface[] = surfaces,
  tier: QualityTier = 'medium',
) {
  const tiles: Tiles = {};
  await Promise.all(
    names.map(async (key) => {
      try {
        const map = await loader.loadAsync(`${base}materials/${key}-${side}.webp?v=${version}`);
        map.wrapS = map.wrapT = T.RepeatWrapping;
        map.colorSpace = T.SRGBColorSpace;
        map.anisotropy = streetFilterOf(tier, side);
        map.name = 'street-' + key;
        tiles[key] = map;
      } catch (e) {
        console.warn('[Curbside] using base surface for ' + key, e);
      }
    }),
  );
  return {
    tiles,
    /** Filtered as this tier has it. The pictures go to the GPU once more for it: for a change of tier, not for play. */
    setTier(t: QualityTier): void {
      const times = streetFilterOf(t, side);
      for (const map of Object.values(tiles)) if (map.anisotropy !== times) {
        map.anisotropy = times;
        map.needsUpdate = true;
      }
    },
    dispose: () => Object.values(tiles).forEach((t) => t.dispose()),
  };
}

// Normalize the sample to the measured linear luminance of the master, so enabling it preserves exposure.
function grain(map: T.Texture, coords: N, mean: number): N {
  const texel: N = texture(map, coords);
  return clamp(dot(texel.rgb, vec3(0.2126, 0.7152, 0.0722)).div(mean), 0.42, 1.75);
}

// Native procedural aggregate fallback when a surface tile is unavailable.
function proceduralGrain(coords: N, contrast: number): N {
  const n: N = worldNoise(coords.mul(18)).mul(0.65).add(worldNoise(coords.mul(47)).mul(0.35));
  return clamp(float(1).add(n.sub(0.5).mul(contrast)), 0.52, 1.5);
}

// Cheap ALU-only derivative normal perturbation: adds tactile relief without extra texture fetches.
function perturbNormal(prev: N, height: N, strength: N): N {
  const gx: N = dFdx(height);
  const gy: N = dFdy(height);
  const perturbed: N = vec3(prev.x.sub(gx.mul(strength)), prev.y.sub(gy.mul(strength)), prev.z);
  return normalize(perturbed);
}

// Atmospheric sky/rain reflection tint driven by the live sky state and precipitation.
function atmosphereReflectionTint(wet: N): N {
  const night: N = worldLight.night;
  const rain: N = islandEnv.rain;
  const sky: N = mix(vec3(0.37, 0.55, 0.72), worldLight.skyTint, 0.45);
  const nightCool: N = vec3(0.18, 0.26, 0.44);
  const overcast: N = vec3(0.32, 0.36, 0.42);
  const base: N = mix(sky, nightCool, night.mul(0.65));
  return mix(base, overcast, rain.mul(0.45).add(wet.mul(0.12)));
}

export function applyStreetMaterials(root: T.Object3D, tiles: Tiles, options: StreetMaterialOptions = {}) {
  const seen = new Set<T.Material>();
  const counts = { paving: 0, masonry: 0, glazing: 0, alloy: 0, vehicles: 0 };
  const tier = options.tier ?? 'high';
  const normals = options.normals ?? null;
  const isPhone = tier === 'phone';
  const view = normalize(cameraPosition.sub(positionWorld));
  const grazing: N = pow(float(1).sub(clamp(dot(view, normalWorldGeometry), 0, 1)), 4);
  const snowFree = float(1).sub(islandEnv.snow);
  const wet = islandEnv.wetness.mul(snowFree);
  const rain = islandEnv.rain.mul(snowFree);
  const atmosTint: N = atmosphereReflectionTint(wet);

  // Low-frequency wet puddle variation so soaked streets show slick mirror patches beside damp aggregate.
  // Phone tier uses a cheaper single-octave noise check to preserve mobile frame budget.
  // Reuses the single noise sample for patchy drying (`localWet` = .x, `pool` = .y) with zero extra fetches.
  // Guarded behind `wet > 0.001` so sunny dry frames (and normals pre-pass) skip the 3-octave fBm completely.
  const makeWetPool = (): N => Fn(() => {
    const out = vec2(0, 0).toVar();
    If(wet.greaterThan(0.001), () => {
      const n: N = isPhone
        ? worldNoise(positionWorld.xz.mul(0.14).add(vec2(7.3, 19.1)))
        : worldFbm(positionWorld.xz.mul(0.12).add(vec2(7.3, 19.1)));
      const rawPool: N = smoothstep(0.34, 0.72, n);
      const localWet: N = mix(wet, patchyWetnessNode(wet, { puddle: rawPool, noise: n }), islandEnv.patchyDryOn);
      out.assign(vec2(localWet, rawPool.mul(localWet)));
    });
    return out;
  })().toVar();

  const apply = (m: T.Material) => {
    if (seen.has(m) || !(m instanceof T.MeshStandardNodeMaterial)) return;
    seen.add(m);
    const walks = m.name === 'curbside-paving-walks';
    if (walks || m.name === 'curbside-paving-streets' || m.name === 'curbside-paving-roads') {
      const map = walks ? tiles.concrete : tiles.asphalt;
      const coords: N = positionWorld.xz.mul(walks ? 0.42 : 0.24);
      const g: N = map
        ? grain(map, coords, walks ? 0.445 : 0.084)
        : proceduralGrain(coords, walks ? 0.42 : 0.58);
      const strength: N = snowFree.mul(walks ? 0.67 : 0.52);
      // Standing water pools darken stone/asphalt, lower roughness toward slick sheen, and flatten micro-normals.
      const wetPool: N = makeWetPool();
      const localWet: N = wetPool.x;
      const poolStrength: N = walks ? wetPool.y.mul(0.45) : wetPool.y;
      const wetDark: N = float(1).sub(localWet.mul(walks ? 0.08 : 0.14)).sub(poolStrength.mul(walks ? 0.08 : 0.16));
      const normalAmt: N = strength
        .mul(float(walks ? 0.55 : 0.75))
        .mul(float(1).sub(poolStrength.mul(0.78)))
        .mul(float(isPhone ? 0.65 : 1));
      // Subtle rain-ripple normal variation on standing water for non-phone tiers (skipped when dry/no rain).
      const ripple: N = isPhone
        ? float(0)
        : Fn(() => {
            const out = float(0).toVar();
            If(rain.greaterThan(0.001).and(wet.greaterThan(0.001)), () => {
              out.assign(
                sin(positionWorld.x.mul(17).add(worldLight.time.mul(9.5)))
                  .mul(sin(positionWorld.z.mul(19).sub(worldLight.time.mul(8.2))))
                  .mul(rain)
                  .mul(poolStrength)
                  .mul(0.08),
              );
            });
            return out;
          })();
      fx(m).add({
        id: 'street-aggregate',
        slots: {
          color: (p: N) => Fn(() => {
            const grained: N = p.rgb.mul(mix(float(1), g, strength)).mul(wetDark).toVar();
            If(wet.greaterThan(0.001), () => {
              const wetSheen: N = grazing
                .mul(localWet.mul(walks ? 0.12 : 0.22).add(poolStrength.mul(walks ? 0.16 : 0.34)))
                .mul(float(isPhone ? 0.68 : 1));
              grained.assign(mix(grained, atmosTint, clamp(wetSheen, 0, 0.55)));
            });
            return vec4(grained, p.a);
          })(),
          roughness: (p: N) => {
            const wetDrop: N = localWet.mul(walks ? 0.31 : 0.58).add(poolStrength.mul(walks ? 0.14 : 0.24));
            const minRough: N = walks ? float(0.24) : mix(float(0.28), float(0.1), poolStrength);
            return clamp(
              p.mul(float(1).sub(clamp(wetDrop, 0, 0.82))).add(g.sub(1).mul(strength).mul(0.19)),
              minRough,
              1,
            );
          },
          normal: (prev: N) => {
            const base = perturbNormal(prev, g.add(ripple), normalAmt);
            if (walks && normals?.stone) {
              registerPrewarmTextures(m, normals.stone);
              return cotangentNormal(base, positionWorld.xz.mul(0.55), normals.stone, snowFree.mul(float(1).sub(poolStrength.mul(0.75))).mul(isPhone ? 0.36 : 0.48));
            }
            return base;
          },
        },
      });
      counts.paving++;
    } else if (m.userData.portMasonry && tiles.brick) {
      // In metres on both wall axes. Use a single brick sample for colour,
      // relief and wet roughness, keeping panes and metal frames clean.
      const wall: N = m.userData.portMasonry;
      const brick = vec2(positionWorld.x.add(positionWorld.z), positionWorld.y).mul(vec2(.37, .78));
      const rgb: N = clamp(texture(tiles.brick, brick).rgb.div(vec3(.4, .235, .16)), .24, 1.94);
      const relief = dot(rgb, vec3(.2126,.7152,.0722));
      fx(m).add({
        id: 'port-masonry',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(mix(vec3(1), rgb, wall.mul(.78))).mul(float(1).sub(wall.mul(wet).mul(.18))), p.a),
          roughness: (p: N) => mix(p, clamp(relief.mul(.22).add(.62).sub(wet.mul(.25)), .34, 1), wall),
          normal: (p: N) => {
            const base = perturbNormal(p, relief, wall.mul(isPhone ? .24 : .4));
            if (normals?.brick) {
              registerPrewarmTextures(m, normals.brick);
              return cotangentNormal(base, brick, normals.brick, wall.mul(snowFree).mul(isPhone ? 0.42 : 0.56));
            }
            return base;
          },
        },
      });
      counts.masonry++;
    } else if (m.userData.quaySurface && tiles.concrete) {
      const coords = positionWorld.xz;
      const mask = smoothstep(50, 55, coords.y.abs()).mul(float(1).sub(smoothstep(120, 127, coords.y.abs())))
        .mul(float(1).sub(smoothstep(308, 322, coords.x.abs())));
      const grit = grain(tiles.concrete, coords.mul(.28), .445);
      fx(m).add({
        id: 'port-ballast',
        slots: {
          color: (p:N) => vec4(p.rgb.mul(mix(float(1),grit,mask.mul(.82))).mul(float(1).sub(mask.mul(wet).mul(.19))),p.a),
          roughness: (p:N) => mix(p, float(.93).sub(wet.mul(.45)), mask),
          normal: (p: N) => {
            const base = perturbNormal(p, grit, mask.mul(.18));
            if (normals?.stone) {
              registerPrewarmTextures(m, normals.stone);
              return cotangentNormal(base, coords.mul(0.45), normals.stone, mask.mul(snowFree).mul(isPhone ? 0.32 : 0.44));
            }
            return base;
          },
        },
      });
    } else if (facadeWallOf(m) && (m.name === 'fe-city-bldg-pbr-ao' || m.name === 'fe-city-brick-pbr-ao' || m.name === 'fe-city-glass-pbr-ao')) {
      // One shared facade finish (`facadeKindNode`: 0 plaster, 1 glass, 2 brick) so all three building materials share one build.
      const mask: N = facadeWallOf(m)!;
      const kindCode: N = facadeKindNode();
      const isGlass: N = smoothstep(0.4, 0.6, kindCode).mul(float(1).sub(smoothstep(1.4, 1.6, kindCode)));
      const isBrick: N = smoothstep(1.4, 1.6, kindCode);
      const brickUv: N = uv().mul(vec2(10, 22));
      const hasBrick = Boolean(tiles.brick);
      if (tiles.brick) registerPrewarmTextures(m, tiles.brick);
      const tint: N = hasBrick
        ? clamp(texture(tiles.brick!, brickUv).rgb.div(vec3(0.4, 0.235, 0.16)), 0.33, 2)
        : vec3(proceduralGrain(brickUv.mul(0.35), 0.38));
      const masonryHeight: N = dot(tint, vec3(0.2126, 0.7152, 0.0722));
      const brickMask: N = mask.mul(isBrick);
      const dampWall: N = wet.mul(0.14).mul(brickMask);
      const wetRoughDrop: N = wet.mul(isGlass.mul(0.3).add(isBrick.mul(0.2))).mul(mask);
      const minRough: N = isGlass.mul(0.06).add(isBrick.mul(0.35));
      const plasterMask: N = mask.mul(float(1).sub(isGlass)).mul(float(1).sub(isBrick));
      const useBrickNorm = Boolean(normals?.brick);
      const usePlasterNorm = Boolean(normals?.plaster);
      if (normals?.brick) registerPrewarmTextures(m, normals.brick);
      if (normals?.plaster) registerPrewarmTextures(m, normals.plaster);
      fx(m).add({
        id: 'street-facade',
        shape: `${hasBrick}:${isPhone}:${useBrickNorm}:${usePlasterNorm}`,
        slots: {
          color: (p: N) => vec4(p.rgb.mul(mix(vec3(1), tint, brickMask.mul(hasBrick ? 0.68 : 0.32))).mul(float(1).sub(dampWall)), p.a),
          roughness: (p: N) => clamp(p.mul(float(1).sub(wetRoughDrop)), minRough, 1),
          normal: (prev: N) => {
            let n = perturbNormal(prev, masonryHeight, brickMask.mul(float(isPhone ? 0.25 : 0.42)).mul(snowFree));
            if (normals?.brick) {
              n = cotangentNormal(n, brickUv.mul(0.55), normals.brick, brickMask.mul(snowFree).mul(isPhone ? 0.42 : 0.54));
            }
            if (normals?.plaster) {
              n = cotangentNormal(n, uv().mul(vec2(5, 11)), normals.plaster, plasterMask.mul(snowFree).mul(isPhone ? 0.32 : 0.42));
            }
            return n;
          },
        },
      });
      if (m.name === 'fe-city-brick-pbr-ao') counts.masonry++;
      if (m.name === 'fe-city-glass-pbr-ao') counts.glazing++;
    } else if (m.name === 'fe-city-brick-pbr-ao') {
      // Non-procedural fallback when `facadeRooms` hasn't run.
      const mask: N = m.roughnessMap ? smoothstep(0.34, 0.76, texture(m.roughnessMap).g) : float(1);
      const brickUv: N = uv().mul(vec2(10, 22));
      const hasBrick = Boolean(tiles.brick);
      const tint: N = hasBrick
        ? clamp(texture(tiles.brick!, brickUv).rgb.div(vec3(0.4, 0.235, 0.16)), 0.33, 2)
        : vec3(proceduralGrain(brickUv.mul(0.35), 0.38));
      const masonryHeight: N = dot(tint, vec3(0.2126, 0.7152, 0.0722));
      const dampWall: N = wet.mul(0.14).mul(mask);
      fx(m).add({
        id: 'street-masonry',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(mix(vec3(1), tint, mask.mul(hasBrick ? 0.68 : 0.32))).mul(float(1).sub(dampWall)), p.a),
          roughness: (p: N) => clamp(p.mul(float(1).sub(wet.mul(0.2).mul(mask))), 0.35, 1),
          normal: (prev: N) => perturbNormal(prev, masonryHeight, mask.mul(float(isPhone ? 0.25 : 0.42)).mul(snowFree)),
        },
      });
      counts.masonry++;
    } else if (m.name === 'fe-city-glass-pbr-ao' && m.roughnessMap) {
      const pane: N = float(1).sub(smoothstep(0.28, 0.66, texture(m.roughnessMap).g));
      const glassTint: N = mix(atmosTint, vec3(0.42, 0.6, 0.78), float(1).sub(worldLight.night.mul(0.65)));
      const glassSheen: N = grazing.mul(pane).mul(float(0.45).add(wet.mul(0.16)));
      fx(m).add({
        id: 'street-glazing',
        slots: {
          color: (p: N) => vec4(mix(p.rgb, glassTint, clamp(glassSheen, 0, 0.68)), p.a),
          roughness: (p: N) => clamp(p.mul(float(1).sub(wet.mul(0.22).mul(pane))), 0.06, 1),
        },
      });
      counts.glazing++;
    } else if (m.name === 'street-enamel') {
      const metalCoords: N = vec2(positionLocal.x.add(positionLocal.z), positionLocal.y).mul(1.8);
      const g: N = tiles.metal
        ? grain(tiles.metal, metalCoords, 0.461)
        : proceduralGrain(vec2(metalCoords.x.mul(0.4), metalCoords.y.mul(2.4)), 0.32);
      fx(m).add({
        id: 'street-brushed-metal',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(g), p.a),
          roughness: () => clamp(g.mul(0.38).mul(float(1).sub(wet.mul(0.32))), 0.14, 0.6),
          metalness: () => float(0.42),
          normal: (prev: N) => {
            const base = perturbNormal(prev, g, float(isPhone ? 0.18 : 0.3));
            if (normals?.plaster) {
              registerPrewarmTextures(m, normals.plaster);
              return cotangentNormal(base, metalCoords.mul(0.85), normals.plaster, float(isPhone ? 0.12 : 0.18));
            }
            return base;
          },
        },
      });
      counts.alloy++;
    } else if (m.name === 'curbside-island-walls' && normals?.oak) {
      registerPrewarmTextures(m, normals.oak);
      const wallUv: N = vec2(positionWorld.x.add(positionWorld.z), positionWorld.y).mul(0.55);
      fx(m).add({
        id: 'island-wood-normal',
        slots: {
          normal: (prev: N) => cotangentNormal(prev, wallUv, normals.oak!, snowFree.mul(isPhone ? 0.30 : 0.42)),
        },
      });
      counts.masonry++;
    } else if (m instanceof CarPartMaterial && /^fe-(single-car|glb-traffic|civic-batch)-/.test(m.name)) {
      finishCar(m, { ...worldLight, ...(normals?.carCoat ? { coatNormal: normals.carCoat } : {}) });
      counts.vehicles++;
    }
  };
  root.traverse((o) => {
    const mesh = o as T.Mesh;
    if (mesh.isMesh) Array.isArray(mesh.material) ? mesh.material.forEach(apply) : apply(mesh.material);
  });
  return counts;
}
