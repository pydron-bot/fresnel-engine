# Design a TETHER arena

Serve the hub and open **Studio → TETHER → New**, or open `tethered/editor.html?new`. In the standalone build the page is `editor.html?new`. Choose **Arena tools** in the top bar. These controls share the designer's document and undo history.

## Make Slipway

1. Choose **New** and name the arena Slipway. The floor, perimeter and two team starts are ready. Choose **Done** at any time to edit walls, spawns, pickups, jump pads and lamps in the main designer.
2. Choose **+ Gate**, then tap the plan. Repeat across the center. Add a relay in the middle and a bike pad near one end. A gate is a breakable shutter in this example. In Assault it is a shield gate. Assault has its own objectives, so the relay placement button is disabled.
3. Drag the bike. Choose **Turn** and sweep around its center. Pick a gate, choose **Size** and drag away from its center to enlarge it. Gates turn by quarter turns to keep their collision boxes aligned. A button is off where a match would not use the change: a vehicle stands on a point, and every relay is held from 7 m around. Drag empty space in **Move** to pan. The item list selects small targets. Each drag is one undo step.
4. In **Look**, choose lighting, surface kit, lane markings, score and sound. In **Weapons** set Pulse Carbine damage to 31, choose 10 m and tap **Try it**. The simulation fires at a fixed target for four seconds. The chart marks shot ticks and ticks when the target lost health. Damage includes headshots and distance effects. Horizontal scrolling reveals the last columns. A dash means that primary fire has no such setting.
5. Use **Save** or **Export** inside Arena tools to include the extra fields. **Import** opens an editable draft. **Play** opens the game. **Watch bots** starts a spectator match. Both check the arena including navigation and require permission to open a new tab.

## What carries through

The hub, standalone game and room host use the same registry of eight bundled JSON layouts. The original designer import and export commands keep the new fields too. A designer file contains one full map with a unique `custom:` ID. Studio home accepts the JSON and lists it under TETHER. On a broken stored file the game explains the problem, preserves the original and continues on a working arena.

**What holds where.** Lighting, dressing, lanes, score and sound come from the file in every arena, built in or your own. Weapon values hold in the range, in matches on this device and in private rooms, for the length of each simulation step. Quick play takes only the built-in arenas. Two things stay with Nightfall Array itself: the gantries and the freighter stand at fixed places. A file may carry a radius for a pad or relay and a heading for a relay. They are kept, and a match does not use them. There is no separate pre-match weapon summary yet.

## Private host

Use Node 24. Pass an exported file at startup. Repeat `--arena` for more private arenas. Each must have a distinct custom ID. The server reads only the operator's local files. It rejects invalid placements or disconnected spawns, overlarge files, duplicate IDs and attempts to combine arena files with the public matchmaking database.

```sh
node scripts/tether-room.mjs --arena slipway.json
```

Have both players import the host's exact file through **Studio home**, then reload TETHER. Choose the imported map before joining the same private room. The first pilot picks the arena. The host includes its ID and a CRC-32 of the parsed arena in the start notice. Clients compare their own copy before creating a match. Even a small position change fails this check. Formatting and the order of fields are ignored. Missing and different files get separate messages. The check detects accidental differences and does not authenticate a host.

The host registers a fresh copy for each factory call and supplies the arena with its start notice. Each room applies the weapon changes for its own simulation step and restores the previous values even on an exception. The host and designer play checks share `publishedArena`. The format permits up to 2 MiB of JSON. Weapon values use seconds, meters and radians. Shots per second and degrees are converted for display.

## Reproduce the checks

```sh
npm test -- tests/tethered/arenaFiles.test.ts
baseline=$(mktemp -d)
git archive a2c98d7e examples/tethered/src/sim package.json | tar -x -C "$baseline"
node scripts/tether-arena-check.mjs "$baseline"
node scripts/tether-arena-room.mjs
npm run build:tether
ROADMAP_SHOTS=/tmp/arena-proof node scripts/tether-arena-touch.mjs
```

The comparison uses seed 43, normal difficulty and bots on both teams. It checks the layout before starting, then hashes each tick's room check, positions, velocities, health and ammunition. The command uses the actual pre-file game at a2c98d7e. Signed zeroes in the built-in layouts are preserved. All eight final scores, tick counts and full digests matched.

Arena | Ticks | Score | SHA-256 prefix
---|---:|---:|---
Terminal | 29,816 | 129–134 | `6d4e02eda7ea`
Yard | 32,279 | 105–98 | `e08b0ec4b531`
Deepcut | 49,015 | 2–1 | `682f7bab51ec`
Smelter | 27,961 | 120–116 | `3e9ee066038c`
Railhead | 30,787 | 143–150 | `13ac4ee3ce46`
Basin | 36,001 | 88–99 | `0280187119b0`
Nightfall | 16,929 | 90–66 | `844064a01bb0`
Rift | 15,711 | 76–90 | `3d2c93783a3a`

The WebSocket test takes a hosted copy of Yard with a three-second Scatter Cannon interval. Two test clients load the file from the server, fire once each in 120 ticks and agree with both server checks. Two regular room clients then try a mismatched copy with the same ID. Both refuse to start. With identical copies both stay in sync for 120 ticks.

## Touch proof

Chromium with software rendering, 390 × 780 and 844 × 390. The script creates Slipway, moves and turns the bike pad, resizes a gate, changes the lighting choice and carbine, tests the range, exports, imports, saves, reopens and watches eight bots play on the resulting geometry. Finally it corrupts one spawn, checks the warning and waits for the fallback match to advance. These images demonstrate the authoring and play flow. They do not measure phone performance.

New | Plan | Look
---|---|---
![Empty arena](tether-arenas/01-new.png) | ![Bike, two shutters and a relay](tether-arenas/02-plan.png) | ![Environment settings](tether-arenas/03-look.png)

Range | Match
---|---
![Weapon table and chart](tether-arenas/04-weapons.png) | ![Bot match on Slipway](tether-arenas/06-match.png)

![Imported arena reopened in landscape](tether-arenas/05-import.png)
