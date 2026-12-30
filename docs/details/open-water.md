# Open water · integration notes

[Current guide](../roadmap/open-water.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

#### An open sea and a boat

`StormSea` is one draw from the camera to the horizon, with a single `state` from calm (0) to storm (1). Its `sample`
and `heightAt` give physics the surface that is drawn (any `HullWater`, an object with `heightAt(x, z)`, will do for a
hull). `FoamField` holds the foam that boats leave, and `BuoyantHull` (`fresnel-engine/vehicles`) floats, planes, slams
and turns on it.

```ts
import { FoamField, StormSea } from 'fresnel-engine/webgpu';
import { BuoyantHull, LIFEBOAT_HULL } from 'fresnel-engine/vehicles';

const foam = new FoamField({ span: 170 });
const sea = new StormSea({ windAngle: -38, depthAt: (x, z) => -heightAt(x, z) });
scene.add(sea.createMesh({ foam }));
const hull = new BuoyantHull(LIFEBOAT_HULL);
hull.place(0, sea.heightAt(0, 0), 0, 0);

// Each fixed step.
sea.state = stormStrength; // ease this over seconds
sea.time += dt;
hull.update(dt, { throttle, steer, boost }, sea, { x: windX, z: windZ });
foam.wake({ x: hull.position.x, z: hull.position.z, yaw: hull.yaw, speed: hull.speed, length: 9.4, beam: 3.3 }, dt);
if (hull.slam) splash(hull.slam);

// Each frame.
hull.interpolate(alpha);
boat.position.copy(hull.renderPosition);
boat.quaternion.copy(hull.renderQuaternion);
sea.setLighting({ sunDir: sky.lightDir, sunColor, horizon: sky.skyHorizon, zenith: sky.skyZenith });
sea.update(0, camera.position);
foam.update(dt, boat.position.x, boat.position.z);
```

`depthAt` and `shelterAt` bend the sea to a coast: waves flatten in the shallows and behind a breakwater, and surf runs
along the shore. Take contacts from any collision system and hand them to `hull.push(nx, nz, depth)`, which returns the
speed of the hit. At night, `sea.setSpot(0 | 1, …)` lights the water with a searchlight or a lighthouse and
`sea.setLamps(…)` mirrors a few lamps in it. Far water fades into the sky's horizon; `sea.setFog(color)` gives it another
colour. To hide the line where a stormy sea meets the sky, create the pipeline with `settings: { horizonHaze: true }`
and set `sky.horizonHaze` (0 to 1) and `sky.horizonHazeColor`.

For short waves worked out on the graphics card, waves that break on a beach, a wake that lifts the water, and a camera
that goes under, see [Open water](../roadmap/open-water.md) (experimental, built on `StormSea`).

For a town by the sea, where people stand at the water's edge, `StormSea` takes these options as well. Left out, the
sea looks and costs as before.

- `softShore: true`: the edge runs up the sand and drains back, and the sand shows through the first half metre. It
  needs a seabed drawn under it. `clipLand: true` drops the sea under the land, for a camera that can go below it.
- `waveScale`, `surfScale`, `facetScale`: lower waves for a lake, a narrower band of surf, finer ripples for a low camera.
- `collarAt(x, z)`: 0 to 1, foam round what stands in the water. `deckMaskAt(x, z)`: 0 under a road that lies close to
  the water, so that no wave comes through it.
- `sea.setFogRange({ near, far, away, toward, sunXZ })` follows a `THREE.Fog` and the sky's edge, `sea.setLevelOffset(y)`
  a world that moves up and down (`WorldLift`), `sea.setStormSurge(m)` sends the wash further up a beach,
  `sea.setSurfaceTone(reflection, foam)` dims both at night, and `sea.setFoam(field)` changes the foam field in play.

`WaterWakes` covers whatever else gets wet: cars at the water's edge, hulls, swimmers, buoys. You give it the depth
of the water and a list of bodies; it lays the foam (its `field` is a `FoamField`) and throws the spray to you. Where
`depth` is 0 nothing happens, so a car with two wheels in the sea sprays on that side only.

```ts
import { WaterWakes } from 'fresnel-engine/webgpu';

const wakes = new WaterWakes({
  depth: (x, z) => Math.max(0, -heightAt(x, z)),
  spray: (d) => particles.emit({ ...d, gravity: -9.8, sizeStart: d.size, sizeEnd: d.size + d.grow, rgb: daylight }),
  splash: (x, z, strength) => playSplash(x, z, strength),
});
// Each frame: every body in or near the water, by name.
wakes.step(dt, player.x, player.z, [{ id: 'car', kind: 'wheels', x, z, yaw, vx, vz, length: 4.5, beam: 1.9 }]);
```

The water's shader reads `wakes.field.texture`: red is how much foam lies there, green how much air is under it.

### 13.4 Water Systems and Map Water (`core`)

The engine ships three complementary water layers:
- `WaterSurface` (`src/world/water.ts`): single shared Gerstner wave table for CPU buoyancy + GPU displacement.
- `CrestOcean` (`src/webgpu/water/ocean.ts`): open-sea surface with Snell's window, subsurface scatter, Fresnel sky
  reflection, CPU `sample(x, z, t)`, and optional `OceanWakeSource` wake input.
- Multi-resolution lake (`src/webgpu/water/water.ts`): 4 Gerstner cascades (`256²`), CDClipmap mesh, geometric
  refracted caustics (`addCausticsTo`), rain ripples (`rainRippleSlope`), and `WakeField` wakes.
- *Map water integration (6.9.0 / `ext/map-fidelity`)* applies these to map `water` polygons (Test Lake basin, Low
  Key sea/harbor) with tier-scaled cascades and zero mid-game compiles. Compiled snippet: [`tests/docs/renderingAndLook.ts`](../../tests/docs/renderingAndLook.ts).
