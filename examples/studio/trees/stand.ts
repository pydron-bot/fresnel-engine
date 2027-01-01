import type * as T from 'three/webgpu';
import type { ModelCatalog } from '../../../tools/editor/models';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { grove, treeMaps, type Plant } from '../../../src/experimental/trees/grove';
import { painted, solidTrunks } from './trunks';
import type { Item } from '../shell/document';
import { savedTree } from './asset';

/** One grove for all the still trees in these nodes, which belong to the caller's copy of the scene.
 * Moving objects, hierarchies and nonuniform transforms keep their authored GLB. So do trees from an earlier
 * generator, as Play has to show what the editor shows. */
export function stand(nodes: Item[], models: ModelCatalog, storm: boolean, note: (text: string) => void) {
  const parents = new Set(nodes.map((n) => n.parent));
  const saved = new Map<string, ReturnType<typeof savedTree>>();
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
    if (!saved.has(n.model)) {
      const asset = models.assets.get(n.model);
      let tree: ReturnType<typeof savedTree>;
      try {
        tree = asset && savedTree(asset.data);
      } catch {
        tree = undefined;
      } // Unknown or invalid recipe. Its embedded static mesh remains usable.
      saved.set(n.model, tree);
      if (tree && !tree.current)
        note(
          asset!.name +
            ' was grown by an earlier version. It keeps that shape, without wind or distant pictures. To renew it, choose Grow again in Assets.',
        );
    }
    const tree = saved.get(n.model);
    if (!tree) continue;
    // The tree may have grown since it was planted.
    if (n.collider && painted(n.collider)) n.collider = structuredClone(tree.trunk) ?? undefined;
    if (!tree.current || tree.fixedDetail) continue;
    const { recipe } = tree;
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
  const calm = storm ? 2 : 0.85,
    wind = Number(params.get('wind') ?? calm);
  const maps = treeMaps(high);
  const groups: { tree: DesignedTree; plants: Plant[] }[] = [];
  let forest: ReturnType<typeof grove> | undefined;
  let stopped = false;
  return {
    ids,
    async mount(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera) {
      let start = performance.now();
      const rest = async () => {
        if (!stopped && performance.now() - start > 7) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          start = performance.now();
        }
      };
      for (const { recipe, plants } of designs.values()) {
        const tree = await inSteps(DesignedTree.steps(recipe, high ? 'high' : 'phone'), rest);
        if (stopped) {
          tree.dispose();
          return;
        }
        groups.push({ tree, plants });
        await inSteps(maps.steps(tree.shape), rest);
        if (stopped) return;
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
        Number.isFinite(wind) ? Math.min(3, Math.max(0, wind)) : calm,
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
