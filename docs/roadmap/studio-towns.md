# Harbour town

Run `npm run studio`, open Worlds and choose **Harbour town**. The direct path is `/world.html?world=town`. It opens in Play with 11 cars, 16 walkers and 24 buildings on a fresh site. **Street**, **Car** and **Above** cycle the view. **Orbit** lets you look around. For the steerable road trial, select a route and choose **Drive**. **Dusk** fades the lights up as traffic continues. See [Drawing a town by touch](studio-towns-2.md) for the current workflow, Dockside and new pictures.

![Looking down the street from a car at dusk](studio-proof/town-desktop-dusk-car.jpg)

For editable hills, ramps, rivers and paint, see [Shape the ground](studio-land.md).

## Build on a road

1. Tap **Edit**. Select Quay by name or draw a new [road](studio-roads.md) across dry ground. Each **Finish** adds the entire route in one undo step. The bridge spans the channel because Quay stays at 0 m and its **Bridge / tunnel** threshold is 1.5 m.
2. Open **Town** and expand **Along**. Left and right are relative to the order you drew the road. Pick the building kinds to repeat. Clear all kinds for an avenue with no houses. Set the setback and the spacing of signs, trees and lamps in metres. Zero disables that row. Tap **Apply**. Inspect the lots with **Orbit**.
3. Drag a road point. Its lots follow and are checked again for water, slope, neighbours and crossings. **Town → Individual houses** lets you change one lot's kind, palette or coordinates and **Pin changes**. Undo reverts the entire edit, even across several of the nine 40 m tiles. A road move through a pin is refused. **Release** allows the next fill to replace it.
4. Under **Woodland**, pick **+ New wood**, set the centre in metres east and south of the origin, radius and spacing. Choose **Set area**. Trees leave room for streets and buildings. **Remove area** clears the selected wood.
5. Move **Cars** or **People** and apply. Zero clears that population. Available road length, crossings and sidewalks limit the actual counts. **Style → Restore sample** brings back the starting layout. Undo also works after a restore.

Harbour town and Trail Valley have separate local saves. Open the sketch on the same base terrain. Existing Trail Valley road arrays still open. Use **Town → Town files → Save sketch** to back up the current applied design. **Open sketch** replaces the design in one undo step. These trials use browser storage separate from regular Worlds projects.

## Use the town in a game

**Build for game** writes a UTF-8 JSON file containing the graded tiles, road alignments, crossings, populated lots, props and settings. Save the editable sketch separately. To build the same bytes outside Studio, run from the repository root

```sh
node scripts/build-town.mjs sketch.town.json town.play.json
```

A game can also build the same file directly from the sketch. Only the final interchange data rounds computed positions to micrometres. For example

```ts
import { RoadGraph } from 'fresnel-engine/urban';
import { readTown, townBytes, planTown, TownTraffic, townNavigation } from 'fresnel-engine/experimental';

const sketch = readTown(await (await fetch('./sketch.town.json')).text());
const bytes = townBytes(sketch);
const { layout } = planTown(sketch.source, sketch.document);
const { cars, people } = sketch.document.town;
const traffic = new TownTraffic(layout, cars, people, RoadGraph);
const navigation = townNavigation(layout);
traffic.advance(1 / 30);
for (const car of traffic.cars) console.log(traffic.pose(car, false));
```

The street and sidewalk graphs are available as `traffic.routes.streets` and `traffic.routes.paths`. An overpass keeps the routes separate. A game reading the built file can use its `layout` and `settings` with the same constructors. The file describes the town. The game still provides its own renderer and controls.

## Scope

Traffic runs on a fixed 30 Hz clock. Cars queue, follow lights and wait for an occupied crossing to clear. A car that would have to turn through oncoming traffic goes straight on. Drivers pick a lane through each junction and turn around at the ends. They do not plan trips to destinations. There is no player collision simulation in the automatic camera ride. Lamp glow uses sprites. A town has room for 32 roads with 2,000 m between them, 40 buildings, 16 woods and 500 props. Streets fill in the order you drew them, and Studio says so when one stays empty because all 40 buildings stand. A longer road is refused before it is laid out. A sketch saved with more roads still opens and can be made smaller. A pinned house keeps its place and stands on the ground as it is now, so it rises with a terrace shaped below it.

## Original trial views and measurements (Job 38)

| Screen and light | Overview | On foot | In traffic |
| --- | --- | --- | --- |
| phone · day | [above](studio-proof/town-phone-day-above.jpg) | [street](studio-proof/town-phone-day-street.jpg) | [car](studio-proof/town-phone-day-car.jpg) |
| phone · dusk | [above](studio-proof/town-phone-dusk-above.jpg) | [street](studio-proof/town-phone-dusk-street.jpg) | [car](studio-proof/town-phone-dusk-car.jpg) |
| desktop · day | [above](studio-proof/town-desktop-day-above.jpg) | [street](studio-proof/town-desktop-day-street.jpg) | [car](studio-proof/town-desktop-day-car.jpg) |
| desktop · dusk | [above](studio-proof/town-desktop-dusk-above.jpg) | [street](studio-proof/town-desktop-dusk-street.jpg) | [car](studio-proof/town-desktop-dusk-car.jpg) |

Production editor build in Chromium using software WebGPU at 844 × 390 and 1120 × 740. First ready view in 4.06 s and 2.74 s respectively in the pictured run. Phone maxima across the six views were 62 draws and 155,745 triangles. No new pipelines appeared during either ride after scene warm-up, including changes of camera. Changing the lighting reloads the scene and has its own warm-up. The game files from the browser and command line were byte-identical at 632,781 bytes. These are software measurements, not real phone timings.

```sh
npm run build:studio
node tools/editor/town-smoke.mjs --draw
ROADMAP_SHOTS=/tmp/harbour node tools/editor/town-smoke.mjs --webgpu
node tools/editor/roads-smoke.mjs
```

## What slowed down the original redraw

The shipped example is seeded in code. To check what someone can actually do in the editor I repeated the layout through the buttons and canvas with Playwright (`--draw`). I deleted the streets and wood, drew a level span by tapping on dry land either side of the inlet, set the threshold, drew both side streets, filled the frontages and planted the wood. This checks the same features, not exact point coordinates or house types. The touch run produced two crossings, a bridge and 28 buildings.

- Clearing the map takes a trip to Style for each road, then a separate trip to Woodland. A fresh copy with empty roads would help.
- Drawing on the water picks up the seabed. I had to plan the bridge endpoints from shore. A deck height lock and a preview before Finish would help.
- I had to reopen Town for each street and remember the direction of the first segment to choose the bank. Show a direction arrow and a frontage preview before Apply.
- Pinning and planting mean matching an ID or coordinates to the map. Let me tap a building or draw a wood directly.
- Collapsing a section used to lose a changed side or spacing. That was fixed during this pass and has a browser check.
