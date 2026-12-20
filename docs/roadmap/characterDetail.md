# The Fresnel Bay athlete

Open [Portrait](https://deeek.org/fresnel-engine/bay/index.html?stop=portrait) for a close view, [Balance shove](https://deeek.org/fresnel-engine/bay/index.html?stop=planted) for a stationary comparison or [Walk and jog](https://deeek.org/fresnel-engine/bay/index.html?stop=movement) to see the jacket, hands and shoes in motion. Drag to orbit the athlete. Look at the eyelids and hairline in profile, the fabric highlights as the camera moves and the rounded soles at toe-off.

Portrait uses the engine’s cinematic depth of field from Medium through Ultra with focus at 0.74 m. Phone and Low keep the unblurred background. On tiers with sun shadows, the camera uses a tighter shadow area for close-ups. Return to a travel mode to restore the normal settings.

## Use the actor in a Bay example

[Character detail](../../examples/bay/characterDetail.ts) dresses a bare 1.77 m standard rig. It uses the same bone transforms as the [balance tests](balance8.md) and [movement demo](movement.md). It adds no constraints or motion of its own. Attach the meshes once and reuse the actor across replays. Ordinary pedestrians keep their simpler crowd geometry.

From a module in `examples/bay`, with a scene and a device profile already selected, use the following setup.

```ts
import { buildHumanoidRig } from '../../src/kits/characters/index';
import { humanoidDims } from '../../src/assets/humanoid/rig';
import { addCharacterDetail } from './characterDetail';

const rig = buildHumanoidRig(humanoidDims());
const release = addCharacterDetail(rig, phone);
scene.add(rig.root);

// Run the motion controller here. At scene teardown, stop it first.
rig.root.removeFromParent();
release();
```

The helper belongs to this example. Geometry uses joint-local dimensions for this rig. For an actor with different proportions, adapt the offsets, sleeve lengths and shoe height to the new dimensions. Hair, eyelids, finger bends and clothing folds have fixed shapes. Each follows its parent joint. Facial expressions and cloth simulation are outside the scope of this model.

## Rendering cost

Two standard materials share the work. The face and hands use vertex color, including cheek tint and shading around the eyes. The clothing uses a [locally generated twill](../../examples/bay/characterFabric.ts). A repeating linear intensity map controls both albedo and roughness, and a tangent-space normal map adds relief. Local UVs keep the weave attached to each limb. Both maps use mipmaps and require no image downloads. The two textures are created once per actor and released with its meshes.

| Actor profile | Triangles | Draws per full color pass | Size of each RGBA map | Shadow casting |
|---|---:|---:|---|---|
| Phone | 6,786 | 17 | 64 × 64 | Off |
| High | 11,716 | 17 | 128 × 128 | On |

Counts are for one fully visible actor drawn in isolation. Shadow passes, foot contact marks and the rest of the district add work. These counts do not predict a phone's frame rate.

Run `npm test -- tests/bayCharacterDetail.test.ts tests/bayMovement.test.ts tests/balanceTrial.test.ts` to verify material and geometry budgets, texture and mesh cleanup, sole height, bent-arm alignment, movement and balance.
