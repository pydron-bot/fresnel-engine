# Buildings from rules

A few numbers make a house: kind, width, depth, floors, and a seed. The same numbers always give the same house. There are cottages, beach houses, shops, walk-ups, apartments, factories, garages, and towers of stone and glass.

It is in `fresnel-engine/experimental`. [Try it](../../examples/features/buildings/index.html): a harbor town, and every kind of house by itself with its numbers.

## Build a street

```ts with=scene
import { inSteps } from 'fresnel-engine';
import {
  buildStreetHouse, districtSteps,
} from 'fresnel-engine/experimental';

const books = buildStreetHouse({ kind: 'shop', sign: 'BOOKS' });
const flats = buildStreetHouse({ kind: 'apartments', floors: 8, seed: 41 });
const lots = [
  { building: books, x: 0, z: 0 },
  { building: flats, x: 22, z: 0, turn: Math.PI / 2 }, // radians
];
const street = await inSteps(districtSteps(lots, 13)); // painted for 13:00
scene.add(street.mesh);

export function frame(): void {
  street.update(camera); // before you draw: picks how fine each house is
  pipeline.render(dt);
}
```

`districtSteps` paints all walls onto one sheet, in small steps, so that your loading screen keeps moving. The whole street is one mesh. When you leave, call `street.dispose()`.

The hour is painted in. From 18:00 to 7:00 the walls are dim and windows are lit. To change from day to evening, make the street again with `districtSteps(lots, 20)`.

One street takes up to 60 lots.

## Choose the numbers

For individual buildings, see [Resize a building in metres](building-dimensions.md) for the width and depth ranges, touch controls, examples and pictures of every style. Streets and villages keep their original settings by default.

| `kind` | What you get | Floors |
| --- | --- | ---: |
| `keys` | A wooden house with a porch, as in Key West | 2–3 |
| `shop` | A shop with a sign and an awning | 2–3 |
| `brick` | A brick walk-up with a fire escape | 3–6 |
| `apartments` | A block with balconies | 5–12 |
| `factory` | A hall with docks, tanks and chimneys | not used |
| `garage` | A parking garage with a ramp you can drive on | 2–6 |
| `stone` | A stepped stone tower | 12–40 |
| `tower` | A glass tower | 20–60 |

`footprint` is `straight`, `L` or `corner` for a beach house or a shop. `buildingDesign({ kind: 'shop' })` gives you all numbers of a kind, filled in. A number outside its range is an error that names the number.

To get many houses that belong together, keep some numbers and roll the rest:

```ts with=scene
import {
  buildingDesign, buildStreetHouse, rollDesign,
} from 'fresnel-engine/experimental';

const base = buildingDesign({ kind: 'keys', width: 9 });
const keep = new Set(['width', 'floors'] as const);
const row = [1, 2, 3, 4].map((dice) =>
  buildStreetHouse(rollDesign(base, keep, dice)));
```

## Let people walk and drive there

A house stands with the middle of its ground floor at 0, 0, 0. Y is up, the door looks toward +Z, and lengths are in meters.

`building.walls` and `building.floors` are plain boxes with `min` and `max` in those directions. Move and turn them as you moved the lot, and hand them to your [walls](../guides/walls-rays-triggers.md) or your [rigid bodies](physics-world.md). Nothing does that for you.

For the garage, `parkingHeight(recipe, floor, x, z)` gives the height of a deck or the ramp at a place, and `undefined` over empty space.

The upper floors are pictures: you cannot go up the stairs or into the rooms.

## A timber cottage

The cottage has its own rules, and you can walk into its ground floor.

```ts with=scene
import { inSteps } from 'fresnel-engine';
import {
  houseSteps, timberCottage, villageSteps,
} from 'fresnel-engine/experimental';

const rules = { seed: 7, width: 8.4, bays: 3 };
const house = await inSteps(houseSteps(timberCottage, rules));
const { floor, walls } = house.plan; // boxes, as above
const sites = [{ house, x: 0, y: 0, z: 0 }];
const village = await inSteps(villageSteps(sites));
scene.add(village.group);
await village.warm(renderer, scene, camera); // compiles it

export function frame(): void {
  village.update(camera); // before you draw
}
```

| Setting | Values |
| --- | --- |
| `seed` | A whole number from 0 to 4,294,967,295 |
| `width`, `depth` | 6–12 m and 4.8–9 m |
| `floors`, and the height of each | 1 or 2, each 2.6–3.5 m |
| Roof rise and overhang | 1.5–4.2 m and 0.24–0.65 m |
| `bays` along the front | 3, 4 or 5 |
| `pattern` of the timber | `plain`, `braces` or `cross` |
| Chimney, and `wear` | Yes or no, and 0 to 1 |

One village takes up to 40 cottages.

## Without code, in Studio

1. In a Studio project, choose **New → Building designer**.
2. Swipe the row of kinds and choose one. Drag the arrows on the building for width, depth, floors and roof.
3. **Lock** what you like. **Vary design** rolls the rest, and **Roll seed** changes only the seed.
4. Give it a name and choose **Save building**. It stands in Assets, and **Place in scene** puts it into your world.
5. **Edit building** changes every copy of it. **Place with seed** makes another house from the same rules.

What you save is one model by daylight, without the four distances and the lit windows.

## What it costs

Every building has four meshes, from close to far away. The last is a flat picture of two triangles.

| Triangles of one | Close | Far |
| --- | ---: | ---: |
| Cottage | 4,152 | 96 |
| Key West | 4,294 | 86 |
| Shop | 468 | 88 |
| Brick walk-up | 3,352 | 144 |
| Apartments | 4,056 | 116 |
| Factory, three buildings | 2,188 | 124 |
| Garage | 3,448 | 134 |
| Stone tower | 6,982 | 266 |
| Glass tower | 4,024 | 232 |

Those are the numbers of each kind as it comes. A street of any size is one draw, and a village of 40 cottages is four. The sheet of paint takes 64 MB for a street of more than four lots, and 16 MB for a village.

Speed on a real phone or graphics card has not been measured.

## Limits

- Signs are painted with the fonts of the player's machine, so their letters can differ.
- Glass towers mirror a made-up skyline, not what really stands or drives there.
- Behind each window is a room that is drawn, not built. Near windows show it with depth.
- A house does not fit itself to a slope. Choose even ground, or put a base under it.
- Close up, a house changes into its next mesh through a fine pattern. You can see it for a moment on thin rails.

The [working notes](buildings-notes.md) say how it was made and checked, with pictures.
