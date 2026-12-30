# Flocks · integration notes

[Current guide](../roadmap/flocks.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 4.3 Wildlife

> **7.0 Split Note:** Urban/coastal fauna (`DogPackSystem`, `SeagullFlockSystem`, `OffshorePredatorSystem`, `WildlifeHerdSystem`) moved to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

`DogPackSystem`, `SeagullFlockSystem`, `OffshorePredatorSystem` and `WildlifeHerdSystem` are instanced ambient
fauna. The species data comes from your game: `WildlifeHerdSystem(scene, graph, enabled, { species })` takes
`WildlifeSpeciesDef[]`. Curbside's species table is in `examples/curbside-city/wildlifeProfile.ts`. Set the predator's
`lead` to swim it somewhere yourself, and give the gulls' `update` a `startled(x, z)` to have a bang send them up.
