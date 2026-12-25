# TETHER

[Play Nightfall Array](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) · [Standalone installation](https://deeek.org/fresnel-engine/tether/index.html) · [Map designer](https://deeek.org/fresnel-engine/tethered/editor.html)

[0.27.0 · Nightfall dry dock](tether-dock.md)

[0.28.0 · Weapons and impact](tether-combat.md)

[0.29.0 · Movement course](tether-traversal.md)

[0.30.0 · Rift Crossing](tether-front.md)

[0.31.0 · Quick play](tether-quick.md)

[0.32.0 · The Frontier: orders, vehicles, the war](tether-frontier.md)

[What was measured on an NVIDIA Quadro P1000](../benchmarks/HARDWARE_REPORT_QUADRO_P1000.md) · [Log of that work](tether-status.md)

## Phone display

The default uses WebGPU when available with automatic WebGL 2 fallback. Open **Options → Renderer** to check the active backend or choose a different one. Changing it reloads the game. The arena's shaders are built behind the menu, so the first frame after **Deploy** has its picture ready. On every device the first frames after the menu are read back to check that something shows; iOS also refreshes the drawing buffer first. If the canvas stays blank, the renderer is built again once in the same match, then a notice offers **Refresh view** (try again) and **Reload in WebGL 2** (the phone tier).

If the browser takes the GPU away, the match waits at the pause screen while a new renderer is built, and goes on from the same moment. An online match keeps running meanwhile. A second loss within 2.5 minutes shows a card instead: **Try again**, or **Restart in simple graphics**, which keeps the career and settings but not the match in progress. `npm run test:tether:phone` checks both, with rotation, two thumbs, the background and every order on the tactical map, on Chromium's software GPU.

[Watch Rift Crossing](https://deeek.org/fresnel-engine/tethered/index.html?map=rift&watch&seed=1) · [WebGL 2 compatibility link](https://deeek.org/fresnel-engine/tethered/index.html?map=rift&watch&seed=1&tier=phone&backend=webgl)

## First sortie

1. Rotate a phone to landscape. Tap the sector name to browse all eight arenas, or use the arrows. Nightfall Array and Rift Crossing run Relay Control. Deepcut Station runs two rounds of Attack/Defend. Other arenas use Team Deathmatch.
2. Select Support, choose Duplex and pick a faction. Deploy. One tap on Fire queues a pair of carbine rounds. The ability button triggers a nearby healing and resupply pulse. The range lets you practise with the arsenal without recording a match.
3. Drag the left stick to move and the open right side to look. The fire button also supports drag aiming. Options mirrors the controls for left-handed play. Use the pause button to release control. Desktop players can use the keyboard, mouse or a controller. Open Options for bindings.
4. Follow the arrow to A. Stay inside the 7 m circle with no enemies present. Each second your team holds it earns one point regardless of how many allies stand there. Fractional progress survives contests. After 30 seconds move to B, then C, then back to A. Eliminations clear the site. First to 90 points wins, or the leading team wins at time. A tie is a draw.
5. Finish the match. Open the rank badge to view XP, recent results, daily orders and influence. Three net wins for one faction capture the sector. An opposing win pushes it back. [The war](tether-frontier.md#the-war) on the tactical map is counted apart. Each full rank costs 1,000 XP. Progress uses localStorage on this device and origin. Clearing site data removes it. The log falls back to memory if writing fails. Watch and Range are unranked.

## Authoring and simulation

Map JSON accepts one to three relay sites in world metres. These are alternate objectives to Assault. The index changes every 1,800 fixed steps. The renderer, bots and HUD all consume the same world state. Round-trip the built-in arena and run through its first rotation.

```ts
import { nightfall } from '../../examples/tethered/src/sim/map.ts';
import { mapToJSON, parseMap } from '../../examples/tethered/src/sim/mapio.ts';
import { Match } from '../../examples/tethered/src/sim/match.ts';

const map = parseMap(JSON.parse(mapToJSON(nightfall())));
const match = new Match({ map: map.id, difficulty: 'normal', seed: 7, humanTeam: -1 });
for (let tick = 0; tick < 1801; ++tick) match.step();
console.log(match.world.relay?.index, match.world.score); // B, team totals
```

The example starts the built-in arena by ID. For custom maps call `registerMap(id, () => map)` and `forgetMap(id)` before constructing a match. Use a unique ID. A local custom arena cannot be a private room host map.

## Reproduce the checks

Use Node 24. Install Chromium with Playwright for the browser checks.

```sh
npm test -- tests/tethered
npm run build:tether
npm run test:tether:ui
npm run test:tether:phone
npm run test:tether:phone -- --backend=webgpu
node tests/tethered/touch-smoke.mjs
node scripts/tether-portrait.mjs
node scripts/tether-portrait.mjs --webkit --webgl
npm run test:tether:offline
npm run test:tether:room
npm run test:tether:online
node scripts/tether-room-smoke.mjs
```

The portrait test requires a display and Playwright browsers (install with `npx playwright install chromium webkit`). It samples the presented scene before rotation, in both spectator views, and after rotating to landscape and back. Linux WebKit verifies the WebGL compatibility route. Check the initial frame on an actual iPhone for WebGPU on Metal.

The browser UI test deploys at mobile size, changes loadouts, pauses and injects a completed round to test the debrief and flight log. Simulation tests exercise scoring separately. Use `TETHER_SHOTS` to write UI captures to an existing folder. Use `TETHER_GPU=1` on a Vulkan desktop with a display.

See [offline builds and private rooms](tether-standalone.md), [orbit rendering](tether-orbit.md) and [squad coordination](tether-tactics.md). A simulated mobile viewport verifies layout and input. Test sustained frame pacing, heat, browser gestures and home-screen relaunch on physical devices before qualifying a release.
