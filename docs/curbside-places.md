# Curbside's places

[Documentation](README.md) · [Map fidelity](MAP_FIDELITY.md) · [Vehicle and map editing](roadmap/curbside-studio.md)

Each of Curbside's maps is a **place**: one definition, one map file and, when it has something no other place has, one kit.

| Part | Where | Holds |
|---|---|---|
| Definition | `examples/curbside-city/places/<id>.ts` | Everything that makes the place itself: names, title entry, light and grade, sky, ground, walls, traffic, people, sounds, After Hours contracts, arches and planting, spawns, foliage |
| Map file | `examples/public/assets/curbside/maps/<id>.json` | The geometry, which the Studio edits: roads, surfaces, lots, props, jobs |
| Kit (optional) | Named by the definition's `kit()` | Models and effects only this place has, such as Port Sterling's harbour |

The rest of the game asks the registry (`places/index.ts`) and never compares a map's name. `tests/curbsidePlaces.test.ts` fails when it does.

```ts
import { placeFor, PLACES, eachPlace } from './places';

placeFor(mapId).air.sound;            // a map from the Studio goes by the City's ways
PLACES.sterling.look.keys;            // one place
eachPlace((p) => p.names.short);      // one field of every place, keyed by id
```

## Add a place

1. Make the map in the Studio and save it as `examples/public/assets/curbside/maps/<id>.json`.
2. Add the id to `PLACE_IDS` in `places/ids.ts`. The compiler now lists what is missing.
3. Write `places/<id>.ts` with a `CurbsidePlace`, starting from the nearest existing one. `places/types.ts` says what each field does. Fields marked optional can wait.
4. Import it in `places/index.ts` and add it to `PLACES`.
5. Run `node examples/replay/extract-regions.mjs` so the replay page can draw its board.
6. Run `npx vitest run tests/curbsidePlaces.test.ts`: it checks the spawns, contracts and roads out against the map.
7. Play it on both renderers, at noon and at night: `?play=1&map=<id>&hour=12` and `&backend=webgl`.

The Studio, the title screen, the After Hours poster, the replay page and the save slots pick the new id up by themselves.

## Kits

`kit` is a function that imports the place's own module, so the other maps never download it. It returns a builder, which gets the scene group, the map, the quality tier and the collision world, and hands back what to update and dispose:

```ts
kit: () => import('../sterling').then((m) => ({ parent, map, collision, authored }) =>
  authored ? m.buildHarbor(parent, map.lots, collision) : null),
```

`authored` is false on a map someone edited. Leave out anything tied to the published streets then. A kit must free everything it made in `dispose()`: maps change without a page load.
