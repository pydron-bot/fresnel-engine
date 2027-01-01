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

## [Which HTML files have no path from the front page?](spare-parts/pages.md)

Of 261 built pages, 216 were reachable through static anchors. Including rendered links on seven pages brought the total to 245. For instance, the link to SFX Lab appeared when the Explosions panel loaded. There were **16 pages without a path in that graph**. They serve different purposes.

| Pages | Reason to keep the audience in mind | Evidence |
| --- | --- | --- |
| studio/project.html, studio/shell.html | Studio routes users through project choices and stored IDs. | [Project list](../../examples/studio/project/homeList.ts) builds the destinations. |
| players/curbside.html, players/tether.html | Published games depend on a player chosen by family. | [Publisher](../../examples/studio/game/publish.ts) generates those paths. |
| clustered-lighting, look-grade, phase6-more, phase6-showcase, vfx-showcase | People with old bookmarks are forwarded to the current demos. | Each index calls location.replace and keeps the query. |
| room-study/index.html, town-study/street.html | Studio regression checks open the studies directly. | [Rooms](../../scripts/studio-rooms-smoke.mjs) and [street](../../scripts/studio-street-smoke.mjs) checks. |
| features/dense-scenery | The feature is deliberately unlisted. | [Catalog](../../examples/features/catalog.ts#L561). |
| curbside-front-door, curbside-ui, map-leftovers, hdr-check.html | Curbside design previews and an HDR display check. | Page titles and markup identify their purpose. Their current readership is unknown. |

The generated table gives HTML bytes and possible text references for each. This measures navigation, with no visitor analytics. Use the Pages builds from the same checkout and a local Playwright Chromium installation.

```sh
npm run build:site
npm run build
npm run build:storm-rescue
npm run build:starter
node docs/roadmap/spare-parts/pages.mjs
```

The last build checks the downloadable starter with zip and unzip. Its contents stay inside the archive, outside the [link scan](spare-parts/pages.mjs).

## [Which loaded JavaScript did each game execute?](spare-parts/games.md)

The four games on the front page, Night Round, four more playable examples and the two standalone bundles have separate sessions. For each launch the table lists the chunks, their sizes and the largest contiguous range without observed execution. The launch query and game name identify the audience.

Every local script with a page coverage record ran at least in part. Five responses had no page record across the eleven sessions. Both Curbside builds fetched the Basis transcoder, and Night Drive loaded three worker scripts. Their execution is unknown here. They are left out of the gap counts.

For Curbside in Glass Heights, V8 recorded 6,165,857 source bytes with 3,234,755 outside executed ranges. In the main Curbside chunk, the largest such range occupied 21,566 bytes at UTF-16 offset 726,921. For TETHER in spectator mode the session total was 3,594,999 bytes with 1,967,050 outside executed ranges. Changing levels or joining a match could exercise different code. No amount in these tables represents a proven saving.

Run the [coverage collector](spare-parts/games.mjs) on the same build. Use an empty scratch folder for every fresh measurement. A stopped run can resume in the same folder with the same bundles. The screenshots are for checking that each game opened. Timings and coverage vary with shader compilation, simulation state and the machine.

```sh
node docs/roadmap/spare-parts/games.mjs "$(mktemp -d)"
```
