# Explosions, fire and particles

Use Render Lab to look at smoke against both sky and ground. For an explosion, separate the first bright burst from the longer dust trail. Give the ground a mark that outlives both.

## Spend the bright particles first

Here `scene` and `pipeline` come from the running game. The floor is flat at Y zero. Construct the pools once. Call `impact` at the contact point.

```ts with=scene
import { ParticleSystem, DecalSystem } from 'fresnel-engine';

const sparks = new ParticleSystem(scene, 128, 128);
const marks = new DecalSystem(scene, 24);
pipeline.hideFromPrePass(marks.mesh, ...sparks.meshes);
function impact(x: number, z: number) {
  sparks.burst({
    x, y: 0.25, z, count: 16,
    colorStart: 0xffd26a, colorEnd: 0xff5a1a, additive: true,
  });
  marks.spawn({
    kind: 'scorch', x, y: 0.02, z, nx: 0, ny: 1, nz: 0,
    width: 3, life: 24,
  });
}
```

Each frame call `sparks.update(dt, windX, windZ)` with elapsed seconds and the wind components in metres per second. Advance the marks with `marks.update(dt)`. Replace the upward normal with the terrain normal on slopes. Use an ordinary translucent material for soot. Additive black cannot darken the image.

## Keep a fire alive

Emit a few bursts per second from changing points on the fuel. Accumulate simulation time so faster phones do not emit more sparks. Stop the source when fuel runs out and leave the pool running until the last spark expires.

Large transparent billboards cost pixels even when the pool is small. Use `PointSpriteCloud` for world-sized embers. A native WebGPU point is one pixel wide. A visual flash does not damage anything. Apply damage separately in the simulation.
