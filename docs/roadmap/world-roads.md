# From one town to the next on a real road

A study and a small proof (Job 29, `feat/world-roads`): what of the night drive belongs in the engine, so that one can drive from one of Curbside's towns to the next without a loading screen, and without the fog.

Page: `examples/features/world-roads/`. Port Sterling and Test Lake, whose map files are the smallest (27 and 43 KB; The City's is 918 KB), with 5.7 km of road between them.

## In short

- **It works for the towns' buildings and streets.** One scene, one road, traffic of its own, and the next town built beside the game while one drives to it. No fog hides a change, because nothing changes.
- **It isn't Curbside yet.** On the page a town is what `MapCityBuilder` builds. Curbside's own dress, its people, jobs, sea and shaders are not there, and they are most of the work of a crossing.
- **My advice: keep Curbside's crossing, and put a real road into it.** Two running games with a hand-over between two frames is already the right shape for towns that heavy. What the road needs is length, so that the hand-over lies where neither town can be seen. The fog then becomes weather.

## What went into the engine

All in `fresnel-engine/experimental`, except the last.

| Piece | From | What it does |
|---|---|---|
| `RoadLine` | new | One smooth line through a few points, asked by the meters along it. In doubles, so as exact after 300 km as after three. |
| `RibbonStream` | `night-drive/world/ribbonStream.ts` | Decides which piece of the road is shown at which detail. No hole, and never two at once. |
| `RibbonView` | the idea of `worldStream.ts` | Draws them in a fixed number of meshes whose buffers are made once. Nothing is allocated or compiled on the way. |
| `RoadPlaces` | new | Which town is built and which let go, and in whose numbers the scene is drawn. |
| `HighwayTraffic` with `open` and `onEnd` | `src/ai/highway.ts` | A road whose ends lead somewhere: people come in at the start, and whoever leaves at the end is handed on. |

## What stays in the night drive

- **`worldStream.ts` itself.** It knows its route's file, its worker's format and its one material. The engine has the general half.
- **`roadWorker.ts`.** Pieces that take long to build belong in a worker, but what a piece is, a game says. `RibbonHost.build` may answer later, so a worker fits.
- **`placeHost.ts` and `roadsideInstancer.ts`.** Exits and roadside things of one motorway.

The night drive still uses its own copies. I have not moved it over: those files have an owner.

## Two things that decide everything

**Whose numbers.** A town's shaders, colliders and streets count from its own middle, and a graphics chip counts in floats: at 5 km a float is good to half a millimeter, at 300 km to three centimeters. So the scene stands in one town's numbers and changes to the next one's between two frames, out on the road. Everything on it moves by the same step, so nothing is seen.

**How long the road must be.** Two towns must never be in sight at once, and the next must stand before it is seen:

> length ≥ 2 × sight, and sight + speed × time to build × 1.6 ahead of the town

With 650 m of sight on a phone, 17 m/s and 20 s to build, that is 1.3 km between the towns, and the next one begun 1.2 km before it. From The City to Port Sterling each map brings about 500 m of bridge, and 250 m of that is the same stretch twice: some 750 m from edge to edge (`travel/links.ts`). **That is why it needs fog.**

## The way there, in steps

1. **One link longer.** City to Port Sterling as a `RoadLine` of about 2 km, drawn by `RibbonView`, with `HighwayTraffic` on it. The hand-over stays as it is, only in the middle. The fog is still there, and can be turned down to see what it hides.
2. **Hand the traffic over.** A car that reaches the end (`onEnd`) becomes one of the town's own. Today the cars in sight go over with the player.
3. **One link without fog,** if step 1 shows nothing behind it.
4. **The others.** Low Key and Northridge next, by land.

What speaks against it: the drive between two towns gets longer. At 17 m/s, 2 km are two minutes. The road should be faster than the bridges are, or worth looking at.

## Not in the proof

- No people, jobs, sea, police or weather, and nothing of Curbside's own look.
- The car follows the road by itself or is steered within it. It has no physics.
- No real phone. The phone tier ran on a desktop graphics card.
