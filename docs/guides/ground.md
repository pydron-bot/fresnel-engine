# Ground and plants

Look at the ground on both sides of a track. If the contact point floats, check the coordinates before changing the shadow.

## Share the surface

Use metres in world X and Z. This block uses your `scene`. The exclusion leaves the middle of the ground clear for a road.

```ts with=scene
import { FoliageSystem, TerrainSystem, WindField } from 'fresnel-engine';

const sample = (x: number, z: number) =>
  Math.sin(x * 0.03) * Math.cos(z * 0.03) * 3 + 2;
const wind = new WindField();
const terrain = new TerrainSystem(scene, {
  size: 420, segments: 192, waterLevel: 0, heightAt: sample,
});
const plants = new FoliageSystem(scene, wind, {
  heightAt: sample, waterLevel: 0, treeCount: 180, grassCount: 1800,
  exclude: (x, z) => Math.abs(x) < 4,
});
console.log(sample(0, 10), terrain.normalAt(0, 10));
```

Use the same sample for props. On a slope, take the ground normal at each footprint. To avoid a jump when crossing a tile boundary, sample in world coordinates on both sides. Update `wind` once per step. Set plant lighting from the same sun as the sky.

## Check the cost

Doubling the segment count in both directions gives roughly four times the ground cells. Grass can cover the same pixel many times. Compare an eye-level walk with a view from above. A height function has only one height per point. Give bridges and tunnels their own surfaces and colliders.
