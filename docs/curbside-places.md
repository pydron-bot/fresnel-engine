# Curbside's places

[Documentation](README.md) · [Map fidelity](MAP_FIDELITY.md) · [Vehicle and map editing](roadmap/curbside-studio.md)

Each of Curbside's maps is a **place**: one definition, one map file and, when it has something no other place has, one kit.

| Part | Where | Holds |
|---|---|---|
| Definition | `examples/curbside-city/places/<id>.ts` | Everything that makes the place itself: names, title entry, light and grade, sky, ground, walls, traffic, people, sounds, theme in the score, After Hours contracts, arches and planting, spawns, foliage |
| Map file | `examples/public/assets/curbside/maps/<id>.json` | The geometry: roads, surfaces, lots, props, jobs. [Studio](games/make-a-town.md) edits it |
| Kit (optional) | Named by the definition's `kit()` | Models and effects only this place has, such as Port Sterling's harbour |

The rest of the game asks the registry (`places/index.ts`) and never compares a map's name. `tests/curbsidePlaces.test.ts` fails when it does.

```ts in=examples/curbside-city with=curbside
import { placeFor, PLACES, eachPlace } from './places';

placeFor(mapId).air.sound;            // a map from the Studio goes by the City's ways
PLACES.sterling.look.keys;            // one place
eachPlace((p) => p.names.short);      // one field of every place, keyed by id
```

## Add a place

