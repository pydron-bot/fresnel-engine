import { CollisionWorld } from '../src/physics/collision';
import { box } from '../src/experimental/scene';
import type { Item } from '../examples/studio/shell/document';
import { simulation } from '../examples/studio/guards/simulation';

const world = new CollisionWorld();
for (let i = 0; i < 6; i++) {
  const x = i % 2 ? 5 : -5,
    z = (Math.floor(i / 2) - 1) * 10;
  world.addBox('bay' + i, x - 1, z - 2, x + 1, z + 2, 'solid', 3, -0.5);
}
const items = Array.from({ length: 10 }, (_, i): Item => ({
  ...box('guard' + i),
  position: [i % 2 ? 10 : -10, -0.5, (Math.floor(i / 2) - 2) * 6],
  guard: {
    patrol: [
      [0, 4],
      [i % 2 ? -2 : 2, 3],
    ],
    sight: 15,
    angle: 110,
    hearing: 10,
    memory: 3,
    speed: 2,
    notice: 'chase',
    lost: 'search',
    catch: 'signal',
  },
}));
const t = performance.now();
const sim = simulation(items, world);
const setup = performance.now() - t,
  samples: number[] = [];
let seen = 0;
for (let i = 0; i < 3900; i++) {
  const player = { x: Math.sin(i / 80) * 2, y: -0.5, z: 13 * Math.sin(i / 200) };
  const start = performance.now();
  sim.step(player);
  const elapsed = performance.now() - start;
  if (i >= 300) samples.push(elapsed);
  if (sim.guards.some((g) => g.state.seen)) seen++;
}
samples.sort((a, b) => a - b);
console.log({
  setupMs: setup,
  steps: samples.length,
  ticksWithSight: seen,
  meanMs: samples.reduce((a, b) => a + b, 0) / samples.length,
  p95Ms: samples[Math.floor(0.95 * samples.length)],
});
