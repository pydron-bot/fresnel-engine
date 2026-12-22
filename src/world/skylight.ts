/**
 * The sky's light on a world: gives the world's materials a share of the scene's environment map of their own, apart
 * from what the cars and other shiny things take.
 */

/** A material with an environment intensity of its own (three's standard / physical node materials). */
interface EnvLit {
  envMap: unknown;
  envMapIntensity: number;
  isMeshStandardNodeMaterial?: boolean;
  isMeshStandardMaterial?: boolean;
  userData: Record<string, unknown>;
}

/** How much of the sky's own light (its environment map) the world takes, beside the hemisphere fill. */
export const WORLD_SKYLIGHT = 0.16;

/**
 * Light the world's standard materials under `root` from the sky's environment at `intensity`: walls take the colour
 * of the sky they face, and wet or polished surfaces catch it. The cars take the scene's whole environment. Each
 * material gets the environment as its own map (set before it first compiles; the sky re-bakes into the same texture
 * through the day, and the strength is a uniform). A material is only ever set once.
 */
export function worldSkylight(root: { traverse(fn: (o: { material?: unknown }) => void): void }, env: unknown, intensity = WORLD_SKYLIGHT): number {
  if (!env) return 0;
  let n = 0;
  root.traverse((o) => {
    const mats = o.material === undefined ? [] : Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats as EnvLit[]) {
      if (!m || (!m.isMeshStandardNodeMaterial && !m.isMeshStandardMaterial) || m.userData.keepIbl || m.userData.worldSkylight) continue;
      m.envMap = env;
      m.envMapIntensity = intensity;
      m.userData.worldSkylight = true;
      n++;
    }
  });
  return n;
}
