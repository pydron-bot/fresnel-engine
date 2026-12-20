# Studio 8.20 · Signals

[Open the Signals project](https://deeek.org/fresnel-engine/studio/index.html?sample=signals). On a phone, tap **Inspect** to open the selected Door. On desktop, the controls are in the right inspector.

## Try the sequence

1. Press **Play**. The signal moves from red through amber to green. After three simulation seconds the striped door disappears and you can walk through. The HUD counts two triggers and seven actions.
2. Press **Stop**. The gate and its collider return. Under **Actions**, change the final wait to 2 seconds and choose **Update rule**. Play again to see the longer green interval.
3. Stop and choose **Shader**. Change the Stripes scale from 4 to 7. Toggle **Inspect** closed on a phone to see the live preview. Choose **Apply graph** to commit it.
4. Add a Checker node. On Paint, change Mask to checker1. Set Finish → Input to checker1 too. Apply and try **Undo** and **Redo**. Selecting Finish as its own input demonstrates the cycle error. Reconnect checker1 to clear it.
5. Use **Export** then **Open** to round-trip the whole project. The material preset controls also transfer just the graph and surface. A Door prefab includes both its graph and rule. **Restore autosave** on the Signals link reads its own local draft.

Apply each panel before editing another property, changing selection, playing or exporting. The preview only changes the selected object. Applied changes propagate to all users of the same named preset. Choose **Independent** first for a local override.

## Shader graph

Boxes and procedural props support up to 24 nodes. On pine trees, the graph affects foliage. The graph uses the mesh UVs. Colors multiply the underlying color and color map, so use a white base for unmodified output. The optional roughness output multiplies base roughness and its map.

| Node | Inputs | Output |
| --- | --- | --- |
| Color | sRGB hex | Linear RGB |
| Number | 0 through 1 | Scalar |
| Bands, Checker | Scale from 0.25 through 32 | UV mask |
| Invert | Scalar | One minus input |
| Multiply | Two scalars | Scalar |
| Mix colors | Two colors and a scalar mask | Linear RGB |

Connections use local IDs. Validation covers disconnected branches, forward references, types, cycles, duplicates and bounds. Failed validation leaves the previously compiled material in place. The runtime builds Three.js TSL nodes for WebGPU and WebGL 2. Value-only previews reuse uniforms. Rewiring requires applying the graph. Studio also checks a detached candidate before committing new graph wiring or importing a preset with a graph. The editor keeps the current material and history when compilation, pipeline creation or WebGL linking fails. It resets temporary uniform previews and keeps the graph draft available for correction. This check uses the active editor renderer and its current scene lighting.

The preview reads Three.js r186 backend pipeline status because a completed compilation promise can still represent a failed shader. Test both backends when upgrading Three.js. This check covers the selected mesh in the editor. Whole-project and prefab loading, alternate render passes, streamed instances, later backend changes and device loss are outside its scope.

```ts
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  applySurfaceGraph,
  previewSurfaceGraphValues,
  starterGraph,
} from 'fresnel-engine/experimental';

const material = new MeshStandardNodeMaterial({ roughness: 0.85 });
const graph = starterGraph();
applySurfaceGraph(material, graph);
for (const node of graph.nodes) {
  if (node.kind === 'bands') node.scale = 7;
}
if (!previewSurfaceGraphValues(material, graph)) applySurfaceGraph(material, graph);
```

Dispose the material when finished. Studio retains the existing map cache and releases references on replacement.

## Play actions

Each box can run one sequence of up to 16 actions per Play session. The trigger can be start, jump, elapsed time or player proximity in the XZ plane. Each subsequent wait is relative to the previous action and rounds up to a 60 Hz tick. Positive waits up to one hour are supported. Opening hides the box and removes its collider, so it must be the final action. Tint changes base color. Glow sets emissive color. Black turns emission off.

```ts
import { box, SceneRuntime } from 'fresnel-engine/experimental';

const door = box('Gate');
door.collider = { offset: [0, 0, 0], size: [1, 1, 1] };
door.rule = {
  trigger: { when: 'start' },
  action: { do: 'glow', color: '#00ff91' },
  then: [{ seconds: 1, action: { do: 'open' } }],
};
const play = new SceneRuntime({ version: 1, nodes: [door] }, {
  onRule: (id, action) => console.log(id, action),
});
for (let tick = 0; tick < 61; tick++) play.step();
console.assert(!play.collision.get('Gate'));
```

A custom host applies rendering changes in `onRule`. Studio Play handles this automatically. Bay custom projects render graph materials, while the rule simulation runs in Studio Play. The version 1 document remains readable for older projects. Editors predating graph support cannot import the new shader field.

## Verification

```sh
npm test -- tests/studioShaderPreview.test.ts tests/studio20.test.ts tests/studio8.test.ts tests/studioMaterials.test.ts tests/project.test.ts
npx tsc -p tools/editor
node tools/editor/signals-smoke.mjs --webgpu
node tools/editor/signals-smoke.mjs --vulkan
```

The last two commands require Playwright Chromium and a display. Use `xvfb-run -a` on Linux without a desktop. The second browser run forces WebGL 2 over Vulkan. Both simulate a 393 × 852 touch viewport. They do not measure performance on a physical phone.
