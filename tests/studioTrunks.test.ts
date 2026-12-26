import { expect, it } from 'vitest';
import { box } from '../src/experimental/scene';
import { DesignedTree } from '../src/experimental/trees/grow';
import { solidTrunks, trunkCollider } from '../examples/studio/trees/trunks';
import { CAR_BODY, createVehicleState, makeBody } from '../src/physics/arcadeVehicle';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import { MemoryWorldStore, createWorld, emptyTile, openWorld } from '../src/experimental/worldTiles';

function oak() {
  const n = box('oak');
  n.position = [0, 0, 0];
  const tree = DesignedTree.build({ preset: 'oak_medium' });
  n.collider = trunkCollider(tree.shape);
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
