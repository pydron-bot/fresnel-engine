/**
 * Procedural textures baked once per page. The sky's moon map and the clouds' noise volumes come out the same every
 * time, and baking them on the CPU took seconds of every world's boot (Curbside: ~4 s a map switch on a slow CPU).
 *
 * `bakeOnce(key, bake)` bakes the first time and keeps that texture as a template, never drawn; every call (the first
 * included) gets a clone: its own texture object (its own GPU copy, freed with its world) on the template's pixels
 * (`texture.source`, shared, never written). A world that frees its textures (`freeWorld`) frees the clone; the next
 * world's clone uploads the same pixels again, without baking them.
 */
import type * as THREE from 'three/webgpu';

const templates = new Map<string, THREE.Texture>();

export function bakeOnce<T extends THREE.Texture>(key: string, bake: () => T): T {
  let t = templates.get(key) as T | undefined;
  if (!t) templates.set(key, (t = bake()));
  const c = t.clone() as T;
  c.userData.keepCpuData = true;
  c.needsUpdate = true;
  return c;
}

/** Drop the templates (tests; or to let go of their pixels). */
export function clearBakedTextures(): void {
  templates.clear();
}
