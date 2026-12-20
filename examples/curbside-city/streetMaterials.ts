/** Optional Street Detail finish. Compose over the layers that already paint lanes, dirt and windows. */
import * as T from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  dot,
  float,
  mix,
  normalWorldGeometry,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  select,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CAR_SHADING_PART as PART, CarPartMaterial, isPart, partKind } from '../../src/kits/vehicles/index';
import { fx } from '../../src/webgpu/core/shaderfx';
import { islandEnv, type N } from './island/ubTsl';

export const surfaces = ['asphalt', 'concrete', 'brick', 'metal'] as const;
export const parkSurfaces = ['grass', 'soil'] as const;
type Surface = (typeof surfaces)[number] | (typeof parkSurfaces)[number];
type Tiles = Partial<Record<Surface, T.Texture>>;

export async function loadStreetTiles(
  base: string,
  side: 512 | 1024,
  version: string,
  loader = new T.TextureLoader(),
  names: readonly Surface[] = surfaces,
) {
  const tiles: Tiles = {};
  await Promise.all(
    names.map(async (key) => {
      try {
        const map = await loader.loadAsync(`${base}materials/${key}-${side}.webp?v=${version}`);
        map.wrapS = map.wrapT = T.RepeatWrapping;
        map.colorSpace = T.SRGBColorSpace;
        map.anisotropy = side === 512 ? 2 : 4;
        map.name = 'street-' + key;
        tiles[key] = map;
      } catch (e) {
        console.warn('[Curbside] using base surface for ' + key, e);
      }
    }),
  );
  return { tiles, dispose: () => Object.values(tiles).forEach((t) => t.dispose()) };
}

// Normalize the sample to the measured linear luminance of the master, so enabling it preserves exposure.
function grain(map: T.Texture, coords: N, mean: number): N {
  const texel: N = texture(map, coords);
  return clamp(dot(texel.rgb, vec3(0.2126, 0.7152, 0.0722)).div(mean), 0.42, 1.75);
}

export function applyStreetMaterials(root: T.Object3D, tiles: Tiles) {
  const seen = new Set<T.Material>();
  const counts = { paving: 0, masonry: 0, glazing: 0, alloy: 0, vehicles: 0 };
  const view = normalize(cameraPosition.sub(positionWorld));
  const grazing: N = pow(float(1).sub(clamp(dot(view, normalWorldGeometry), 0, 1)), 4);
  const snowFree = float(1).sub(islandEnv.snow);
  const wet = islandEnv.wetness.mul(snowFree);
  const apply = (m: T.Material) => {
    if (seen.has(m) || !(m instanceof T.MeshStandardNodeMaterial)) return;
    seen.add(m);
    const walks = m.name === 'curbside-paving-walks';
    if (walks || m.name === 'curbside-paving-streets' || m.name === 'curbside-paving-roads') {
      const map = walks ? tiles.concrete : tiles.asphalt;
      if (!map) return;
      const g = grain(map, positionWorld.xz.mul(walks ? 0.42 : 0.24), walks ? 0.445 : 0.084);
      const strength = snowFree.mul(walks ? 0.67 : 0.52);
      fx(m).add({
        id: 'street-aggregate',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(mix(float(1), g, strength)), p.a),
          roughness: (p: N) =>
            clamp(
              p.mul(float(1).sub(wet.mul(walks ? 0.31 : 0.58))).add(g.sub(1).mul(strength).mul(0.19)),
              0.31,
              1,
            ),
        },
      });
      counts.paving++;
    } else if (m.name === 'fe-city-brick-pbr-ao' && tiles.brick) {
      // Facade UVs span 26 x 24 metres. Use the existing glossy pane mask to keep mortar off glass.
      const mask: N = m.roughnessMap ? smoothstep(0.34, 0.76, texture(m.roughnessMap).g) : float(1);
      const texel: N = texture(tiles.brick, uv().mul(vec2(10, 22)));
      const tint = clamp(texel.rgb.div(vec3(0.4, 0.235, 0.16)), 0.33, 2);
      fx(m).add({
        id: 'street-masonry',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(mix(vec3(1), tint, mask.mul(0.68))), p.a),
        },
      });
      counts.masonry++;
    } else if (m.name === 'fe-city-glass-pbr-ao' && m.roughnessMap) {
      const pane: N = float(1).sub(smoothstep(0.28, 0.66, texture(m.roughnessMap).g));
      fx(m).add({
        id: 'street-glazing',
        slots: {
          color: (p: N) => vec4(mix(p.rgb, vec3(0.37, 0.55, 0.72), grazing.mul(pane).mul(0.45)), p.a),
        },
      });
      counts.glazing++;
    } else if (m.name === 'street-enamel' && tiles.metal) {
      const g = grain(tiles.metal, vec2(positionLocal.x.add(positionLocal.z), positionLocal.y).mul(1.8), 0.461);
      fx(m).add({
        id: 'street-brushed-metal',
        slots: {
          color: (p: N) => vec4(p.rgb.mul(g), p.a),
          roughness: () => clamp(g.mul(0.38), 0.24, 0.6),
          metalness: () => float(0.42),
        },
      });
      counts.alloy++;
    } else if (m instanceof CarPartMaterial && /^fe-(single-car|glb-traffic|civic-batch)-/.test(m.name)) {
      const kind = partKind();
      const glass = isPart(kind, PART.glass);
      const paint = isPart(kind, PART.paint);
      // Preserve the underlying wear, decal and charred masks. Rough shells lose their edge highlights.
      const intact = float(1).sub(
        smoothstep(0.48, 0.8, (m.roughnessNode as T.Node<'float'> | null) ?? float(m.roughness)),
      );
      const sheen = grazing.mul(intact).mul(select(glass, float(0.42), select(paint, float(0.18), float(0))));
      fx(m).add({
        id: 'street-lacquer',
        slots: {
          color: (p: N) => vec4(mix(p.rgb, vec3(0.46, 0.62, 0.78), sheen), p.a),
          roughness: (p: N) => p.mul(select(paint, float(1).sub(intact.mul(0.21)), float(1))),
          metalness: (p: N) => select(glass, p.mul(0.17), p),
        },
      });
      counts.vehicles++;
    }
  };
  root.traverse((o) => {
    const mesh = o as T.Mesh;
    if (mesh.isMesh) Array.isArray(mesh.material) ? mesh.material.forEach(apply) : apply(mesh.material);
  });
  return counts;
}
