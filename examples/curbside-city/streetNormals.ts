/**
 * Optional calm normal maps trial (`?normalMaps=1`, Job 324).
 * Off by default: downloads 0 bytes and compiles 0 extra shader nodes when disabled.
 * All 5 maps are own work (`brick`, `plaster`, `stone`, `oak` downsampled/renormalized from Job 297's calm 2-layer
 * sets + seamless `car-coat-normal-256.webp`), OpenGL +Y green-up for Three.js, mipped, total 147 KB disk / 5.65 MiB GPU.
 */
import * as T from 'three/webgpu';
import * as TSL from 'three/tsl';
import { pictureLoader, type PictureLoader, type QualityTier } from '../../src/index';
import type { N } from './island/ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cameraPosition, cross, dFdx, dFdy, dot, float, Fn, If, inversesqrt, length, log2, max, normalize, positionView, positionWorld, smoothstep, texture, vec3 } = TSL as any;

export interface StreetNormalMaps {
  readonly brick?: T.Texture;
  readonly plaster?: T.Texture;
  readonly stone?: T.Texture;
  readonly oak?: T.Texture;
  readonly carCoat?: T.Texture;
}

export interface StreetNormalsPack {
  readonly maps: StreetNormalMaps;
  dispose(): void;
}

const FILES = [
  ['brick', 'brick-normal-512.webp'],
  ['plaster', 'plaster-normal-512.webp'],
  ['stone', 'stone-normal-512.webp'],
  ['oak', 'oak-normal-512.webp'],
  ['carCoat', 'car-coat-normal-256.webp'],
] as const;

/** Load the 5 shared calm normal maps (only invoked when `?normalMaps=1`). */
export async function loadStreetNormals(
  base: string,
  version: string,
  tier: QualityTier,
  loader: PictureLoader = pictureLoader(),
): Promise<StreetNormalsPack> {
  const out: Partial<Record<keyof StreetNormalMaps, T.Texture>> = {};
  const aniso = tier === 'phone' ? 2 : 4;
  await Promise.all(
    FILES.map(async ([key, file]) => {
      try {
        const tex = await loader.loadAsync(`${base}normals/${file}?v=${version}`);
        tex.colorSpace = T.NoColorSpace;
        tex.wrapS = tex.wrapT = T.RepeatWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = T.LinearMipmapLinearFilter;
        tex.magFilter = T.LinearFilter;
        tex.anisotropy = aniso;
        tex.name = `street-normal-${key}`;
        out[key] = tex;
      } catch (e) {
        console.warn(`[Curbside] normal map skipped (${file}):`, e);
      }
    }),
  );
  return {
    maps: out,
    dispose: () => {
      for (const tex of Object.values(out)) tex?.dispose();
    },
  };
}

/**
 * View-space Schüler cotangent-frame normal perturbation: works identically on UVs, mirrored UVs, and world-position
 * coordinates without precomputed tangents. Fades smoothly to zero by `farM` (8 m) and skips texture fetches beyond it.
 */
export function cotangentNormal(
  prev: N,
  coords: N,
  map: T.Texture,
  strength: N,
  nearM = 2.0,
  farM = 8.0,
): N {
  const texDim = float((map.image as { width?: number } | undefined)?.width ?? 512);
  const texScale2 = texDim.mul(texDim);
  return Fn(() => {
    const out = vec3(prev).toVar();
    // Compute screen-space derivatives in uniform control flow (strict WGSL / Safari WebGPU requirement).
    const dp1 = dFdx(positionView).toVar();
    const dp2 = dFdy(positionView).toVar();
    const duv1 = dFdx(coords).toVar();
    const duv2 = dFdy(coords).toVar();
    const dist = length(cameraPosition.sub(positionWorld));
    const fade = smoothstep(farM, nearM, dist).mul(strength).toVar();
    If(fade.greaterThan(0.001), () => {
      const n = normalize(prev).toVar();
      const grad2 = max(dot(duv1, duv1), dot(duv2, duv2));
      const lod = log2(max(grad2.mul(texScale2), 1.0)).mul(0.5);
      const mapN = texture(map, coords).level(lod).xyz.mul(2).sub(1).toVar();
      const m = vec3(mapN.x.mul(fade), mapN.y.mul(fade), mapN.z).toVar();
      const dp2p = cross(dp2, n);
      const dp1p = cross(n, dp1);
      const t = dp2p.mul(duv1.x).add(dp1p.mul(duv2.x));
      const b = dp2p.mul(duv1.y).add(dp1p.mul(duv2.y));
      const inv = inversesqrt(max(dot(t, t), dot(b, b)).max(1e-8));
      out.assign(normalize(t.mul(inv).mul(m.x).add(b.mul(inv).mul(m.y)).add(n.mul(m.z))));
    });
    return out;
  })();
}
