import type * as T from 'three/webgpu';
import type { ModelCatalog } from '../../../tools/editor/models';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { grove, treeMaps, type Plant } from '../../../src/experimental/trees/grove';
import { solidTrunks } from './trunks';
import type { Item } from '../shell/document';
import { readTree } from './asset';

// Keep moving objects, hierarchies and nonuniform transforms on their authored GLB path.
export function stand(nodes: Item[], models: ModelCatalog) {
  const parents = new Set(nodes.map((n) => n.parent));
  const recipes = new Map<string, TreeRecipe | undefined>();
  const designs = new Map<string, { recipe: TreeRecipe; plants: Plant[] }>();
  const ids = new Set<string>();
  const solid: Item[] = [];
  for (const n of nodes) {
    if (
      !n.model ||
      n.parent ||
      parents.has(n.id) ||
      n.falling ||
      n.drive ||
      n.rule ||
      n.behavior ||
      n.instance ||
      n.visualOf ||
      n.person ||
      n.platform ||
      n.pickup
    )
      continue;
    const [scale, y, z] = n.scale;
    if (scale <= 0 || scale !== y || scale !== z || Math.abs(n.rotation[0]) + Math.abs(n.rotation[2]) > 1e-5)
      continue;
    if (!recipes.has(n.model)) {
      const asset = models.assets.get(n.model);
      try {
        recipes.set(n.model, asset && readTree(asset.data));
      } catch {
        recipes.set(n.model, undefined);
      } // Unknown or invalid recipe. Its embedded static mesh remains usable.
    }
    const recipe = recipes.get(n.model);
    if (!recipe) continue;
    const key = JSON.stringify(recipe);
    if (!designs.has(key)) designs.set(key, { recipe, plants: [] });
    designs
      .get(key)!
      .plants.push({
        x: n.position[0],
        y: n.position[1],
        z: n.position[2],
        yaw: 2 * Math.atan2(n.rotation[1], n.rotation[3]),
        scale,
      });
    ids.add(n.id);
    if (n.collider) solid.push(n);
  }
  if (!ids.size) return;
  const params = new URLSearchParams(location.search);
  const high = params.has('tier') ? params.get('tier') === 'high' : !matchMedia('(pointer: coarse)').matches;
  const season = ['spring', 'summer', 'autumn', 'winter'].indexOf(params.get('season') ?? 'summer');
  const wind = Number(params.get('wind') ?? 0.85);
  const maps = treeMaps(high);
  const groups: { tree: DesignedTree; plants: Plant[] }[] = [];
  let forest: ReturnType<typeof grove> | undefined;
  let stopped = false;
  return {
    ids,
    async mount(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera) {
      let start = performance.now();
      for (const { recipe, plants } of designs.values()) {
        const tree = await inSteps(DesignedTree.steps(recipe, high ? 'high' : 'phone'), async () => {
          if (!stopped && performance.now() - start > 7) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            start = performance.now();
          }
        });
        if (stopped) {
          tree.dispose();
          return;
        }
        groups.push({ tree, plants });
        maps.get(tree.shape);
      }
      forest = grove(groups, maps);
      scene.add(forest.group);
      await forest.warm(renderer, scene, camera);
      if (!stopped) renderer.domElement.dataset.forest = String(ids.size);
    },
    update(camera: T.Camera, dt: number) {
      forest?.update(
        camera,
        dt,
        Number.isFinite(wind) ? Math.min(3, Math.max(0, wind)) : 0.85,
        season < 0 ? 1 : season,
      );
    },
    drive: solidTrunks(solid),
    dispose() {
      stopped = true;
      forest?.dispose();
      for (const group of groups) group.tree.dispose();
      maps.dispose();
    },
  };
}
