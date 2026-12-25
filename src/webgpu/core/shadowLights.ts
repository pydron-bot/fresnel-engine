import * as THREE from 'three/webgpu';

export type ShadowLight = THREE.Light & { shadow?: THREE.LightShadow };

/** Per scene (weakly held, so a disposed scene can be collected): its shadow-casting lights and when they were found. */
const lightCache = new WeakMap<THREE.Scene, { at: number; lights: ShadowLight[] }>();
/** The scene's shadow-casting lights, looked up at most once a second. */
export function shadowLights(scene: THREE.Scene): ShadowLight[] {
  const now = performance.now();
  let entry = lightCache.get(scene);
  if (!entry) {
    entry = { at: -Infinity, lights: [] };
    lightCache.set(scene, entry);
  }
  if (now - entry.at > 1000) {
    const lights = entry.lights;
    lights.length = 0;
    scene.traverse((o) => { const l = o as ShadowLight; if (l.isLight && l.castShadow && l.shadow) lights.push(l); });
    entry.at = now;
  }
  return entry.lights;
}
