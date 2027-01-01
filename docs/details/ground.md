# Ground and plants · integration notes

[Current guide](../guides/ground.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 4.1 Terrain, water, wind, foliage, weather

These systems take the inputs `GameSky` produces (`sunDir`, `sunColor`, `night`, `skyZenith`, `skyHorizon`). Wire
them once, then update them every frame:

```ts
const heightAt = (x: number, z: number) => Math.sin(x * 0.03) * Math.cos(z * 0.03) * 3 - 1;
const wind = new WindField();
const terrain = new TerrainSystem(scene, { size: 420, segments: 192, waterLevel: 0, heightAt });
const water = new WaterSurface(scene, { size: 96, segments: 96, waterLevel: 0, center: [36, 28], heightAt });
const foliage = new FoliageSystem(scene, wind, { heightAt, waterLevel: 0, treeCount: 280, grassCount: 4000, exclude: (x, z) => Math.hypot(x - 36, z - 28) < 34 });
const weather = new WeatherSystem(scene, 520, 380);
const particles = new ParticleSystem(scene, 420, 420);
const decals = new DecalSystem(scene, 320);
sky.clouds?.injectCloudShadows(terrain.material);
pipeline.hideFromPrePass(decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
water.hideInReflection(foliage.grassMesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
weather.setMode('rain');

// Each frame (dt, time):
wind.update(dt);
weather.update(dt, camera.position, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
terrain.setWetness(weather.wetness);
terrain.setSnowCover(weather.snowCover);
sky.rain = weather.rainIntensity;
sky.wind = wind.strength;
foliage.setLighting(sky.sunDir, sky.sunColor, sky.night);
water.update(time, wind.strength, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog, weather.rainIntensity);
particles.update(dt, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
decals.update(dt);
```

**`TerrainSystem`** is one mesh with a `'terrain-surface'` feature: biome vertex colours, hex-tiled grain (3 taps),
wet shore, rain puddles, snow cover and Kaplanyan specular AA. `normalAt(x, z)` gives the surface normal for placing
decals.

**`WaterSurface`** is a planar Gerstner lake:

- **Shared wave table.** CPU and GPU evaluate one table, `GERSTNER_WAVES`, through `evalGerstner` with
  `NUMBER_WAVE_MATH` and `NODE_WAVE_MATH` respectively. `waveHeightAt(x, z, t, wind)` therefore matches the drawn
  surface, and `BoatActor` uses it for buoyancy.
- **Mirror reflection.** By default the scene is rendered a second time into a half-resolution target
  (`reflectionScale` 0.5). Use `hideInReflection(...)` for things that should not appear in it, and
  `reflections: false` to reflect the sky colours only.
- **Shoreline.** Passing `heightAt` bakes a depth map, which gives shallow-water tint and shore foam.

**`WindField`** holds a direction, a strength and radial gusts (`triggerGust(x, z, amplitude)`). Its `uniforms` feed
the foliage features. `sampleAt(x, z)` returns the wind vector for CPU code.

**`FoliageSystem(scene, wind, opts)`** draws instanced conifers (trunks and crowns) and grass. Wind sway is computed
on the GPU from per-instance roots. It exposes `treeColliders` (`[x, z, r][]`) for `CollisionWorld`.

**`WeatherSystem`** has the modes `'clear' | 'rain' | 'storm' | 'snow'` and ramps between them;
`setMode(m, instant)` skips the ramp. It draws instanced rain streaks and snow sprites, and exposes `rainIntensity`,
`snowIntensity`, `wetness`, `snowCover` and `lightningFlash` for the other systems.

**Colours and extent.** `TerrainSystem` takes a `palette` (`bed`, `shore`, `grass`, `meadow`, `rock`, `snow`), a
`snowLine` (`[from, to]` metres above the water, or `null`), `rockAt(x, z)` (0–1 bare rock where slope alone gives none:
a breakwater, a skerry) and a `floor`: cells wholly below that height are left out, so a seabed nobody sees costs no
triangles. With `swash: true` waves run up the shore: call `terrain.setShoreSwash(time, strength)` each frame, from 0 (still)
to 1.5 (heavy surf). `new WeatherSystem(scene, drops, flakes, { rainStyle: 'fine' })` draws shorter, thinner streaks of
varied brightness for rain at eye height; use two or three times the drops.

For an open sea, use `CrestOcean` (§2.9), or `StormSea` when the weather should change during play and a boat sails on
it (below). For woods on a bigger scale than `FoliageSystem`, use `buildBiomeSystem`
([WEBGPU_MODULES.md](../WEBGPU_MODULES.md#biomes-hyper-foliage)). For the Render Lab lake with wake simulation and an underwater view, use
`buildCrestWater(world, …)`.

#### Hills under a flat game

`WorldLift` (`fresnel-engine/urban`) draws a flat world as land in relief. Traffic, crowds and physics stay on their
plane; every vertex of the scene is raised by the land's height at its own x and z, so what is on the land rides it.

```ts
const lift = new WorldLift({ minX: -500, minZ: -500, cell: 4, cols: 251, rows: 251, heights });
lift.install(scene, renderer);                       // before anything in the scene is compiled
lift.asGround(groundMaterial);
const ground = new THREE.Mesh(liftedGroundGeometry(), groundMaterial);
ground.frustumCulled = false;
scene.add(ground);

const flat = cullOn(lift);                           // culling follows the land while this scene draws
lift.release(camera);                                // each frame, before the game moves its camera
lift.focus(player.x, player.z);                      // each frame: the land here is drawn at 0
lift.carry(camera);                                  // the camera climbs with it, and stays out of the hillside
renderer.render(scene, camera);
flat();
```

`height(x, z)` and `slope(x, z, dx, dz)` read the land for physics, and `at(x, z)` says where a thing there is drawn,
for labels on screen. Pass `ground` as well where a bridge leaves the land below it. A material opts out with
`userData.unlifted`. Only corners are raised, so pass long flat geometry such as a street through
`lift.drape(geometry)`: it cuts the triangles until they lie on the land. A box on a slope leans with it, unless its
material says where it stands: `userData.standsAt`, a node with the x and z of its foot. Trees do this already. Limit:
one road can't cross over another. Curbside's Northpass is the reference (`island/terrain.ts`).
