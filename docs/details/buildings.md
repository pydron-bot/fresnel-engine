# Buildings from rules · integration notes

[Current guide](../roadmap/buildings.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 4.2 Cities

> **7.0 Split Note:** Urban city builders (`CityBuilder`, `MapCityBuilder`, `PropInstancer`, `urbanTextures`, `worldLight`, `lampField`, `poles`, `knockables`, `breaches`) moved to the **`fresnel-engine/urban`** kit in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

**`CityBuilder(scene, graph, { cols, rows, spacing, collisionWorld })`** builds a procedural grid city with 5
districts, signals, lamps and neon. **`MapCityBuilder(scene, mapJson, collision, { districtStyles, lotWallPalette })`**
builds a city 1:1 from a JSON map (`CityMapFile`: road nodes/edges, areas, surfaces, lots, props). It creates its own
`RoadGraph` and `AreaMap`, and a `PropInstancer` that batches props by type. Both use node materials with wet asphalt
and ground AO, and both are updated with `update(simTime, wetness, night)`.

The procedural PBR texture generators (`createAsphaltPbrMaps`, `createFacadePbrMaps`, … ,
`createAlienRegolithPbr`) build textures on a canvas at load time; they need no asset files.

`examples/curbside-city/` is the reference. It covers seven maps (`?map=`), district styles in `mapStyle.ts`, and
traffic and crowd profiles.

### 13.3 Neon Reflections on Wet Roads (`fresnel-engine/urban`)

`NeonReflectRenderer` (`src/webgpu/grade/neonReflect.ts`) projects packed emissive rooftop/sign sources
(`packNeonSources`) onto wet road planes in **1 additive instanced draw** at night (`0` draws by day), masked to
roads by `onGridRoad` (or a custom `isOnRoad` predicate). Compiled snippet: [`tests/docs/renderingAndLook.ts`](../../tests/docs/renderingAndLook.ts).

```ts
const neonReflect = new NeonReflectRenderer(128);
const packed = packNeonSources(sources);
scene.add(neonReflect.mesh);
neonReflect.update(packed, camera.position, 1.0, 0.85);
```

Lay the streaks over whatever writes depth on your road (`y`, 0.05 m unless told otherwise). For a camera low over the
road beside big signs, `near: { within: 20, keep: 0.35 }` softens the light and its grain close by.

### 13.14 `MapCityBuilder` Skip Options and `PropInstancer` `modelPaints` (`kit:urban`)

When a game renders its own specialized geometry (such as Curbside's 1:1 island builders) while keeping `MapCityBuilder`'s
collision registration, road graph, and breach metadata, pass the granular skip flags in `MapCityBuilderOptions`
(`src/world/cityMap.ts`):
- `skipPaving`, `skipLotBuildings`, `skipGround`, `skipWaterfront`, `skipCityZones`, `skipFlatMountains`,
  `styledLotDressing: false`, and `propModelPaints: true`.
- `PropInstancer` (`src/world/propInstancer.ts`) accepts `{ modelPaints: true }` so GLB props render in their authored
  matte vertex/material paints at each prop's exact `scale` (instead of overriding them with unit-scale procedural PBR
  detail maps). Compiled snippet: [`tests/docs/release6100.ts`](../../tests/docs/release6100.ts).
