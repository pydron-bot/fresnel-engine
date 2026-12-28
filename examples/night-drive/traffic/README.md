# traffic/: who else is on Interstate 44 tonight

The driving is the engine's: `HighwayTraffic` in `src/ai/highway.ts` (`fresnel-engine/urban`). Here are the real road as tables (`road.ts`), the 18 kinds of vehicle (`kinds.ts`), the lamps they talk with (`lamps.ts`), and the page's side of it (`index.ts`, `NightTraffic`): the player among them, what happens when they touch, and everybody as a `VehicleState`.

- 60 to 150 vehicles from 1.7 km behind the player to 2.3 km ahead, both ways. They come and go beyond that, or at the far end of a ramp out of sight.
- `?seed=7` is another night. The same seed and the same driving give the same traffic.
- A crawl about every 30 miles, somebody broken down or a patrol car about every five.
- People come in and leave only at the exits whose ramps are built (`INTEGRATED_EXITS`).

`NIGHT_HOURS=10 npx vitest run tests/nightTraffic.test.ts` drives ten hours without a picture and counts collisions: 0.
