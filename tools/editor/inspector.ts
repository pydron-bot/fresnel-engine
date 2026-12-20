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
  const included = new Set(shapes.map((s) => s.id));
  const contacts = sim.contactSnapshot().filter((c) => included.has(c.id));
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
  const edges = lines.length / 3;
  // Walking is a footprint query. Project onto the eye plane so the marker is
  // visible in first person without inventing a contact height in the export.
  const player = { x: sim.player.x, y: sim.player.y, z: sim.player.z, radius: sim.radius };
  const y = player.y + 1.6;
  // Outline the walking footprint and eye height in the detached orbit view.
  for (let i = 0; i < 32; i++) {
    for (const k of [i, i + 1]) {
      const a = (k * Math.PI) / 16;
      lines.push(player.x + player.radius * Math.cos(a), player.y, player.z + player.radius * Math.sin(a));
    }
  }
  lines.push(player.x, player.y, player.z, player.x, y, player.z);
  for (const { x, z, normalX: nx, normalZ: nz } of contacts) {
    const r = 0.04;
    lines.push(x, y - r, z, x, y + r, z);
    lines.push(x - nz * r, y, z + nx * r, x + nz * r, y, z - nx * r);
    const tipX = x + nx * 0.14,
      tipZ = z + nz * 0.14;
    lines.push(x, y, z, tipX, y, tipZ);
    for (const sign of [-1, 1]) lines.push(tipX, y, tipZ, tipX - nx * r, y + (sign * r) / 2, tipZ - nz * r);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(lines, 3));
  const colors = new Float32Array(lines.length);
  const amber = new T.Color(0xffbd50),
    cyan = new T.Color(0x35eadd);
  for (let i = 0; i < colors.length / 3; i++) (i < edges ? amber : cyan).toArray(colors, i * 3);
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  const material = new T.LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false });
  const overlay = new T.LineSegments(geometry, material);
  overlay.renderOrder = 50;
  play.scene.add(overlay);
  return {
    data: {
      tick: sim.ticks,
      firedRules: sim.rules ? [...sim.rules.fired] : undefined,
      filter,
      ray,
      shapes,
      contacts,
      player,
    },
    dispose() {
      overlay.removeFromParent();
      material.dispose();
      geometry.dispose();
    },
  };
}
