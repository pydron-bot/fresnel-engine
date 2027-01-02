# Models that come in again

Change a car in Blender, export it over the old file, and keep everything that was set for it in the project: wheel pivots, suspension points, damage parts, materials and game settings. Only what the change touched is built again.

The core and command line use `fresnel-engine/experimental`. Names may change. In Studio you can [compare two versions of a model and keep the settings](studio-motion.md#replace-the-bench).

## Use it

```sh
npm run model -- import game/ Car.glb     # the first time, and after every change
npm run model -- build game/              # writes game/.fresnel/models/Car.glb
npm run model -- watch game/ Car.glb      # imports it whenever Blender has written it
```

`game/` is a [project](studio-project.md) saved to a folder. The import says what it found:

```text
Imported Car again.
  Body: reshaped
  Hinterrad rechts: renamed, was “wheel_RR”, known by its shape
  material Paint: changed
  wheel_RL: pivot stays on its spot, the origin was moved
```

The same in code:

```ts
import { buildProjectModel, importModel, MemoryBuildCache, modelSetupKind, partOf, ProjectKinds, setPart, type GameProject, type ModelSetup } from 'fresnel-engine/experimental';

export const kinds = new ProjectKinds().with(modelSetupKind); // for the ProjectStore
const cache = new MemoryBuildCache();

export async function bring(project: GameProject, bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const { id, plan } = await importModel(project, 'Car.glb', bytes);
  for (const q of plan?.questions ?? []) console.info(`Which part is ${q.path} now?`, q.candidates);
  await project.commit('Suspension', async (draft) => {
    const setup = (await draft.read(id)) as ModelSetup;
    await draft.write(id, setPart(setup, partOf(setup, 'wheel_FL'), {
      pivot: [0.01, 0, 0], points: { spring: { at: [0, 0.3, 0] } }, damage: 'front left', collision: 'sphere', data: { grip: 1.1 },
    }));
  });
  return (await buildProjectModel(project, id, { cache })).glb;
}
```

An import is one step of the project: file and setup together, undone together. The file keeps its ID, so scenes that use it follow. If another page saved the setup in the same moment, both versions are kept and `conflicts` names them.

## What is kept

A `model-setup` document holds the parts the file had last, and apart from them what somebody set. Values nobody set follow the file. Pivots and points are in the part's own axes.

| Since the last import, a part | What happens to its settings |
|---|---|
| moved, or has another shape | They go with it. |
| had its origin moved, or its rotation applied | The numbers change, the spot doesn't. |
| was scaled | Its points are scaled with it. |
| looks the same turned, as a wheel or a box does, and was turned | They go round with it, or keep their spot when the rotation was applied. If the file doesn't tell which, the import says to have a look. |
| has another shape and another origin | They stay where they were within it, and the import says to have a look. |
| was renamed, or hangs under another part | It is found by its shape and place. |
| is gone | They wait, and count again when it comes back. |
| may be one of several that look alike | Nothing is imported until you say which. `--answer` takes it, `--anyway` imports the rest. |

A custom property `fresnel_id` on an object in Blender (exported with **Custom Properties**) names a part for good, whatever else changes.

## What is built

An ordinary GLB. `modelParts`, `modelPoints`, `modelExtras` and `modelLevels` find what is added once three.js has loaded it.

| Step | Runs again when |
|---|---|
| Coarser levels, with meshoptimizer's simplifier from three.js | that surface or the levels change |
| Collision: box, sphere, capsule, hull or mesh, ready for `PhysicsWorld` | that surface, its scale, pivot or shape change |
| Pictures as KTX2 or WebP, through an encoder you pass as `textures` | that picture, the settings or the encoder change |
| The file itself: materials, pivots, points, numbers in fewer bits | anything in it changes |

Results lie in a cache under a checksum of what went in, and one that is damaged is made again. The cache is never needed: delete `.fresnel/` at any time.

Smaller numbers need no decoder. `--meshopt` packs further, with the package `meshoptimizer` (MIT), which you install yourself; the game then needs three's `MeshoptDecoder`. On a small car from Blender, 43.8 KB became 33.5 KB. No encoder is a dependency of the engine.

## Limits

- Only self-contained GLB files, as for all models of a project. There is no Blender add-on.
- The command line has no picture encoder. Without one, a build says so and leaves pictures as they are.
- A file with surfaces that are already compressed, or an extension this builder doesn't know, keeps its surfaces as they are. Materials, points and settings still work.
- A pivot is left out, with a note, for a part bent by bones, drawn many times by an extension, sliding in an animation, or that is itself a lamp or a camera.
- A part an extension draws many times gets the collision shape of one. The build says so; put the others where you need them.
- At most 5,000 parts, 5,000 materials and 20 million triangles, counted as often as they are drawn. A second material of the same name is called `Paint (2)`.
- Two parts of the same shape and place can't be told apart, and a mirrored one counts as another shape. A point's turn on a part whose mirror was applied keeps up and forward, not left and right.
- Coarser levels can now be switched automatically for single and skinned models via `ModelLevelSwitcher`, or converted for `InstanceCuller` via `modelLevelsToInstanceLod()` ([measurements and proof](model-levels.md)). No game opts into it yet.
