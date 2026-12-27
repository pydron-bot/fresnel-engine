# Trail Valley roads

For traffic, roadside buildings, woodland and export, see [Harbour town](studio-towns.md).

Run `npm run studio`. In Worlds, choose **Trail valley · Roads** or open `/world.html?world=roads`. This trial starts from the nine original Trail Valley tiles. It has a separate local road sketch so you can experiment without changing any saved world.

[Draw by touch](studio-proof/roads-draft.jpg) · [Road profile](studio-proof/roads-profile.jpg) · [Junction](studio-proof/roads-junction.jpg) · [Bridge](studio-proof/roads-bridge.jpg) · [Tunnel](studio-proof/roads-tunnel.jpg)

## A five-minute drive

1. Pick **R1**, then **Orbit**. Drag to look down the street at the corner paving, zebra crossings, stop lines and lights. Pinch or scroll to zoom.
2. Choose **Drive**. The orange car follows the selected route at 10 m/s of simulation time. Hold either arrow on the screen or keyboard as it reaches the bridge. The barrier stops sideways movement. Choose **Edit** to go back.
3. Drive **R2** through the crossing. Try **R3** through the tunnel under R2. A broken line in Edit shows where the road goes underground.
4. In **Edit**, drag R1’s second dot to the right across the first vertical tile border. Use **↶** once to return the whole road and the ground on both sides. Redo with **↷**. Reload to check the saved result.
5. Tap a dot and open **Style**. Change **Point level** to raise just that point. **Bridge / tunnel** is the height difference from the original ground at which a deck or bore starts. Set it higher to keep more of the road on earthworks. **Apply** groups the panel changes into one undo step.

## Make a route

Choose **+ Road**. Tap at least two points or draw a line. **Finish** records the entire path as one action. While drawing, **↶** takes back the last tap or stroke. **Edit** or Escape cancels the draft, even mid-stroke. Give tight bends room for the pavement. **+ Point** inserts a point where you tap near the selected line. **− Point** removes the selected dot down to a minimum of two. Select a different road by tapping it or using its ID in the top bar.

**Style** offers Lane, Street, Avenue and Ridge. You can also set width, lane count, sidewalk width, curbs and guard rails individually. Bridge barriers and tunnel walls stay solid regardless of the rail setting. **Delete road** restores its ground and displaced scenery. **Restore sample** returns all three routes. On an empty map use **Restore** in the toolbar. Both actions support undo.

## Use the same design outside Studio

The editor stores the JSON array of road designs under `fresnel.trail-roads.v1` in this browser’s local storage. Each design owns an ID and ordered world-space control points in metres. The inputs below use the same data and pure geometry functions as the trial.

```ts
import {
  driveRoad, gradeRoads, layoutRoads, roadBarriers, roadStyles,
  type StudioTile,
} from 'fresnel-engine/experimental';

export function route(tiles: StudioTile[]) {
  const { roads, crossings } = layoutRoads(tiles, [{
    id: 'East',
    style: { ...roadStyles.Street },
    points: [
      { x: -45, y: 0, z: 0 },
      { x: 0, y: 6, z: 4 },
      { x: 45, y: 0, z: 0 },
    ],
  }]);
  const terrain = gradeRoads(tiles, roads);
  const barriers = roadBarriers(roads[0], crossings);
  const car = driveRoad(roads[0], barriers, { s: 0, offset: 0 }, 8, 0);
  return { roads, terrain, barriers, car };
}
```

Always supply the untouched tiles. The grader copies heights and shares paint and nodes. A shared vertex receives identical calculations on both tiles. The editor hides scatter near the road, omits terrain curtains across tunnel mouths and batches road furniture together. The car sweeps its front and rear along the alignment and collides with lateral limits at the rendered rail positions. A game can use the station and signed offset ranges for its own collision system.

## Limits of the trial

- One browser-local sketch, up to 128 points per road and 80 undo actions in the open page. The trial does not write to the Worlds database or embed roads in `.fworld`. Use one tab at a time. A change in another tab pauses saving here until reload. Changes made here during that pause are temporary. If a sketch cannot be read, Studio copies the original text to `fresnel.trail-roads.v1.unreadable.<timestamp>` before allowing the sample to replace it. If the backup fails, saving stays paused.
- Centerlines must intersect. Two cuts or embankments meet at a shared level. A vertical gap over 1.3 m leaves the roads separate when either is on a bridge or in a tunnel. Junctions work best with two well-spaced, roughly perpendicular approaches. Avoid hairpins, overlapping junctions, very steep grades and roads that double back.
- The signals show fixed phases. Drive tests a road-following car with lateral input. It does not simulate traffic, navigation or free driving. Terrain and camera clearance on extreme custom shapes remain manual checks.

## Check locally

```sh
npm test -- tests/worldRoads.test.ts
ROADMAP_SHOTS=/tmp/roads-gl node tools/editor/roads-smoke.mjs
ROADMAP_SHOTS=/tmp/roads-gpu node tools/editor/roads-smoke.mjs --webgpu
```

The browser test uses Chromium touch and mouse input, checks persistence, undo, creation and deletion, and drives the three roads. The phone budget is 165 draws and 310,000 triangles. These checks use the engine's frame counters. Software rendering cannot establish phone frame time.
