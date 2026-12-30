import type * as THREE from 'three/webgpu';

const extra = new WeakMap<THREE.Material, THREE.Texture[]>();

/**
 * Register textures sampled only inside opaque `Fn()` closures on `material`, so `prewarmTextures()` can upload them
 * before async pipeline compilation begins (avoiding GPU-process stalls inside `bindings.updateForRender`).
 */
export function registerPrewarmTextures(material: THREE.Material, ...textures: (THREE.Texture | null | undefined)[]): void {
  const valid = textures.filter((t): t is THREE.Texture => Boolean(t));
  if (!valid.length) return;
  const list = extra.get(material);
  if (list) list.push(...valid);
  else extra.set(material, valid);
}

/** Textures explicitly registered for `material` via {@link registerPrewarmTextures}. */
export function registeredPrewarmTextures(material: THREE.Material): readonly THREE.Texture[] {
  return extra.get(material) ?? [];
}
