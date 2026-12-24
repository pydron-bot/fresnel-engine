# Studio 8.2 · Prefabs and visual rules

[Open the checkpoint](https://deeek.org/fresnel-engine/studio/index.html?sample=gate) or run `npm run studio` and add `?sample=gate` to the local URL. The sample has its own autosave slot.

## Open the gate

1. Press **Play** and move forward with W or the up arrow on the touch pad. At 2.5 m the teal door disappears, its collider leaves the simulation and the signal changes from orange to green. Walk through.
2. Choose **Stop** to return to the authored scene. Select **Door** and open **Inspect** on a narrow display. Find **Play rule** under the object settings.
3. Set **When** to **Time elapses**, enter three seconds, keep **Open box + collider**, then choose **Update rule**. Play again. The door now opens on a timer. The signal still responds to distance because its rule belongs to another box.
4. Undo the edit and choose **Walk test**. After 60 fixed ticks the paused view should show only the two post colliders. Download **JSON** and check that `firedRules` contains `Door` and `Signal`.

To build your own, select an ordinary box and choose **Add Play rule**. Choose an event and action, then **Apply rule**. Each box supports one rule. Existing rules can be changed or removed. Export the scene to keep the rules across devices.

| Event | First tick that qualifies |
|---|---|
| Play starts | First simulation step |
| Player approaches | Player is within the chosen horizontal distance of the box's world origin |
| Player jumps | A jump actually begins from the ground |
| Time elapses | Simulation reaches the requested duration, rounded up to a 60 Hz tick |

Each rule fires once per Play session. **Change color** updates the material's base color on that instance. **Open box + collider** hides the selected box and removes its collider, if present. Children and their colliders stay in place. A rule runs after that tick's movement. The next movement step sees the new collision state. The HUD counts triggered rules.

Rules run in Studio Play and in the experimental scene runtime. A custom renderer must handle the `onRule` callback to reflect those actions. The separate Bay explorer renders the saved geometry without evaluating these Play rules. The blocks currently support box targets only. They do not execute arbitrary code.

## Reuse the checkpoint

Select **Checkpoint** in Scene. Under **Prefabs**, choose **Save selection as prefab**. This downloads `prefab.json` with the entire hierarchy, including transforms, rules, material presets and any referenced GLBs. The walkway stays in the scene because it sits outside the group. Group multiple selected objects first if they should travel together.

Use **Insert prefab** in another project, or **Place another copy** to repeat the last saved or inserted template in this tab. The new root appears 1.5 m along X from the camera's orbit target, with its authored elevation. Move the selected root to its final location. Undo removes the whole instance. Each copy has new node IDs. Matching shared material presets stay linked. Subsequent changes to the source hierarchy do not propagate to copies.

A prefab is a single-root Fresnel project without terrain or a spawn point. Exporting a nested root preserves its world transform. If a nonuniformly scaled parent and rotated child would introduce shear, Studio rejects the export. Existing GLBs or presets with conflicting IDs are preserved and the incoming references are renamed.

## Engine example

```ts
import { box, exportPrefab, instantiatePrefab, SceneRuntime, type Project } from 'fresnel-engine/experimental';

const door = box('Door');
door.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
door.rule = { trigger: { when: 'delay', seconds: 1 }, action: { do: 'open' } };
const project: Project = { scene: { version: 1, nodes: [door] }, models: new Map() };
const text = exportPrefab(project, door.id);
const next = instantiatePrefab(project, text, [3, 0, 0]);
const sim = new SceneRuntime(next.scene, {
  onRule(id, action) {
    // A renderer can hide its corresponding mesh or apply the chosen tint here.
    console.log(id, action.do);
  },
});
for (let i = 0; i < 60; i++) sim.step();
console.assert(!sim.collision.get(next.rootId));
sim.dispose();
```

The [unit tests](../../tests/studio8.test.ts) cover nested transforms, asset collisions, validation, triggers and replay isolation. The [browser test](../../tools/editor/smoke.mjs) exercises the mobile controls, prefab download, insertion, undo, Play and the checkpoint.

```sh
npx vitest run tests/studio8.test.ts
node tools/editor/smoke.mjs
node tools/editor/smoke.mjs --webgpu
```

Browser checks draw in software and need no display. `FRESNEL_GPU=1` runs one in a window on the machine's own Vulkan driver instead (under `xvfb-run -a` on Linux without a desktop).
