import * as T from 'three/webgpu';
import { outline } from '../../src/experimental/spatial';
import { traceRay } from '../../src/experimental/panel';
import type { PlaySession } from './play';

export type OutlineFilter = 'all' | 'hit' | 'selected';

/** An immutable sample. Camera and runtime input stay untouched. */
export function inspectFrame(play: PlaySession, filter: OutlineFilter, selected: ReadonlySet<string>) {
  const { camera, sim } = play;
  const direction = camera.getWorldDirection(new T.Vector3());
  const ray = traceRay(sim.collision, camera.position.toArray(), direction.toArray(), 48);
  const shapes = sim.doc.nodes.flatMap(({ id }) => {
    if (filter === 'hit' && ray.hit?.id !== id) return [];
    if (filter === 'selected' && !selected.has(id)) return [];
    const c = sim.collision.get(id);
    return c ? [{ id, ...outline(c) }] : [];
  });
  const lines: number[] = [];
  for (const { points, y } of shapes) {
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i],
        [u, v] = points[(i + 1) % points.length];
      for (const h of y) lines.push(x, h, z, u, h, v);
      lines.push(x, y[0], z, x, y[1], z);
    }
  }
  const end = camera.position.clone().addScaledVector(direction, ray.hit?.distance ?? ray.range);
  lines.push(...camera.position.toArray(), ...end.toArray());
  if (ray.hit)
    lines.push(
      ...end.toArray(),
      ...end.addScaledVector(new T.Vector3().fromArray(ray.hit.normal), 0.45).toArray(),
    );
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(lines, 3));
  const material = new T.LineBasicMaterial({ color: 0xffbd50, depthTest: false, depthWrite: false });
  const overlay = new T.LineSegments(geometry, material);
  overlay.renderOrder = 50;
  play.scene.add(overlay);
  return {
    data: { tick: sim.ticks, filter, ray, shapes },
    dispose() {
      overlay.removeFromParent();
      material.dispose();
      geometry.dispose();
    },
  };
}
