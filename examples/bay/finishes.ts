import * as T from 'three/webgpu';
import { surfaceTile, type SurfaceFinish } from '../../src/experimental/surfaceTile';

export function finishFor(name: string) {
  switch (name) {
    case 'Paving':
      return ['granite', 45, 20] as const;
    case 'Deck board':
      return ['cedar', 1, 1] as const;
    case 'Parking':
      return ['asphalt', 1, 0.4] as const;
    case 'Boulevard':
      return ['asphalt', 11, 1] as const;
    case 'Avenue':
      return ['asphalt', 1, 3] as const;
  }
}
export async function harbourFinishes(phone: boolean) {
  const images = new Map<SurfaceFinish, T.Texture>();
  const loader = new T.TextureLoader();
  if (!phone)
    await Promise.all(
      (['asphalt', 'granite', 'cedar'] as const).map(async (kind) => {
        try {
          const tex = await loader.loadAsync(new URL(`./${kind}.webp`, import.meta.url).href);
          tex.colorSpace = T.SRGBColorSpace;
          tex.wrapS = tex.wrapT = T.RepeatWrapping;
          tex.anisotropy = 4;
          images.set(kind, tex);
        } catch {
          /* Offline preview can still use the procedural version. */
        }
      }),
    );
  const maps = new Map<SurfaceFinish, ReturnType<typeof surfaceTile>>();
  const owned: T.Texture[] = [];
  function apply(
    material: T.MeshStandardMaterial,
    finish: NonNullable<ReturnType<typeof finishFor>>,
    relief = !phone,
  ) {
    const [kind, rx, ry] = finish;
    let tile = maps.get(kind);
    if (!tile) {
      tile = surfaceTile(kind, phone ? 64 : 128);
      maps.set(kind, tile);
    }
    const channel = (pixels: Uint8Array, srgb = false) => {
      const map = new T.DataTexture(pixels, tile.size, tile.size);
      map.wrapS = map.wrapT = T.RepeatWrapping;
      map.magFilter = T.LinearFilter;
      map.minFilter = T.LinearMipMapLinearFilter;
      map.generateMipmaps = true;
      map.repeat.set(rx, ry);
      if (srgb) map.colorSpace = T.SRGBColorSpace;
      map.needsUpdate = true;
      owned.push(map);
      return map;
    };
    const image = images.get(kind);
    if (image) {
      const base = image.clone();
      base.repeat.set(rx, ry);
      // The default deck boards span four metres, with the grain running along X.
      if (kind === 'cedar') base.repeat.set(1, 0.15);
      owned.push(base);
      material.map = base;
      material.color.setScalar(kind === 'asphalt' ? 2.1 : 1.38);
    } else material.map = channel(tile.color, true);
    if (relief) {
      material.roughnessMap = channel(tile.roughness);
      material.normalMap = channel(tile.normal);
    }
  }
  return {
    apply,
    dispose() {
      for (const map of owned) map.dispose();
      for (const t of images.values()) t.dispose();
      images.clear();
      maps.clear();
    },
  };
}

/** One transparent batch projects the lamp footprints onto the flat quay. */
export function lanternLight(scene: T.Scene, lamps: T.Vector3[]) {
  const n = 64,
    pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const d = Math.hypot(((i % n) + 0.5) / n - 0.5, (Math.floor(i / n) + 0.5) / n - 0.5) * 2;
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d * d) ** 3)], i * 4);
  }
  const map = new T.DataTexture(pixels, n, n);
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const mat = new T.MeshBasicMaterial({
    map,
    color: 0xffa354,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const geo = new T.PlaneGeometry(8.5, 6.8);
  const mesh = new T.InstancedMesh(geo, mat, lamps.length);
  for (const [i, p] of lamps.entries())
    mesh.setMatrixAt(i, new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(p.x, 0.006, p.z + 2.85));
  scene.add(mesh);
  return {
    update(day: number, rain: number) {
      mat.opacity = (1 - day) * (0.36 + rain * 0.16);
      mesh.visible = mat.opacity > 0.005 && lamps.length > 0;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}

/** Sun-bleached limewash with grime under eaves and salt staining along the plinth.
 * Each building uses its own vertex tint over one shared, mipmapped texture. */
export function limewash(phone: boolean) {
  const n = phone ? 128 : 256;
  const pixels = new Uint8Array(n * n * 4);
  function noise(x: number, y: number) {
    let h = Math.imul(x + 13, 0x45d9f3b) ^ Math.imul(y + 1, 0x21f0aaad);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function patch(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    const mix = T.MathUtils.lerp;
    return mix(mix(noise(i, j), noise(i + 1, j), x - i), mix(noise(i, j + 1), noise(i + 1, j + 1), x - i), y - j);
  }
  for (let x = 0; x < n; x++) {
    const u = x / n;
    const streak = patch(69 * u, 0);
    for (let y = 0; y < n; y++) {
      const v = y / n;
      const salt = Math.max(0, 1 - v * 6 - streak * 0.32);
      const shadow = Math.max(0, 1 - (1 - v) * 14);
      const shade =
        208 + noise(x, y) * 26 + patch(u * 14, v * 15) * 21 - 87 * salt - 52 * shadow - 13 * streak * shadow;
      pixels.set([shade, shade, shade - 3 * salt, 255], 4 * (y * n + x));
    }
  }
  const map = new T.DataTexture(pixels, n, n);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
