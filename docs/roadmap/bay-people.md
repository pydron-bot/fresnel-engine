# Bay Waterfront Pedestrians

Waterfront sidewalk pedestrians for `examples/bay/people.ts` using Fresnel's humanoid rig/clips, `locomotion` blender, two-bone leg IK grounding, and lazy `ArticulatedHumanoid` + `DmsSupervisor` physical reactions.

## Usage

```ts
import * as T from 'three/webgpu';
import { createPeople } from './people';

const people = createPeople(scene, isPhone);

// Each frame, pass frame delta (seconds) and the player's horizontal position.
people.update(dt, player.position.x, player.position.z);

// Trigger a DMS physical shove reaction on the nearest pedestrian.
people.shove();

// Clean up scene groups, animation mixers, geometries, and materials.
people.dispose();
```

### Defaults & Behavior

- **Population cap:** `3` pedestrians on phone (`lod: 1`, `castShadow: false`), `6` on desktop (`lod: 0`, `castShadow: true`).
- **Sidewalk path:** Walks back and forth along `x ∈ [-26, 26]` on two lanes (`z = -6` eastbound, `z = -4` westbound) at `y = 0`, reversing cleanly at the ends.
- **Animation & IK:** Shares one built humanoid asset (`Idle`, `Walk`, `Run`) driven by `locomotion` with `blendDuration: 0.12` and staggered start phases; `solveTwoBone` keeps feet at or above the sidewalk plane during walking.
- **DMS shove reaction:** `ArticulatedHumanoid` and `DmsSupervisor` are created lazily only when a pedestrian is shoved. `shove()` sends a chest impulse (`38 N·s`) away from the latest `(x, z)` player position, switches that pedestrian to world-space active-ragdoll posing via `poseHumanoidRig`, and hands back to sidewalk walking once recovered (returning smoothly toward the assigned lane).
- **Cost & hygiene:** Reuses shared `BufferGeometry` objects from the single humanoid asset, reuses scratch vectors in the hot loop, clamps frame `dt` to `0.05 s`, and ignores non-positive or non-finite `dt`. `dispose()` is idempotent.

## Limitations

- Flat ground only (`y = 0`) with no obstacle avoidance or pedestrian-to-pedestrian collision separation.
- No custom UI; the host example triggers `shove()` from its own input binding.
- `three/webgpu` is imported in `examples/bay/people.ts` for browser Three r186; Node tests run against `three` via Vitest (`tests/bayPeople.test.ts`).
- When a shoved pedestrian fails to stand up within `10 s` (or gives up getting up), it resets cleanly back to walking mode at clamped sidewalk `x`.
