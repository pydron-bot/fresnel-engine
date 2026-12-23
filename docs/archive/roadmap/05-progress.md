# 05 · Ray inspection

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.52 · Edit and replay the wall

Open the [intact wall](https://deeek.org/fresnel-engine/studio/index.html?sample=wall) and select **Walk test · 1 s** in Scene. Studio starts a separate Play session, holds forward through 60 fixed ticks and pauses. The footprint stops at Z = 0.52 m, the sum of the wall half-depth (0.24 m) and player radius (0.28 m). Compare the [open wall](https://deeek.org/fresnel-engine/studio/index.html?sample=wall&state=open). The same walk reaches Z = 0 m with no contact.

1. Drag the paused view, toggle **Player view** and download **JSON**. Camera inspection leaves the recorded tick, contacts and ray unchanged. **Step** captures the next tick. A stationary player touching the wall can have no penetration to correct.
2. Choose **Stop**. Select a block and choose **Edit collider handles** in Inspect. Use **Offset** and **Size** to edit the amber world bounds. The stored size and offset are local to the mesh. **F** frames the active bounds. **Escape** cancels a drag or leaves handle mode. Undo and redo operate on one drag at a time.
3. To block the open wall, select the lower block immediately to the left of the gap (`-1/0`) and set **size X** to 2.4. Repeat the walk. Its footprint now extends to X = 0.244 m and blocks the player. Undo to restore the opening.

The lab link reconstructs the current wall state and rain setting. It excludes transient debris, the scout and networking history. Studio renders rain as lighting and fog. Its walk uses horizontal collision footprints. The walking contact can identify the support at foot level while the eye-height ray hits the block above it. Cyan markers project the XZ correction onto the eye plane. The export gives the true XZ point and normal for each solver correction, with a zero-based pass index. Filtered captures include only contacts on the visible colliders.

### Capture one call

```ts
import { CollisionWorld, type CircleContact } from 'fresnel-engine';

export function walkIntoWall() {
  const world = new CollisionWorld();
  world.addBox('wall', -2, -0.25, 2, 0.25);
  const contacts: CircleContact[] = [];
  const player = world.resolveCircle(0, 0.45, 0.28, undefined, undefined, contacts);
  return { z: player.z, contacts };
}
```

This returns Z = 0.53 m and one contact with the wall at Z = 0.25 m. The solver clears the supplied output array at each call. Omit the last argument to skip recording. For the experimental scene runtime, use `new SceneRuntime(scene, { captureContacts: true })` and call `contactSnapshot()` after a step to get a detached copy.

Run `npm test -- tests/physicsInspection.test.ts` and the [browser checks](../../roadmap/README.md#verify-a-release). Box, circle and oriented-box contacts are covered. Studio authors static boxes. Dynamic body contacts and editable rounded shapes remain open.

## 7.50 integration

Commit `5728f83` filters paused outlines and JSON by selection or current ray hit. Run `npm run build:demo` and `xvfb-run -a npm run test:roadmap -- --webgpu` to check that the 15 exported blocks become one selected outline. Run the Studio smoke test to check tick and hit consistency across Step.

## 7.49 integration

Pause Play and export world outlines and a ray hit at a fixed tick. See `c212e32` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/panel.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

At this point, visual editing handles and contact displays were still pending.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/05-progress.md`.

Captured contact ID, point, normal and footprint independently from live collision state. Both panel tests pass including a rotated beam.

Run `npm test -- tests/panel.test.ts`.

Next draw captured rays in the paused editor.
