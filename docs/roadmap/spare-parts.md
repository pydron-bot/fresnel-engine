# Engine review · what is used where

Measured on 9.0.0-rc.122, checkout `08a0e9757`. All files in this review are in docs. Nothing changes the engine, the games, Studio or the published pages.

## Evidence for the owner

| Question | Measured result | What the measurement leaves open |
| --- | --- | --- |
| [Which exports have no outside mention?](spare-parts/exports.md) | Of 4,298 name and entry-point pairs, 1,207 have no spelling in the tracked consumer text. They represent 1,176 distinct names. Of those pairs 945 are types and 262 are values. | Other projects, dynamic access and use through another object are possible. No package size can be inferred from these counts. |
| [Where is work repeated?](spare-parts/repeats.md) | 98 identical multi-statement bodies across files, with each location and byte count. | Identical text can run against different state or be bundled for separate clients. |
| [What occupies the checkout?](spare-parts/largest.md) | Two rankings of 20 files each, one across all files and one for JS and TS. The largest overall is a 5,625,906-byte garden scan. The largest program is Curbside's 610,534-byte game.ts. | A source image for Blender, a review screenshot and a runtime texture have different audiences. These are checkout sizes. |

### Reading the export list

24 of the 1,207 rows also have no detected reader elsewhere in the declaring file or in another non-index source file. Ten of those are values. The other rows include API types used to define parameters, classes and return values. For instance, a search outside the library finds no `NavAgent` identifier, yet [NavAgents constructs one](../../src/ai/navigation/agents.ts#L202). The API snapshot and codemod inventories enumerate names mechanically and are excluded. The compatibility test still covers the API snapshot.

### Two examples of shared work

- Night Drive and experimental vehicle tools both triangulate a trimmed surface in [headstart](../../examples/night-drive/vehicles/headstart/cdt2d.ts#L66) and [closeSpline](../../src/experimental/vehicles/closeSpline/cdt2d.ts#L66). The constrained Delaunay bodies match at 11,708 bytes each. The same two areas have matching sedan wheel geometry at 5,549 bytes each.
- [Traffic](../../src/ai/traffic.ts#L620) and [vehicle physics](../../src/physics/vehicle.ts#L19) prepare fallback geometry with the same 392-byte body. Both flatten indexed faces, supply missing normals and UVs, discard other attributes and dispose of the input. Callers depend on that disposal.

## Reproduce the source lists

Use a clean checkout of this revision with Node 24 and locked dependencies. Run from the root.

```sh
npm ci
node docs/roadmap/spare-parts/scan.mjs
```

[The scanner](spare-parts/scan.mjs) uses TypeScript's package entry symbols and block boundaries. The two top-20 lists join measured sizes to [reviewed descriptions](spare-parts/reasons.json). A new top file without an explanation stops the scan. The report excludes itself.
