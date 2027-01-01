import { fx } from '../../src/webgpu/core/shaderfx';
import { silhouetteRimFeature } from '../../src/webgpu/materials/surfaceFx';
import { chartMeters, useMaps, phonePictures } from './finishMaps';
import * as T from 'three/webgpu';
import { blendSurface, paintMap, chart, localBounds } from '../../src/experimental/materialsShelf/blend';
import { visibleStack, weathered } from '../../src/experimental/materialsShelf/stack';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';
import { mix, normalize } from 'three/tsl';
import type { ShelfSample } from '../../src/experimental/materialsShelf/shelfMaterial';
import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { attachSubsurface } from '../../src/experimental/subsurface/sss';
import type { Coat } from '../../src/experimental/materialsShelf/coats';

const directions = ['Right', 'Left', 'Top', 'Bottom', 'Front', 'Back'];
type Slot = { part: string; label: string; mesh: T.Mesh; index: number };
/** Paths stop at child scene nodes. GLB instances can share materials, never the assignment. */
export function materialSlots(root: T.Object3D) {
  const slots: Slot[] = [];
  function visit(o: T.Object3D, path: string) {
    if (o !== root && o.userData.node) return;
    if (o instanceof T.Mesh) {
      const box = o === root && o.geometry instanceof T.BoxGeometry;
      const count = box ? 6 : Array.isArray(o.material) ? o.material.length : 1;
      for (let index = 0; index < count; index++) {
        const label = box
          ? directions[index]
          : root.userData.prop
            ? root.children.length === 1
              ? 'Stone'
              : o === root.children[0]
                ? 'Trunk'
                : 'Crown'
            : (o.name || 'Mesh ' + path) + (count > 1 ? ' · ' + (index + 1) : '');
        slots.push({ part: path + ':' + index, label, mesh: o, index });
      }
    }
    o.children.forEach((child, i) => visit(child, path + '.' + i));
  }
  visit(root, '0');
  return slots;
}
export function finishMaterial(c: Coat, uvMeters = 0, phone = phonePictures(), geometry?: T.BufferGeometry) {
  const active = visibleStack(c.stack, phone);
  const resources: { dispose(): void }[] = [];
  const normals: { node: any; weight: any }[] = [];
  const limit = active.length
    ? Math.floor((12 - active.filter((s) => s.mask === 'paint').length) / (active.length + 1))
    : Infinity;
  const pictures = (finish: Coat['finish'], baked?: Coat['baked']) => {
    if (!finish) return;
    const held = useMaps(finish, phone, limit);
    resources.push(held);
    return { finish, textures: held.textures, uvMeters, bakedChart: baked ? chart(baked) : undefined };
  };
  let surface!: ShelfSample;
  const handle = createShelfMaterial(c.recipe, {
    layers: weathered(c.layers, c.years),
    picture: pictures(c.finish, c.baked),
    compose: (input) => {
      surface = input;
      if (!active.length) return input;
      const local = localBounds(geometry);
      for (const s of active) {
        const source = getMaterialRecipe(s.recipe);
        const tileMeters = (s.finish?.tileMeters ?? source.tileMeters) / s.scale;
        let upper!: ShelfSample;
        const picture = pictures(s.finish ? { ...s.finish, tileMeters } : undefined);
        const layer = createShelfMaterial(
          { ...source, tileMeters },
          { picture, compose: (v) => (upper = v) },
        );
        resources.push(layer);
        const paint = s.mask === 'paint' ? paintMap(s.paint) : undefined;
        if (paint) resources.push(paint);
        const { sample, weight } = blendSurface(surface, upper, s, local, paint);
        if (picture?.textures.normal) normals.push({ node: layer.material.normalNode, weight });
        surface = sample;
      }
      return surface;
    },
  });
  for (const { node, weight } of normals)
    handle.material.normalNode = (normalize as any)(
      (mix as any)(handle.material.normalNode as any, node, weight),
    ) as never;
  if (handle.recipe.sssMm.some((v) => v > 0))
    attachSubsurface(handle.material, { mode: 'lut', mfpMm: handle.recipe.sssMm });
  const rim = c.rim && silhouetteRimFeature(c.rim.color, c.rim.strength, c.rim.exponent);
  if (rim) fx(handle.material).add(rim.feature);
  handle.material.name = handle.recipe.name;
  return {
    ...handle,
    rim,
    surface,
    dispose() {
      handle.dispose();
      for (const resource of resources.splice(0)) resource.dispose();
    },
  };
}
const releases = new WeakMap<T.Object3D, () => void>();
export function releaseCoats(root: T.Object3D) {
  releases.get(root)?.();
  releases.delete(root);
}
export function applyCoats(root: T.Object3D, coats?: Coat[]) {
  releaseCoats(root);
  if (!coats?.length || root.userData.standIn) return;
  const assignments = new Map(coats.map((c) => [c.part, c]));
  const originalParts = new Set(assignments.get('')?.original);
  const handles = new Map<Coat, Map<number, ReturnType<typeof finishMaterial>>>();
  const originals = new Map<T.Mesh, T.Material | T.Material[]>();
  for (const { mesh, index, part } of materialSlots(root)) {
    const c = assignments.get(part) ?? (originalParts.has(part) ? undefined : assignments.get(''));
    if (!c) continue;
    const meters =
      (c.finish?.images || c.stack?.some((s) => s.finish?.images)) && !root.userData.prop
        ? chartMeters(mesh.geometry)
        : 0;
    const key = c.stack?.length ? -1 - mesh.geometry.id : meters;
    let byScale = handles.get(c);
    if (!byScale) handles.set(c, (byScale = new Map()));
    let handle = byScale.get(key);
    if (!handle) {
      handle = finishMaterial(c, meters, phonePictures(), mesh.geometry);
      byScale.set(key, handle);
    }
    if (!originals.has(mesh)) {
      originals.set(mesh, mesh.material);
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.slice();
      else if (
        mesh === root &&
        mesh.geometry instanceof T.BoxGeometry &&
        assignments.size > Number(assignments.has(''))
      )
        mesh.material = Array(6).fill(mesh.material);
    }
    if (Array.isArray(mesh.material)) mesh.material[index] = handle.material;
    else mesh.material = handle.material;
  }
  releases.set(root, () => {
    for (const [mesh, old] of originals) mesh.material = old;
    for (const group of handles.values()) for (const handle of group.values()) handle.dispose();
  });
  return (part: string, layers: Coat['layers'], rim?: Coat['rim']) => {
    const assignment = assignments.get(part);
    if (assignment) handles.get(assignment)?.forEach((h) => {
      h.setLayers(weathered(layers, assignment.years));
      if (h.rim && rim) {
        h.rim.color.value.set(rim.color);
        h.rim.strength.value = rim.strength;
        h.rim.exponent.value = rim.exponent;
      }
    });
  };
}
