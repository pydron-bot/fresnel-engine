# Add a place · integration notes

[Current guide](../curbside-places.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 13.13 Island Builders (`examples/curbside-city/island/`)

Curbside's 1:1 map look is assembled from pure, fixture-pinned builders under `examples/curbside-city/island/`
(composed by `buildIslandLook` in `islandLook.ts`):
- **`islandPaving.ts`:** `buildPavingGeometry` + `buildDecks` + `pavingMaterial` (roads, curved junctions, sidewalks,
  car parks, driveways, raised bridges/overpasses, crosswalks and lane markings in a handful of batched draws).
- **`islandBuildings.ts`:** `planIslandBuildings` + `createIslandBuildings` (Key West pitched-roof cottages, porches,
  shutters, motels, boathouses, shops, and roof/facade signage).
- **`islandGround.ts`:** `bakeMapField` + `createIslandGround` (baked signed-distance coast/sand/rural field driving
  patchy grass, wet shoreline, animated swash/foam, turquoise shallows with caustics, and country lawns/verges).
- **`forest.ts`:** `forestIsland` + `scatterForest` + `dressMountainFoot` (Northridge conifer/hardwood forest canopy
  and mountain-foot undergrowth).
- **`relief.ts`:** `bakeRelief` (3D mountain and gorge relief meshes replacing flat ground polygons).
Compiled snippet: [`tests/docs/release6100.ts`](../../tests/docs/release6100.ts).
