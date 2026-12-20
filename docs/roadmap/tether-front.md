# TETHER · Rift Crossing

[Play Rift Crossing on the phone profile](https://deeek.org/fresnel-engine/tethered/index.html?map=rift&tier=phone&seed=1) or [watch a 10v10 bot match](https://deeek.org/fresnel-engine/tethered/index.html?watch&map=rift&seed=1).

## The first run

1. Select **Deploy**. A Hammer breach sled waits straight ahead. Your squad gives you ten seconds to claim it. Tap **Enter**, press **E** or use **X** on the controller.
2. Push the left stick straight up or hold **W**. Follow the amber lines through gate A. The green **RAM** indicator means the sled is travelling forward fast enough for a head-on breach. A slow bump stops the sled. Back up and take a run at the gate.
3. Once the shutter breaks, brake inside the beacon or get off and use the cover. Your team earns one point per uncontested second within seven metres of the active relay. Both teams inside the ring stop the clock on scoring. The relay moves every 30 seconds from A to B to C and back. The first team to 90 wins, subject to the match timer.

On foot, shoot out the striped shutters or take the gaps between towers. The five lamps show remaining strength. Watch the warning stripes turn red below half strength. Each breach opens a lane for **both teams** for the rest of the match. Shooting a second shutter can expose your own approach to a sniper.

The Hammer trades a protected seat and gun for a fast breach. The Runner bike offers a quick flank. The Bastion APC has room for a driver and gunner. Stop on level ground and use **Deploy** on touch, **F** on keyboard or **Y** on the pad to open a forward spawn point. Enemies within 14 metres block spawning there.

## How to exercise the simulation

Run `npm test -- tests/tethered/rift.test.ts` from the repository root. To exercise a breach without a renderer, use this TypeScript example from the same directory.

```ts
import { Match } from './examples/tethered/src/sim/match.ts';
import { idleInput } from './examples/tethered/src/sim/world.ts';

const match = new Match({ map: 'rift', seed: 1, humanTeam: 0, difficulty: 'normal' });
const pilot = match.world.players[match.human];
const controls = idleInput(pilot.yaw, 0);
match.step({ ...controls, use: true });
for (let tick = 0; tick < 220; tick++) match.step({ ...controls, mz: 1 });
console.log(match.world.shutters[0].closed); // false
```

- `sim/rift.ts` defines a 220 × 136 m yard with six vehicle pads, three relays and six shutters. Gate A has an amber approach, B cyan and C violet. Each gantry carries the same letter on both sides.
- `sim/world.ts` gives each match its own 160 HP shutters. Bullets, damaging blasts and the Hammer can break them. Ramming requires at least 12 m/s of forward speed across the gate while grounded. A breach removes collision and sight obstruction immediately. Attached mines and tripwires lose their mounting surface. Shutter fragments are visual only.
- `sim/match.ts` shares the navigation graph between matches. A tagged link checks the current match's gate state when a bot plans a path. A Hammer pilot can commit to a closed shortcut and take a detour if stuck. A rematch starts with all lanes sealed.
- `client/shutters.ts` uses two instanced meshes for all shutters and a third static mesh for road markings and gantry signs. No per-fragment rigid bodies or point lights are required.
- Custom map JSON can include up to 16 `shutters`, each shaped like `{"box":{"min":{"x":-24.4,"y":0,"z":-5},"max":{"x":-23.6,"y":4.5,"z":5}}}`. Leave a permanent route around each barrier and keep it clear of solid map geometry. Assault stages use their own gates and cannot include shutters. The map designer preserves relay, vehicle and shutter data in full-map coordinates on geometry edits and export. Placement of these three features still requires JSON or TypeScript.

After `npm run build:tether`, run `node scripts/tether-rift.mjs` with Chromium and a display. This enters the Hammer and drives through the shutter using only touch input.
