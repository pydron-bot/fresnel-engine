// Run after npm run build. Measures scene collider construction, excluding rendering and JSON parsing.
import assert from 'node:assert/strict';
import { box, collisionScene, SceneHistory } from '../dist/experimental/index.js';

for (const count of [250, 1000, 2500]) {
  const nodes = Array.from({ length: count }, (_, i) => ({
    ...box('b' + i),
    position: [i % 50, 0, Math.floor(i / 50)],
    collider: { size: [0.8, 1, 0.8], offset: [0, 0, 0] },
  }));
  const scene = new SceneHistory({ version: 1, nodes }).read();
  const times = [];
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    const result = collisionScene(scene);
    times.push(performance.now() - start);
    assert.equal(result.bounds.size, count);
    assert.equal(result.world.raycast3D(0, 4, 0, 0, -1, 0, 10)?.hitId, 'b0');
  }
  const median = times.slice(1).sort((a, b) => a - b)[2];
  console.log(
    count,
    'colliders · median',
    median.toFixed(2),
    'ms · samples',
    times.slice(1).map((v) => v.toFixed(2)),
  );
}
