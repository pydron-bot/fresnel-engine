import * as T from 'three/webgpu';
import type { SceneNode } from '../../src/experimental/scene';

/** Account for the actual canvas, including drawers and split panels. */
export function aimAt(ray: T.Raycaster, canvas: HTMLCanvasElement, camera: T.Camera, e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(
    new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
    camera,
  );
  return ray;
}

/** Preorder, preserving the order in which siblings appear in the document. */
export function sceneRows(nodes: readonly SceneNode[]) {
  const branches = new Map<string | null, SceneNode[]>();
  for (const n of nodes) {
    if (!branches.has(n.parent)) branches.set(n.parent, []);
    branches.get(n.parent)!.push(n);
  }
  const rows: { node: SceneNode; depth: number }[] = [];
  function append(parent: string | null, depth: number) {
    for (const node of branches.get(parent) ?? []) {
      rows.push({ node, depth });
      append(node.id, depth + 1);
    }
  }
  append(null, 0);
  return rows;
}
