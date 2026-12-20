import { applySurfaceGraph } from '../../src/experimental/shaderMaterial';
import * as T from 'three/webgpu';
import { generatePatternPixels, textureRefKey, type TextureRef } from '../../src/experimental/materials';
import type { Surface } from '../../src/experimental/scene';

interface CachedTexture {
  key: string;
  texture: T.DataTexture;
  users: number;
}

const DEFAULT_SIZE = 64;
const cache = new Map<string, CachedTexture>();
const owners = new WeakMap<T.Texture, CachedTexture>();

function acquireTexture(ref: TextureRef, kind: 'color' | 'linear'): T.DataTexture {
  const key = kind + ':' + textureRefKey(ref);
  let entry = cache.get(key);
  if (!entry) {
    const pixels = generatePatternPixels(ref, {
      size: DEFAULT_SIZE,
      defaultColorA: '#ffffff',
      defaultColorB: kind === 'color' ? '#9aa4b2' : '#555555',
    });
    const texture = new T.DataTexture(pixels, DEFAULT_SIZE, DEFAULT_SIZE, T.RGBAFormat);
    texture.colorSpace = kind === 'color' ? T.SRGBColorSpace : T.NoColorSpace;
    texture.wrapS = T.RepeatWrapping;
    texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    const scale = ref.scale ?? 1;
    texture.repeat.set(scale, scale);
    texture.needsUpdate = true;
    entry = { key, texture, users: 0 };
    cache.set(key, entry);
    owners.set(texture, entry);
  }
  entry.users++;
  return entry.texture;
}

function releaseTexture(texture: T.Texture | null | undefined): void {
  if (!texture) return;
  const entry = owners.get(texture);
  if (!entry) return;
  if (--entry.users <= 0) {
    entry.texture.dispose();
    cache.delete(entry.key);
    owners.delete(entry.texture);
  }
}

export function createSurfaceMaterial(surface: Surface): T.MeshStandardMaterial {
  return configureMaterial(surface, new T.MeshStandardMaterial());
}

export function createStudioMaterial(surface: Surface) {
  if (!surface.shader) return createSurfaceMaterial(surface);
  return configureMaterial(surface, applySurfaceGraph(new T.MeshStandardNodeMaterial(), surface.shader));
}

function configureMaterial<M extends T.MeshStandardMaterial | T.MeshStandardNodeMaterial>(
  surface: Surface,
  mat: M,
) {
  let map: T.DataTexture | undefined;
  let roughnessMap: T.DataTexture | undefined;
  try {
    if (surface.map) map = acquireTexture(surface.map, 'color');
    if (surface.roughnessMap) roughnessMap = acquireTexture(surface.roughnessMap, 'linear');
    mat.setValues({
      color: surface.color,
      metalness: surface.metalness,
      roughness: surface.roughness,
      map: map ?? null,
      roughnessMap: roughnessMap ?? null,
    });
    return mat;
  } catch (error) {
    releaseTexture(map);
    releaseTexture(roughnessMap);
    throw error;
  }
}

export function disposeSurfaceMaterial(material: T.Material): void {
  if (material instanceof T.MeshStandardMaterial || material instanceof T.MeshStandardNodeMaterial) {
    releaseTexture(material.map);
    releaseTexture(material.roughnessMap);
  }
  material.dispose();
}

export function textureCacheStats(): { entries: number; users: number } {
  let users = 0;
  for (const entry of cache.values()) users += entry.users;
  return { entries: cache.size, users };
}
