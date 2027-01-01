import { Group, Mesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { dress, nightGuard } from '../examples/studio/guards/person';
import { guardAt, saved } from '../examples/studio/shell/document';

for (const style of ['harbour', 'station', 'gatehouse'] as const) {
  it(style + ' walks, turns and looks around in a single phone draw', () => {
    const root = new Group();
    const actor = nightGuard(style, root);
    const skin = actor.mesh;
    const visible: Mesh[] = [];
    root.traverseVisible((o) => {
      if (o instanceof Mesh) visible.push(o);
    });
    expect(visible).toHaveLength(1);
    const triangles = (skin.geometry.index?.count ?? skin.geometry.getAttribute('position').count) / 3;
    console.log(style, triangles, 'triangles');
    expect(triangles).toBeGreaterThan(2000);
    expect(triangles).toBeLessThan(12000);
    const leg = root.getObjectByName('thighL')!,
      head = root.getObjectByName('head')!;
    // Rest positions measured on the previous broad Idle, in local meters.
    const spread = { harbour: [0.2912, 0.3000], station: [0.2641, 0.2753], gatehouse: [0.2965, 0.3065] };
    for (const [i, side] of ['L', 'R'].entries()) {
      const hand = root.getObjectByName('hand' + side)!.getWorldPosition(new Vector3());
      const inward = spread[style][i] - Math.abs(hand.x);
      expect(inward).toBeGreaterThanOrEqual(0.04);
      expect(inward).toBeLessThanOrEqual(0.06);
      expect(root.getObjectByName('lowerArm' + side)!.rotation.x).toBeLessThan(-0.3);
    }
    const start = leg.quaternion.clone();
    let swing = 0;
    for (let i = 0; i < 60; i++) {
      actor.step(1.6, 0, 1 / 60);
      swing = Math.max(swing, start.angleTo(leg.quaternion));
    }
    expect(swing).toBeGreaterThan(0.35);
    root.rotation.y = Math.PI;
    actor.step(0, Math.PI, 1 / 60);
    expect(actor.model.getWorldDirection(new Vector3()).z).toBeGreaterThan(0.98);
    for (let i = 0; i < 75; i++) actor.step(0, Math.PI, 1 / 60);
    expect(actor.model.getWorldDirection(new Vector3()).z).toBeLessThan(-0.99);
    const stopped = leg.quaternion.clone(),
      glance = head.quaternion.clone();
    let sweep = 0;
    for (let i = 0; i < 360; i++) {
      actor.step(0, Math.PI, 1 / 60);
      sweep = Math.max(sweep, glance.angleTo(head.quaternion));
      expect(stopped.angleTo(leg.quaternion)).toBeLessThan(0.16);
    }
    expect(sweep).toBeGreaterThan(0.35);
    root.updateMatrixWorld();
    skin.computeBoundingBox();
    expect(Math.abs(skin.boundingBox!.min.y)).toBeLessThan(0.045);
    actor.dispose();
    expect(root.children).toHaveLength(0);
  });
}

it('shares clothes but never bone transforms, releasing resources after the last instance', () => {
  const a = nightGuard('station', new Group()),
    b = nightGuard('station', new Group());
  expect(a.mesh.geometry === b.mesh.geometry).toBe(true);
  expect(a.mesh.skeleton === b.mesh.skeleton).toBe(false);
  expect(a.mesh.skeleton.bones[0] === b.mesh.skeleton.bones[0]).toBe(false);
  let frees = 0;
  a.mesh.geometry.addEventListener('dispose', () => frees++);
  a.dispose();
  expect(frees).toBe(0);
  b.step(1, 0, 1 / 60);
  b.dispose();
  expect(frees).toBe(1);
});

it('keeps the original editable box outfit available for undo', () => {
  const items = guardAt([0, -0.5, 0]);
  items[0].watchStyle = 'harbour';
  saved({ version: 1, nodes: items });
  const objects = new Map(items.map((n) => [n.id, new Group()]));
  const actor = dress(items[0], items, (id) => objects.get(id))!;
  expect(items.slice(1).every((n) => !objects.get(n.id)!.visible)).toBe(true);
  actor.dispose();
  expect([...objects.values()].every((o) => o.visible)).toBe(true);
});
