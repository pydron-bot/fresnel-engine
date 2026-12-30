# Walk, drive and publish a town

Open **Worlds** in Studio. Pick **Harbour town** or **Dockside** for a first drive. For your own layout, start with **New town** and [draw streets and buildings](studio-towns-2.md). Put at least one car in **Town → Cars**. A short road or a junction may leave no legal place for traffic to spawn. A driveway with a parked car also works.

## Take control

1. Choose **Play → Walk**. If a sample is already playing, tap **Walk**. You start beside a car when there is room. With no cars, you start on dry land. The time slider and Dusk setting carry into the session.
2. Move with the stick. Drag anywhere clear of the controls to turn the camera. Approach a car and tap **Enter car**. Traffic yields when you stand in its way.
3. Steer with the stick and hold **Gas**. Use **Brake** to slow down and hold it to reverse. Stop beside clear ground and tap **Exit car**. Try a second car, then walk back to the first. Cars you leave stay where you parked for this session.
4. **Stop** returns to the preview. Stops and drives leave your sketch alone. **Drive** in the road editor is still the separate guided route test.

| Action | Keyboard and mouse |
| --- | --- |
| Walk | W and S to move, A and D to sidestep |
| Turn on foot | Drag the view or use the left and right arrows |
| Enter or leave | E |
| Drive | WASD or arrows, Space for the handbrake |
| Back to the editor preview | Escape |

## Publish

1. Apply changes, set the hour and open **Town → Town files → Export playable town**. The download is `town.zip`. Keep a separate **Save sketch** backup for editing.
2. Unzip the archive. Keep `index.html` and `player.js` together in the same folder. Serve it at the root of any static site or in a subfolder. For a local test, run `python3 -m http.server 8000` inside that folder and open `http://localhost:8000/`.
3. Tap **Play** on the title screen. The game starts on foot. Reload to begin again.

The page contains the last applied layout, land edits, pins, population settings and hour. Studio builds the standalone player from the same engine as the editor and loads the bundle for export on demand. The player recreates the base terrain when it matches a built-in site byte for byte. A different source travels with the sketch. No editor, asset server, CDN, project database or service worker is needed. **Build for game** still produces the separate [JSON interchange file](studio-towns.md).

## Scope

The Studio player uses `SceneRuntime` on foot and the engine's arcade sedan simulation behind the wheel. Road and sidewalk heights are sampled separately from terrain to handle bridges. The deck is whole on the outside of a bend too. Houses have rotated collision boxes, and lamps, trees and signs have circular footprints. Cars use three contact circles. Walkers and drivers wait for room, including at the doors. There is no swimming, vehicle damage or building interior. Small garden details and boats are scenery. The automatic preview and gameplay use the same traffic simulation.

## Reproduce the checks

```sh
npm test -- tests/townPlay.test.ts
npm run build:studio
ROADMAP_SHOTS=/tmp/town-gl node tools/editor/town-play-smoke.mjs
ROADMAP_SHOTS=/tmp/town-gpu node tools/editor/town-play-smoke.mjs --webgpu
```

The browser test drives the controls in Studio, changes the population and hour, downloads the export, unpacks it with Python and serves the folder at a nested path on a second port. It repeats walking, driving, braking and exiting, checks the sketch and hour and allows requests only to the exported folder. It checks visible pixels, draw counts, triangles and pipeline creation. Browser results use software rendering.

## Recorded results

| Chromium with software WebGPU | Walking | Driving | After exit |
|---|---|---|---|
| touch · Studio | [walk](studio-proof/town-play-touch-walk.jpg) | [drive](studio-proof/town-play-touch-drive.jpg) | [exit](studio-proof/town-play-touch-exit.jpg) |
| touch · export | [walk](studio-proof/town-play-touch-web-walk.jpg) | [drive](studio-proof/town-play-touch-web-drive.jpg) | [exit](studio-proof/town-play-touch-web-exit.jpg) |
| desktop · Studio | [walk](studio-proof/town-play-desktop-walk.jpg) | [drive](studio-proof/town-play-desktop-drive.jpg) | [exit](studio-proof/town-play-desktop-exit.jpg) |
| desktop · export | [walk](studio-proof/town-play-desktop-web-walk.jpg) | [drive](studio-proof/town-play-desktop-web-drive.jpg) | [exit](studio-proof/town-play-desktop-web-exit.jpg) |

Both software WebGPU and WebGL 2 passed. The touch run used 844 × 390 and rotated to 390 × 780 after exit. Peak across the sampled phone frames was 56 draws and 152,603 triangles. No new pipelines appeared during gameplay. The browser requested only the 3,650-byte page and 2,117,803-byte player from the nested folder. This export used Harbour with nine walkers at 19:00. No physical device timings were taken.
