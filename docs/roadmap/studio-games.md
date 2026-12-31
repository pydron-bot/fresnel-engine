# Studio game integration

- [Build a town for Curbside](curbside-maker.md) and [add scenery and jobs](curbside-maker-2.md).
- [Draw an arena for TETHER](tether-arenas.md), run a match, and check that everyone in a private room has the same file.

- [Publish your map with the game](studio-playable-maps.md) for a player who has never opened Studio.

## Changes from review

The integration starts at the reviewed maker revision 16d1ba6a and combines rc.90, custom models and arenas. A test drive keeps the draft ID in the URL, starts with fresh progress and returns to the selected checkpoint even after a reload. The two-tab safeguards and the warnings about newly introduced problems stay in place. The selected race moves to the front only in the play copy. Search matches models and props.

The game uses the actual road graph for its street population. Quay has 262 meters of street after adding its junction. In this run it had 18 walkers, 18 parked cars and six moving cars. The old Studio timer that trimmed those populations a second time is gone. Roads can return to the same street or connect at its edge. Calls respect the phone the author chose.

## Worlds memory checks

Two different timing issues made repeated walks give different counts.

- The Node test tracks every geometry and material drawn until disposal. Its first lap sometimes finished with 51 geometries and 43 materials. The nine tiles held nine terrain meshes, three unique windmills with 13 geometries each, a shared cube and two pine parts. A slow load later drew the shared placeholder for the first time. That accounts for the extra one geometry and one material, with the same 153 render objects and no extra models. Cached loads now yield a task before GLB parsing. This also gives a tile that just left the view time to cancel the parse.
- To reproduce the browser failure, move the edit window west, return to the center and press Play as the models finish loading, before the new view draws. At the west end the renderer had 67 geometries. Four of the five resident windmills had already uploaded all 13 meshes. Column 4 was held only by the invisible edit view and had zero uploaded meshes. After a trip east, its 13 meshes stayed uploaded on return, giving 80. Repeating that probe after the fix gave 54 before and 54 after, with just the three western models. The hidden editor releases its object instances and palette reference once the player is ready. Stop restores edit objects before releasing the Play view so that shared models survive the handoff.

Run `npm test -- tests/worldLaps.test.ts tests/studioWorldModels.test.ts` and `npm run test:studio-models`. The first checks compare repeated loads, collision bodies, animation mixers, renderer objects and disposal. The browser check counts renderer resources and heap after collection. Absolute counts depend on backend and visibility. Each run must return to its own baseline.

## Checks on the combined site

| Touch walkthrough | Peak draws | Peak triangles | New pipelines during play |
| --- | ---: | ---: | ---: |
| Quay | 69 | 67,247 | 0 |
| Quay with two windmills and a five-step job | 95 | 69,904 | 0 |

The first test drives in landscape, switches to portrait for two-tab editing, then returns to landscape to play the hosted download. The second includes the [timed delivery](studio-games/12-destination.png), [second race](studio-games/15-race-won.png) and [deadline on a second server](studio-games/18-second-server.png). Both use the phone tier on software WebGPU.

After building the site, run `node scripts/curbside-maker.mjs`, `node scripts/curbside-maker.mjs --models` and `node scripts/tether-arena-touch.mjs --hub`. The third walkthrough draws [Slipway](studio-games/06-match.png), imports it, plays a match and checks recovery from a malformed spawn. The standalone TETHER build also passes it without the `--hub` option.
