# sound/: what the night sounds like

Everything is made as it plays: no sound files, no recordings. The page makes a `NightSound` and calls `update` once a frame; sound starts at the first key or touch.

| Key | |
|---|---|
| `M` | sound on or off |
| `[` `]` | the next station down or up the dial that comes in here |

`?sound=0` starts silent. Volume, on/off and radio on/off are remembered in the browser.

**From the engine** (`src/audio/`, `fresnel-engine/vehicles`): `RoadSound` (tires, joints, rumble strip, spray, grass, squeal, wind), `JointRhythm` (when each axle strikes each joint), `CabinSound` (what the walls let through), `PassingSound` (others going by, with Doppler and horns), `reception` (how well a station comes in), and `FollowedEngine`, which gives the car engine's voice the revs of a `RoadVehicle`.

**Here:**

- `stage.ts`: all of it wired up in any audio context, and the four vehicles' engines, axles and walls.
- `pavement.ts`: where the road is concrete. **The route's data doesn't say, so this is invented** (St. Louis County and about a quarter of the rest); the bridges and their joints are the real ones. The picture shows the same surface everywhere.
- `cabin.ts`: rain on the roof and the glass, wipers, the indicator's relay, knocks.
- `stations.ts`: seven invented stations, their masts along the road, and which of the engine's songs they play.

The songs and the car radio are Curbside's (`examples/curbside-city/music/`).
