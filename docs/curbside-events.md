# Curbside's living world

[Documentation](README.md) · [Curbside's places](curbside-places.md) · [Guide](GUIDE.md)

Things happen in Curbside whether or not the player goes looking for them. They come in layers, all in `examples/curbside-city/events/`:

| Layer | Where | What it does |
|---|---|---|
| The unexpected | `crime.ts`, `mishaps.ts`, `gatherings.ts`, `wild.ts`, listed in `catalogue.ts` | 35 staged events: robberies, breakdowns, parades, weather, animals |
| A place's own | `park.ts`, named in the place's `life.events` | Northpass has four: elk crossing the road, a lost hiker, smoke below the lookout, and a train on a line that closed in 1961 |
| The everyday | `everyday.ts` | Shops put boards out at opening time and take them in, umbrellas, running for a doorway, briefcases at rush hour, pigeons, people filming trouble from a distance |
| The news | `bulletins.ts`, `TownNews` | The car radio reports what happened, and passers-by talk about it. Nothing is reported that did not happen |

The engine's `EventDirector` decides what comes next, `Stage` borrows what an event needs from the town, and the game gives both their `EventHooks` in `game.ts`.

## See any of them

Pause, open **Observe**, and pick one under **Street events**. From the console: `curbsideDemo.events.start('van-heist')`, and `curbsideDemo.events.list` names them all.

`start` returns false when there is nowhere for it here: a crane needs a dock, a bear needs a mountain, the night train its old line.

## How they are paced

- One big event at a time, 70 to 160 seconds after the last. Small ones 40 to 90 seconds apart, beside anything.
- Each has a weight for this moment: the place, the hour, the weather, the wanted level, on foot or driving.
- One that has just been seen keeps away for 20 minutes (small ones 9), and one never seen is favoured. This carries over to the next map.
- Nothing starts during a mission, race, taxi fare or After Hours run, or while the player has their hands full. An event that shuts a road ends when a mission begins.
- They are staged 40 to 100 metres ahead, out of sight, and start when the player can see them.
- The same seed gives the same evening (`?seed=7`).

Every event ends by itself, at most five minutes after it began, and when the player leaves it behind. Borrowed cars and people go back to what they were doing, roads open, and what lies about is cleared once nobody is looking. A car the player drives off in is theirs: the event lets go of it at once and carries on, or ends, without it.

Watching from Observe neither pays, hurts nor wants the player for anything.

## What is remembered

How people feel about the player, who is in hospital, and which day it is are saved. Feelings are kept for each map and wear off by the day. The day is the same on every map and moves on at midnight, so the weekend comes, with shut offices and the city run. A new game begins on a Tuesday.

## Add one to a place

A place's own events go in its definition, and are paced, listed and cleaned up like the rest:

```ts in=examples/curbside-city/places
import { between, type CurbsideEvent } from '../events/types';

const REGATTA: CurbsideEvent = {
  id: 'regatta', title: 'Regatta', size: 'big', group: 'show',
  rules: { limit: 120, blocks: true },                 // s at most; shuts a road, so it makes way for a mission
  when: (w) => (between(w.deps.hour, 10, 18) && w.raining < 0.3 ? 1 : 0),
  run(s) {
    const at = s.spot({ min: 45, max: 95, length: 24 }); // road ahead that nobody is looking at
    const van = at && s.car(['van'], at, 4.6);           // one of the town's vans, stood there
    if (!at || !van) return null;                        // nowhere for it: another event is tried
    return (function* () {
      s.close(at.edge);
      s.hint('The regatta’s today');                     // once the player is near enough to see
      s.onlookers(6, at, 5);
      yield* s.wait(40);                                 // one yield a frame
      s.hooks.gossip(['The regatta stopped all of {area} {when}.'], at.x, at.z);
    })();
  },
};

// and in the place's definition: life: { …, events: [REGATTA] }
```

What `Stage` offers, in short:

| | |
|---|---|
| Where | `spot`, `off`, `along`, `near`, `stopped` (the player has stopped beside it: how one says yes) |
| Cars | `car`, `drive` (held, on its road), `free` (as traffic, may be hit and taken), `send` (police, fire engine, ambulance, tow truck), `plough`, `rammed`, `taken` (the player has it), `lost`, `away` |
| People | `person`, `bystanders`, `onlookers`, `go`, `face`, `quit` (out of it for good, not just jumping clear of a car), `out`, `board`, `film`, `panic` |
| Things | `put`, `show` (this frame only), `throw`, `loot`, `solid`, `water`, `fire`, `smoke`, `dust` |
| Telling | `hint`, `tell`, `say`, `guide` (the player's route), and `hooks` for pay, heat, sound, blasts, gossip and memory |
| Undoing | `finally(fn)`. Everything taken through the stage is given back without being asked |

New shapes go in `models.ts` with a cap in `MODEL_CAP`. All of a kind are one instanced mesh, all kinds share one material, and both are compiled while the map loads, so an event never compiles anything.

A power cut puts out whatever asks `powerAt(positionWorld.xz)` in its shader, or `addPowerCut(material)` for its glow. Street lamps, windows, shops, signs and neon do. A new sign or lit window needs it too.

`tests/curbsideEvents.test.ts` runs every event, the places' own too, to its end, cuts each short with the player in the middle, drives each of its cars off, and checks that nothing is left behind. `tests/curbsideEventsPlay.test.ts` plays the ways of joining in. `tests/helpers/curbsideTown.ts` is the town both use.

## Lights Out

The City's blackout job is not an event but uses the same power. `lightsOut.ts` has the rules, `powerGrid.ts` the City's blocks, `crewVan.ts` the van, `carHeadlights.ts` the headlights and `blackoutLook.ts` what the night loses. A payphone offers it at night once side work is open, until it is done. After that it is under **Activities, Side work**. `?mission=lightsout` starts it at once.

It counts as being busy, like any job: no event starts, and the roads out of town turn the player round. Changing the map, another activity or getting caught ends it and puts back the power, the hour and the van. A failed try starts again at the van, or at the substations once the van is stopped. [What the headlights and the darkness cost](benchmarks/CURBSIDE_NIGHT_REPORT.md).

`tests/headlightsAndBlackout.test.ts` and `tests/curbsideCarHeadlights.test.ts` play its rules, the van, the beams and the dark without a renderer.

## For the score and the rest of the game

The score already listens: it tightens with `events.intensity`, and has a short figure for the moment the player first sees a big one (`Stage.hint`).

```ts in=examples/curbside-city with=curbside
events.intensity;                                    // 0..1, how much is going on now
events.listen(({ kind, id }) => { /* 'started' | 'ended' */ });
events.noise('blast', x, z, byPlayer);               // 'horn' | 'shot' | 'blast' | 'crash'
events.took(car);                                    // the player got into it
events.startled(x, z);                               // 0..1, for birds overhead
events.mark;                                         // where it is, for the radar
```