1. Draw the town [in Studio](games/make-a-town.md) and choose **Export**, or copy the file of the nearest town. Save it as `examples/public/assets/curbside/maps/<id>.json` and write the same `id` into it.
2. Add the id to `PLACE_IDS` in `places/ids.ts`. The compiler now lists what is missing.
3. Write `places/<id>.ts` with a `CurbsidePlace`, starting from the nearest existing one. `places/types.ts` says what each field does. Fields marked optional can wait.
4. Import it in `places/index.ts` and add it to `PLACES`.
5. Join it to the others by road: add its links to `travel/links.ts` ([how](roadmap/curbside-travel.md#add-a-link)). Without one it can only be reached from the menu.
6. Run `node examples/replay/extract-regions.mjs` so the replay page can draw its board.
7. Put it on the world map: a line in `ATLAS_PLACES` and its roads in `ATLAS_ROADS` ([`ui/atlas.ts`](CURBSIDE_INTERFACE.md#places)).
8. Run `npx vitest run tests/curbsidePlaces.test.ts tests/frontDoor1to1.test.ts`: they check the map for a place left out, and the spawns, contracts and roads out against the map.
9. Play it on both renderers, at noon and at night: `?play=1&map=<id>&hour=12` and `&backend=webgl`.

The Studio, the After Hours poster, the replay page and the save slots pick the new id up by themselves.

## What happens there

`life.events` holds events only this place has. The town's own (`events/catalogue.ts`) come by themselves, each where it suits: `life.wild` brings bears and rockslides, `life.docks` the crane, `life.beachwear` the sea. [How to write one](curbside-events.md#add-one-to-a-place).

## What grows there

`foliage` in the definition says what grows on the map, and `foliage/` plants it: `plan.ts` works out where, `index.ts` draws it with the engine's [`FoliageField`](GUIDE.md) in the game's light, weather and wind.

| Field | Plants |
|---|---|
| `standIns` | What stands for each plant kind in the map file and the country's woods. The colliders stay the map's. Kinds not named keep their models. |
| `tubs` | What grows in the map's planters, `raise` metres up, where the kit draws the tubs |
| `woods` | Trees over a ground (`on`), inside outlines (`inside`) or on some of the map's surfaces by their ids (`surfaces`), so far apart, with gaps or clearings, clear of roads, walls and paths. On hills `slope` and `below` keep them off cliffs and peaks. `under` adds ferns, boulders, logs and stumps between them. |
| `rows` | Trees along the kerbs of some road kinds, or down a median |
| `beds` | Flowers in an outline, with a clipped hedge round it |
| `gardens` | Shrubs and flowers along the walls of some lots, clear of the door |
| `cover` | Grass, ferns and flowers, grown as they come near and never stored |
| `wild` | Its woods go by the map's own grounds, so they are kept when someone edits the map |
| `season`, `tone` | Leaf colour (autumn turns the broadleaves and larches, winter bares them) and how it sits in the place's palette |

```ts nocheck: one field of a place
foliage: {
  season: 'autumn',
  standIns: { fir: { mix: [['fir', 5], ['spruce', 1]], tall: [9, 12] } },
  woods: [{
    where: { on: ['woods', 'forest'] }, every: 7, gaps: 0.35, clumps: 0.8,
    mix: [['aspen', 3], ['maple', 2], ['larch', 2], ['fir', 3]],
    under: { every: 5, gaps: 0.5, mix: [['fern', 5], ['boulderRound', 1], ['fallenLog', 1]] },
  }],
  cover: [{ where: { on: ['meadow'] }, density: 0.4, patches: 0.5, mix: [['grass', 8], ['tallGrass', 3], ['flowers', 1]] }],
},
```

Before and after, at noon, from the same spots. Each row is one map, first at the `phone` tier and then at `high`.

| | Before | After |
|---|---|---|
| Northridge, phone | ![Northridge before, phone](curbside-foliage/northridge-phone-before.jpg) | ![Northridge after, phone](curbside-foliage/northridge-phone-after.jpg) |
| Northridge, high | ![Northridge before, high](curbside-foliage/northridge-high-before.jpg) | ![Northridge after, high](curbside-foliage/northridge-high-after.jpg) |
| Low Key, phone | ![Low Key before, phone](curbside-foliage/lowkey-phone-before.jpg) | ![Low Key after, phone](curbside-foliage/lowkey-phone-after.jpg) |
| Low Key, high | ![Low Key before, high](curbside-foliage/lowkey-high-before.jpg) | ![Low Key after, high](curbside-foliage/lowkey-high-after.jpg) |
| The City, phone | ![The City before, phone](curbside-foliage/city-phone-before.jpg) | ![The City after, phone](curbside-foliage/city-phone-after.jpg) |
| The City, high | ![The City before, high](curbside-foliage/city-high-before.jpg) | ![The City after, high](curbside-foliage/city-high-after.jpg) |
| Port Sterling, phone | ![Port Sterling before, phone](curbside-foliage/sterling-phone-before.jpg) | ![Port Sterling after, phone](curbside-foliage/sterling-phone-after.jpg) |

The whole frame at each spot on the `phone` tier (WebGPU, noon; the limits are 165 draws and 310,000 triangles):

| Spot | Before: draws, triangles | After: draws, triangles |
|---|---|---|
| City, park corner | 76, 132k | 64, 110k |
| City, terraces | 102, 195k | 72, 135k |
| Low Key, palms | 84, 166k | 74, 104k |
| Low Key, gardens | 57, 109k | 58, 81k |
| Northridge, trail | 78, 187k | 83, 163k |
| Northridge, pines | 67, 169k | 61, 145k |
| Port Sterling, verge | 79, 128k | 82, 125k |
| Test Lake, loop | 89, 97k | 87, 88k |

Northridge at night, and under snow:

![Northridge at 23:00, phone](curbside-foliage/northridge-night.jpg) ![Northridge under snow, phone](curbside-foliage/northridge-snow.jpg)

These come from a software renderer, so they show how it looks and not how fast it is.

The kinds are in `src/webgpu/foliage/foliageKinds.ts`. New trunks, boulders, logs and hedges get colliders, and keep clear of the map's bays, parked cars, telephones and job spots. `tests/curbsideFoliage.test.ts` fails if one lands there, in a road, a wall or the sea. On a map someone edited only `standIns` and `cover` grow, and `woods` when the place is `wild`: the rest is laid out for the published streets. A draw holds one kind at one distance, so keep a place to about eight kinds of tree and as many low plants: a phone has 165 draws for the whole game.

## Paths and rangers

A surface whose id starts with `trail-` is a footpath. List one side's points out and the other's back, as a ribbon. Trees keep off it, and by day hikers walk it from end to end (`trailLines` in `foliage/plan.ts`). `life.posts` says where rangers stand.

## Hills

A map with a `terrain` block has relief: Northpass runs from 6 m below its datum to 461 m above.

```json
"terrain": {
  "cell": 16, "minX": -1392, "minZ": -1392, "cols": 175, "rows": 175,
  "heights": [1840, 1852],
  "spans": [{ "id": "arch-bridge", "from": [262, -418.6], "to": [398, -401], "width": 21 }],
  "yards": [{ "x": -326, "z": 293, "rot": 0, "w": 52, "d": 32 }]
}
```

`heights` is the rough land in decimetres, row by row. At load `island/terrain.ts` cuts the roads into it at a grade every car climbs, levels them at junctions, and flattens the ground under lots, pads and `yards`. A `span` is a stretch of road that leaves the ground: a bridge over it, or a tunnel under it when `y` gives the road's own heights.

The simulation stays flat. Cars, people, traffic and collisions work in plan, as on every other map, and [`WorldLift`](GUIDE.md#hills-under-a-flat-game) raises what is drawn. Hills do two things to play: a slope pulls on a car's speed, and ground too steep to drive has walls along it.

* Give a material that lies on the ground `userData.onGround = true`: it follows the bare land instead of the road's deck.
* Give a material `userData.unlifted = true` when its shader puts vertices somewhere of its own (a billboard, the sky). Add `lift.liftNode(centre)` where it should still follow the land.
* Give a material `userData.standsAt`, a node with the x and z of a thing's foot, when it holds things that must stay upright on a slope: `park.ts` does so for its cabins and signs.
* Marks drawn on screen over the world go by `lift.at(x, z)`.

### Hills that meet the sea

What tires and feet press into away from the streets is `ground.tracks`: `kind` is `sand`, `gravel` or `grass` (grass when left out), and `damp` says how wet it is in dry weather. Under snow it is the snow by itself.

The colours and the waves of a place's sea are `ground.sea` in its file under `places/`. Only `chop`, `deep` and `shallow` are needed; `waveScale`, `calmBase` and `shelter` make a lake out of it, as in Test Lake.

With `"sea": true` the land also slopes down into the water, as in Palmera: a beach you walk down, a quay wall, canals. `heights` are then above the sea, which lies at 0. A road over a canal takes a `span` with a `rise`, m: the deck humps up that far in the middle and comes down level at both ends. Boats are drawn on the bare ground (`userData.onGround`) with their waterline at 0, because there the bare ground is the water.

The bridges between towns are planned from the map's own roads by `causewayPlan.ts`: a road of kind `causeway` gets a deck, rails, lamps and towers without another line of data. A place whose own kit draws them, like Palmera's Skyway, sets `ground.ownCauseways`.

The Studio edits the roads, lots and props of such a map from above and keeps its `terrain` as it is. A new road is cut into the hills when the map loads.

## Sounds

`air.sound` picks the bed: a city, an island or the country. `air.haunts` adds what is always going on somewhere, each with its hours: a fair's `organ`, a `band`, tables full of people (`murmur`), a bar (`bar_music`). `reach` is how wide it is, so that you stand among the tables and not off to one side of them. `air.pack` names a sound pack only that place downloads. Palmera's organ waltz and beach band are written note by note in `scripts/audio/curbside-tunes.mjs`; `node scripts/audio/curbside-sounds.mjs pack resort` makes the pack again.

## The night sky

`look.sky.show: 'aurora'` hangs an aurora over the north (-Z) and east of a place. It comes with its own movement, dims at dusk and under storm cloud, and gives the light on the ground a little green. It needs no draw of its own: `island/aurora.ts` works its folds out once at load, into a texture of 0.9 MB, and the sky dome reads it at night only. Every place has the same stars (`island/stars.ts`).

![Northridge at 23:00, looking north-east, phone](curbside-foliage/northridge-aurora.jpg)

## Kits

`kit` is a function that imports the place's own module, so the other maps never download it. It returns a builder, which gets the scene group, the map, the quality tier and the collision world, and hands back what to update and dispose:

```ts nocheck: one field of a place
kit: () => import('../sterling').then((m) => ({ parent, map, collision, authored }) =>
  authored ? m.buildHarbor(parent, map.lots, collision) : null),
```

`authored` is false on a map someone edited. Leave out anything tied to the published streets then. A kit must free everything it made in `dispose()`: maps change without a page load.

A kit also gets the road `graph` and the coast's `field`. With `buildings: { kit: true }` it draws every building on the map itself and the game's own street fronts stay out: Palmera's hotels are made that way, in `resort/deco.ts`, from the lots' sizes, seeds and signs, so moving a lot in the Studio moves its hotel. `neon` hands back the signs that wet streets should mirror, where the ground is wet enough to do it, and how `bright` they are. `paved(x, z)` says where the kit laid paving, so that woods and grass keep off it.
