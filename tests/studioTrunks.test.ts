import { expect, it } from 'vitest';
import { box } from '../src/experimental/scene';
import { DesignedTree } from '../src/experimental/trees/grow';
import { family } from '../src/experimental/trees/kinds';
import { painted, solidTrunks, trunkCollider } from '../examples/studio/trees/trunks';
import { CAR_BODY, createVehicleState, makeBody } from '../src/physics/arcadeVehicle';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import { MemoryWorldStore, createWorld, emptyTile, openWorld } from '../src/experimental/worldTiles';

function oak() {
  const n = box('oak');
  n.position = [0, 0, 0];
  const tree = DesignedTree.build({ preset: 'oak_medium' });
  n.collider = trunkCollider(tree.shape)!;
  tree.dispose();
  return n;
}
it('keeps walkers outside the trunk and allows passage just beside it', async () => {
  const store = new MemoryWorldStore(),
    tile = emptyTile(0, 0);
  const n = oak();
  tile.nodes.push(n);
  await createWorld(store, 'trees', [tile], [0, 3]);
  const { doc } = (await openWorld(store))!;
  const sim = new WorldRuntime(doc.manifest, async () => tile);
  await sim.whenReady();
  sim.keys.add('KeyW');
  for (let i = 0; i < 100; i++) sim.step();
  expect(sim.player.z).toBeGreaterThan(n.collider!.size[0] / 2);
  expect(sim.player.z).toBeLessThan(1.5);
  sim.teleport(2, 3);
  for (let i = 0; i < 100; i++) sim.step();
  expect(sim.player.z).toBeLessThan(-2);
  sim.dispose();
});
it('stops the nose and preserves sideways speed for short and long cars', () => {
  const n = oak(),
    drive = solidTrunks([n]);
  for (const body of [CAR_BODY, makeBody(1, -3, 3, 5)]) {
    const car = createVehicleState(0, body.reach, Math.PI);
    car.body = body;
    car.vz = -10;
    car.vx = 3;
    drive(car);
    expect(car.z).toBeCloseTo(body.reach + n.collider!.size[0] / 2);
    expect(car.vz).toBeCloseTo(0);
    expect(car.vx).toBeCloseTo(3);
  }
});

it('holds everything of every kind that somebody could walk into', () => {
  for (const preset of DesignedTree.kinds) {
    const tree = DesignedTree.build({ preset }, 'high');
    const { size, offset } = trunkCollider(tree.shape)!,
      box = tree.lod[0];
    expect(painted({ size, offset }), preset).toBe(true);
    // The trunk itself, or all the wood of a plant without one.
    const thick = ['cactus', 'cane'].includes(family(preset));
    const p = box.getAttribute('position'),
      leaf = box.getAttribute('aFoliage');
    const foot = tree.shape.limbs.find((l) => l.order === 0 && l.id >= 0)!.sections[0].radius;
    let furthest = 0;
    for (let i = 0; i < p.count; i++) {
      if (leaf.getX(i) > 0.5 || p.getY(i) > (thick ? 1.6 : 0.3)) continue;
      const out = Math.max(
        Math.abs(p.getX(i) - offset[0]) - size[0] / 2,
        Math.abs(p.getZ(i) - offset[2]) - size[2] / 2,
      );
      // Other limbs of a tree or bush may start low.
      if (thick || Math.hypot(p.getX(i), p.getZ(i)) <= foot * 1.05) furthest = Math.max(furthest, out);
    }
    expect(furthest, preset).toBeLessThan(0.02);
    if (thick) expect(size[1], preset).toBeGreaterThanOrEqual(Math.min(1.6, tree.shape.height) - 1e-9);
    tree.dispose();
  }
  const width = (preset: 'barrel_cactus' | 'prickly_pear' | 'bamboo') => {
    const tree = DesignedTree.build({ preset });
    tree.dispose();
    return trunkCollider(tree.shape)!.size[0];
  };
  expect(width('barrel_cactus')).toBeGreaterThan(0.75);
  expect(width('prickly_pear')).toBeGreaterThan(0.9);
  expect(width('bamboo')).toBeGreaterThan(0.75);
});

it('has no box for a young palm until its trunk is there to walk into', () => {
  for (const preset of ['coconut_palm', 'date_palm', 'fan_palm'] as const)
    for (let years = 1; years <= 12; years++) {
      const tree = DesignedTree.build({ preset, years });
      tree.dispose();
      const trunk = tree.shape.limbs[0].sections;
      const collider = trunkCollider(tree.shape),
        label = preset + ' at ' + years;
      if (years <= 5) expect(collider, label).toBeNull();
      expect(!!collider, label).toBe(trunk.at(-1)!.point.y >= 0.4);
      // The box is no wider than the trunk, which may lean over its edge further up.
      if (collider) expect(collider.size[0], label).toBeLessThanOrEqual(2 * trunk[0].radius + 1e-9);
    }
});
